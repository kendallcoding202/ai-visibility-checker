// Capability for one paid report. The token is created for the buyer and is not
// derived from the public result id. Lookup uses a salted hash of the token.
import { randomBytes } from 'node:crypto';
import { originForMail } from './emailAddress.js';
import { hashKey } from './hash.js';
import { mutateJSON, readJSON } from './store.js';

export const REPORT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_ID = /^cs_[A-Za-z0-9_]{4,120}$/;
const RESULT_ID = /^[a-f0-9]{24}$/;
const PRODUCTION_ORIGIN = 'https://aivisibilitychecker.app';
const ISSUED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// New links last this long from issuedAt. Links stored before expiry existed
// have no issuedAt and are treated as issued at LEGACY_REPORT_ISSUED_AT, so
// they stay valid through 2027-06-02. Bump that constant to the deploy date
// if this ships much later, so those buyers still get the full window.
export const REPORT_LINK_DAYS = 180;
export const LEGACY_REPORT_ISSUED_AT = '2026-12-04T00:00:00.000Z';
export const REPORT_LINK_TTL_MS = REPORT_LINK_DAYS * DAY_MS;

export function paidReportUnavailableCopy() {
  return {
    title: 'Download link not available',
    body: `This download link is not available. Download links last ${REPORT_LINK_DAYS} days. The report was sent to the email address you used at checkout, and that message includes the report. Reply to that email to ask for a new download link.`,
  };
}

export function paidReportLinkNote() {
  return `The download link works for ${REPORT_LINK_DAYS} days. This email keeps the report.`;
}

function validIssuedAt(value) {
  if (typeof value !== 'string' || !ISSUED_AT.test(value)) return '';
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

// Missing issuedAt uses the legacy window. A present but unreadable stamp
// fails closed. The caller shows the same page for that and for an unknown token.
export function reportIssuedMs(record) {
  if (!record || typeof record !== 'object' || !Object.hasOwn(record, 'issuedAt')) {
    return Date.parse(LEGACY_REPORT_ISSUED_AT);
  }
  const stamp = validIssuedAt(record.issuedAt);
  return stamp ? Date.parse(stamp) : Number.NaN;
}

export function reportLinkExpired(record, now = Date.now()) {
  const issued = reportIssuedMs(record);
  const at = Number(now);
  if (!Number.isFinite(issued) || !Number.isFinite(at)) return true;
  return at >= issued + REPORT_LINK_TTL_MS;
}

export function isReportToken(value) {
  return REPORT_TOKEN.test(String(value ?? ''));
}

export function newReportToken() {
  return randomBytes(32).toString('base64url');
}

export function reportAccessKey(token) {
  return `paid-report-pdf/${hashKey(token)}`;
}

export function reportPageUrl(origin, token) {
  if (!isReportToken(token)) return '';
  let host = '';
  try { host = new URL(String(origin ?? '')).host; } catch { host = ''; }
  const base = originForMail(host) || PRODUCTION_ORIGIN;
  const url = new URL('/paid-report', base);
  url.searchParams.set('token', token);
  return url.toString();
}

export async function saveReportAccess({ token, sessionId, resultId, issuedAt }) {
  if (!isReportToken(token) || !SESSION_ID.test(String(sessionId ?? '')) || !RESULT_ID.test(String(resultId ?? ''))) {
    return false;
  }
  const stamp = validIssuedAt(issuedAt);
  const mutated = await mutateJSON(reportAccessKey(token), (current) => {
    const prev = current && typeof current === 'object' ? current : {};
    const kept = validIssuedAt(prev.issuedAt) || stamp;
    const value = { sessionId, resultId };
    if (kept) value.issuedAt = kept;
    return { value };
  });
  return mutated.ok;
}

/**
 * Stable download token for this Stripe session. A retry reuses the token already
 * stored on the snapshot so the emailed link does not change.
 */
export async function ensureReportDownload({ sessionId, resultId, fallback } = {}) {
  if (!SESSION_ID.test(String(sessionId ?? '')) || !RESULT_ID.test(String(resultId ?? ''))) return '';
  const key = `paid-report-snapshot/${sessionId}`;
  const mutated = await mutateJSON(key, (current) => {
    const existing = current && typeof current === 'object' && current.result ? current : null;
    if (!existing && !fallback?.result) return { abort: true };
    const source = existing || {
      result: fallback.result,
      answers: fallback.answers ?? null,
      origin: typeof fallback.origin === 'string' ? fallback.origin : '',
    };
    if (source.resultId && source.resultId !== resultId) return { deny: 'mismatch' };
    const fresh = !isReportToken(source.pdfToken);
    const token = fresh ? newReportToken() : source.pdfToken;
    const value = { ...source, resultId, pdfToken: token };
    const issuedAt = fresh ? new Date().toISOString() : validIssuedAt(source.pdfIssuedAt);
    if (issuedAt) value.pdfIssuedAt = issuedAt;
    return { value };
  });
  if (!mutated.ok || !isReportToken(mutated.value?.pdfToken)) return '';
  const saved = await saveReportAccess({
    token: mutated.value.pdfToken,
    sessionId,
    resultId,
    issuedAt: mutated.value.pdfIssuedAt,
  });
  return saved ? mutated.value.pdfToken : '';
}

function expiryRecord(index, snap) {
  const fromIndex = validIssuedAt(index?.issuedAt);
  const fromSnap = validIssuedAt(snap?.pdfIssuedAt);
  if (fromIndex && fromSnap) {
    return { issuedAt: Date.parse(fromIndex) <= Date.parse(fromSnap) ? fromIndex : fromSnap };
  }
  if (fromIndex) return { issuedAt: fromIndex };
  if (fromSnap) return { issuedAt: fromSnap };
  if (Object.hasOwn(index ?? {}, 'issuedAt') || Object.hasOwn(snap ?? {}, 'pdfIssuedAt')) {
    return { issuedAt: 'bad' };
  }
  return {};
}

export async function loadPaidReport(token, now = Date.now()) {
  if (!isReportToken(token)) return null;
  const index = await readJSON(reportAccessKey(token));
  if (!index.ok || !index.value || typeof index.value !== 'object') return null;
  const sessionId = String(index.value.sessionId ?? '');
  const resultId = String(index.value.resultId ?? '');
  if (!SESSION_ID.test(sessionId) || !RESULT_ID.test(resultId)) return null;
  const snap = await readJSON(`paid-report-snapshot/${sessionId}`);
  if (!snap.ok || !snap.value || typeof snap.value !== 'object') return null;
  if (snap.value.pdfToken !== token) return null;
  if (snap.value.resultId !== resultId) return null;
  if (!snap.value.result || typeof snap.value.result !== 'object') return null;
  if (reportLinkExpired(expiryRecord(index.value, snap.value), now)) return null;
  return {
    resultId,
    result: snap.value.result,
    answers: Array.isArray(snap.value.answers) ? snap.value.answers : [],
  };
}
