// OAuth for Search Console. State is single use. The refresh token is encrypted
// with SEARCH_CONSOLE_TOKEN_KEY and bound to the owner id. Nothing here is logged.
import { createHash, randomBytes } from 'node:crypto';
import { hashKey } from './hash.js';
import { delPrivateKey, getPrivateJSON, putPrivateJSON } from './privateStore.js';
import {
  SEARCH_CONSOLE_SCOPE,
  isPropertyShape,
  mapSiteList,
  propertyAllowed,
} from './searchConsole.js';
import { openToken, sealToken, tokenKeyBytes } from './tokenCipher.js';

const STATE_RE = /^[A-Za-z0-9_-]{43}$/;
const STATE_TTL_MS = 10 * 60 * 1000;
const OWNER_RE = /^(tracking|report):[a-f0-9]{24}$/;
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_SITES = 'https://www.googleapis.com/webmasters/v3/sites';

export function oauthConfigured() {
  return Boolean(clientId() && clientSecret() && oauthRedirect() && tokenKeyBytes());
}

export function clientId() {
  const value = String(process.env.GOOGLE_OAUTH_CLIENT_ID ?? '').trim();
  if (!value || value.length > 200 || /\s/.test(value)) return '';
  return value;
}

export function clientSecret() {
  const value = String(process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '').trim();
  if (!value || value.length < 10 || value.length > 256 || /[\s]/.test(value)) return '';
  return value;
}

export function oauthRedirect() {
  const raw = String(process.env.GOOGLE_OAUTH_REDIRECT_URI ?? '').trim();
  let url;
  try { url = new URL(raw); } catch { return ''; }
  if (url.username || url.password || url.search || url.hash) return '';
  if (url.pathname !== '/api/search-console/callback') return '';
  const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !local) return '';
  return url.toString();
}

export function newPkce() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge, method: 'S256' };
}

export function newOauthState() {
  return randomBytes(32).toString('base64url');
}

export function authorizeUrl({ clientId: id, redirectUri, state, challenge }) {
  const url = new URL(GOOGLE_AUTH);
  url.searchParams.set('client_id', id);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SEARCH_CONSOLE_SCOPE);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'false');
  return url.toString();
}

function stateKey(state) {
  return `gsc/state/${hashKey(state)}`;
}

function connKey(ownerId) {
  return `gsc/conn/${hashKey(ownerId)}`;
}

export function ownerIdOk(ownerId) {
  return OWNER_RE.test(String(ownerId ?? ''));
}

function stateAad(state) {
  return `gsc-state:${state}`;
}

function refreshAad(ownerId) {
  return `gsc-refresh:${ownerId}`;
}

export async function saveOauthState(record, state) {
  if (!STATE_RE.test(state) || !ownerIdOk(record?.ownerId)) return false;
  const sealed = sealToken(JSON.stringify({
    ownerId: record.ownerId,
    ownerKind: record.ownerKind,
    capabilityToken: record.capabilityToken,
    verifier: record.verifier,
    exp: record.exp,
  }), stateAad(state));
  await putPrivateJSON(stateKey(state), { sealed });
  return true;
}

export async function consumeOauthState(state, now = Date.now()) {
  if (!STATE_RE.test(state)) return { ok: false, reason: 'invalid' };
  const key = stateKey(state);
  const stored = await getPrivateJSON(key);
  await delPrivateKey(key);
  if (!stored?.sealed) return { ok: false, reason: 'missing' };
  const opened = openToken(stored.sealed, stateAad(state));
  if (!opened) return { ok: false, reason: 'invalid' };
  let record;
  try { record = JSON.parse(opened); } catch { return { ok: false, reason: 'invalid' }; }
  if (!record || !ownerIdOk(record.ownerId) || typeof record.verifier !== 'string') {
    return { ok: false, reason: 'invalid' };
  }
  if (!Number.isFinite(record.exp) || record.exp < now) return { ok: false, reason: 'expired' };
  return { ok: true, record };
}

