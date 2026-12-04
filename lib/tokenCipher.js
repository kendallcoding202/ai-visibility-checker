// AES-256-GCM for Search Console refresh tokens.
// The key is SEARCH_CONSOLE_TOKEN_KEY (32 bytes, base64 or hex). It is not HASH_SALT.
// Do not log the key, the plaintext, or a failed payload.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const TOKEN_KEY_ENV = 'SEARCH_CONSOLE_TOKEN_KEY';

export function tokenKeyBytes() {
  const raw = process.env[TOKEN_KEY_ENV];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;
  let buf = null;
  if (/^[0-9a-f]{64}$/i.test(trimmed)) buf = Buffer.from(trimmed, 'hex');
  else {
    try { buf = Buffer.from(trimmed, 'base64'); } catch { buf = null; }
  }
  if (!buf || buf.length !== 32) return null;
  return buf;
}

export function sealToken(plaintext, aad) {
  const key = tokenKeyBytes();
  if (!key) {
    const error = new Error('SEARCH_CONSOLE_TOKEN_KEY is required');
    error.code = 'token_key';
    throw error;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const binding = Buffer.from(String(aad ?? ''), 'utf8');
  cipher.setAAD(binding);
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    data.toString('base64url'),
  ].join('.');
}

export function openToken(payload, aad) {
  if (typeof payload !== 'string') return null;
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const key = tokenKeyBytes();
  if (!key) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
    decipher.setAAD(Buffer.from(String(aad ?? ''), 'utf8'));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parts[3], 'base64url')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}