export async function readConnection(ownerId) {
  if (!ownerIdOk(ownerId)) return null;
  const stored = await getPrivateJSON(connKey(ownerId));
  if (!stored || stored.ownerId !== ownerId || stored.scope !== SEARCH_CONSOLE_SCOPE) return null;
  const refreshToken = openToken(stored.refresh, refreshAad(ownerId));
  if (!refreshToken) return null;
  const property = isPropertyShape(stored.property) ? stored.property : '';
  return {
    ownerId,
    ownerKind: stored.ownerKind === 'report' ? 'report' : 'tracking',
    property,
    refreshToken,
    connectedAt: typeof stored.connectedAt === 'string' ? stored.connectedAt : '',
  };
}

export async function saveConnection({ ownerId, ownerKind, refreshToken, property = '' }) {
  if (!ownerIdOk(ownerId)) return false;
  if (typeof refreshToken !== 'string' || refreshToken.length < 10 || refreshToken.length > 2048) return false;
  if (/[\r\n]/.test(refreshToken)) return false;
  const site = property && isPropertyShape(property) ? property : '';
  await putPrivateJSON(connKey(ownerId), {
    v: 1,
    ownerId,
    ownerKind: ownerKind === 'report' ? 'report' : 'tracking',
    scope: SEARCH_CONSOLE_SCOPE,
    property: site,
    connectedAt: new Date().toISOString(),
    refresh: sealToken(refreshToken, refreshAad(ownerId)),
  });
  return true;
}

export async function writeProperty(ownerId, siteUrl) {
  if (!ownerIdOk(ownerId) || !isPropertyShape(siteUrl)) return false;
  const stored = await getPrivateJSON(connKey(ownerId));
  if (!stored || stored.ownerId !== ownerId || stored.scope !== SEARCH_CONSOLE_SCOPE) return false;
  if (!openToken(stored.refresh, refreshAad(ownerId))) return false;
  stored.property = siteUrl;
  await putPrivateJSON(connKey(ownerId), stored);
  return true;
}

export async function deleteConnection(ownerId) {
  if (!ownerIdOk(ownerId)) return;
  await delPrivateKey(connKey(ownerId));
}

function safeBearer(token) {
  return typeof token === 'string' && /^[A-Za-z0-9\-._~+/]+=*$/.test(token) && token.length <= 4096;
}

function googleErrorCode(body) {
  const code = body?.error;
  return typeof code === 'string' && /^[a-z0-9_]{1,40}$/.test(code) ? code : '';
}

async function googlePost(url, body, fetchImpl) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  const json = await response.json().catch(() => null);
  return { response, json };
}

export async function exchangeAuthCode({ code, verifier, fetchImpl = fetch }) {
  if (!oauthConfigured()) return { ok: false, status: 503, reason: 'unconfigured' };
  if (typeof code !== 'string' || !/^[A-Za-z0-9_\-./~]{8,2048}$/.test(code)) {
    return { ok: false, status: 400, reason: 'code' };
  }
  if (typeof verifier !== 'string' || !STATE_RE.test(verifier)) {
    return { ok: false, status: 400, reason: 'verifier' };
  }
  let response;
  let json;
  try {
    const posted = await googlePost(GOOGLE_TOKEN, new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: oauthRedirect(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }), fetchImpl);
    response = posted.response;
    json = posted.json;
  } catch {
    return { ok: false, status: 502, reason: 'exchange' };
  }
  if (!response?.ok || !json) {
    return { ok: false, status: response?.status || 502, reason: googleErrorCode(json) || 'exchange' };
  }
  if (!scopeAllowedSafe(json.scope)) return { ok: false, status: 403, reason: 'scope' };
  if (typeof json.refresh_token !== 'string' || json.refresh_token.length < 10 || /[\r\n]/.test(json.refresh_token)) {
    return { ok: false, status: 502, reason: 'refresh' };
  }
  if (!safeBearer(json.access_token)) return { ok: false, status: 502, reason: 'access' };
  return { ok: true, refreshToken: json.refresh_token, accessToken: json.access_token };
}

function scopeAllowedSafe(scope) {
  const parts = String(scope ?? '').split(/[\s,]+/).filter(Boolean);
  return parts.length === 1 && parts[0] === SEARCH_CONSOLE_SCOPE;
}

export async function refreshAccessToken(refreshToken, fetchImpl = fetch) {
  if (typeof refreshToken !== 'string' || /[\r\n]/.test(refreshToken)) {
    return { ok: false, status: 401, reason: 'refresh' };
  }
  let response;
  let json;
  try {
    const posted = await googlePost(GOOGLE_TOKEN, new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId(),
      client_secret: clientSecret(),
      grant_type: 'refresh_token',
    }), fetchImpl);
    response = posted.response;
    json = posted.json;
  } catch {
    return { ok: false, status: 502, reason: 'exchange' };
  }
  if (!response?.ok || !json) {
    const reason = googleErrorCode(json) || 'exchange';
    return { ok: false, status: response?.status || 502, reason };
  }
  if (json.scope && !scopeAllowedSafe(json.scope)) return { ok: false, status: 403, reason: 'scope' };
  if (!safeBearer(json.access_token)) return { ok: false, status: 502, reason: 'access' };
  return { ok: true, accessToken: json.access_token };
}

export async function listSites(accessToken, fetchImpl = fetch) {
  if (!safeBearer(accessToken)) return { ok: false, status: 401, reason: 'access' };
  let response;
  try {
    response = await fetchImpl(GOOGLE_SITES, {
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, status: 502, reason: 'list' };
  }
  if (!response.ok) return { ok: false, status: response.status, reason: 'list' };
  const body = await response.json().catch(() => null);
  return { ok: true, properties: mapSiteList(body) };
}

export async function revokeToken(refreshToken, fetchImpl = fetch) {
  if (typeof refreshToken !== 'string' || /[\r\n]/.test(refreshToken)) return;
  try {
    await fetchImpl(GOOGLE_REVOKE, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // The local record is still deleted by the caller.
  }
}

export function customerReturnUrl({ ownerKind, capabilityToken, status }) {
  const redirect = oauthRedirect();
  if (!redirect) return '';
  if (typeof capabilityToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(capabilityToken)) return '';
  const path = ownerKind === 'report' ? '/paid-report' : '/tracking/manage';
  const dest = new URL(path, redirect);
  dest.searchParams.set('token', capabilityToken);
  if (status === 'connected' || status === 'denied' || status === 'error') dest.searchParams.set('gsc', status);
  return dest.toString();
}

export async function beginAuthorization({ ownerId, ownerKind, capabilityToken, now = Date.now() }) {
  if (!oauthConfigured()) return { ok: false, status: 503, reason: 'unconfigured' };
  if (!ownerIdOk(ownerId)) return { ok: false, status: 400, reason: 'owner' };
  const state = newOauthState();
  const pkce = newPkce();
  const saved = await saveOauthState({
    ownerId,
    ownerKind,
    capabilityToken,
    verifier: pkce.verifier,
    exp: now + STATE_TTL_MS,
  }, state);
  if (!saved) return { ok: false, status: 503, reason: 'state' };
  const url = authorizeUrl({
    clientId: clientId(),
    redirectUri: oauthRedirect(),
    state,
    challenge: pkce.challenge,
  });
  return { ok: true, url };
}

export async function completeAuthorization({ state, code, fetchImpl = fetch, now = Date.now() }) {
  const consumed = await consumeOauthState(state, now);
  if (!consumed.ok) return { ok: false, status: 400, reason: consumed.reason };
  const exchanged = await exchangeAuthCode({ code, verifier: consumed.record.verifier, fetchImpl });
  if (!exchanged.ok) {
    return {
      ok: false,
      status: exchanged.status || 502,
      reason: exchanged.reason || 'exchange',
      ownerKind: consumed.record.ownerKind,
      capabilityToken: consumed.record.capabilityToken,
    };
  }
  const saved = await saveConnection({
    ownerId: consumed.record.ownerId,
    ownerKind: consumed.record.ownerKind,
    refreshToken: exchanged.refreshToken,
  });
  if (!saved) return { ok: false, status: 503, reason: 'store' };
  return {
    ok: true,
    ownerId: consumed.record.ownerId,
    ownerKind: consumed.record.ownerKind,
    capabilityToken: consumed.record.capabilityToken,
  };
}

export { propertyAllowed };
