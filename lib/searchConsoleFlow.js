// Connect, read, choose a property, and disconnect. Google calls go through the
// OAuth module, which only talks to Google hosts. The property URL is never fetched.
import { hashKey } from './hash.js';
import { readJSON, setJSON } from './store.js';
import { resolveSearchConsoleCustomer } from './searchConsoleCustomer.js';
import { GSC_COPY, propertyAllowed, searchConsoleView } from './searchConsole.js';
import {
  beginAuthorization,
  completeAuthorization,
  consumeOauthState,
  customerReturnUrl,
  deleteConnection,
  listSites,
  oauthConfigured,
  readConnection,
  refreshAccessToken,
  revokeToken,
  writeProperty,
} from './searchConsoleOAuth.js';

const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };

export function searchConsoleHeaders(extra = {}) {
  return { ...noStore, ...extra };
}

async function limited(bucket, token, max) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `gsc-${bucket}/${day}/${hashKey(token)}`;
  const read = await readJSON(key);
  if (!read.ok) return false;
  if ((read.value?.n ?? 0) >= max) return false;
  await setJSON(key, { n: (read.value?.n ?? 0) + 1 });
  return true;
}

function publicView(view) {
  return {
    state: view.state,
    connected: view.connected === true,
    property: view.property || null,
    properties: (view.properties ?? []).map((item) => ({
      siteUrl: item.siteUrl,
      permissionLevel: item.permissionLevel,
    })),
    gap: view.gap,
    message: view.message,
  };
}

async function loadProperties(ownerId, fetchImpl) {
  const conn = await readConnection(ownerId);
  if (!conn) return { connected: false };
  if (!oauthConfigured()) return { connected: true, property: conn.property, httpStatus: 503 };
  const access = await refreshAccessToken(conn.refreshToken, fetchImpl);
  if (!access.ok) {
    if (access.reason === 'invalid_grant') {
      await deleteConnection(ownerId);
      return { connected: false };
    }
    return { connected: true, property: conn.property, httpStatus: access.status || 502 };
  }
  const list = await listSites(access.accessToken, fetchImpl);
  if (!list.ok) return { connected: true, property: conn.property, httpStatus: list.status || 502 };
  return { connected: true, property: conn.property, properties: list.properties, httpStatus: 0 };
}

export async function startSearchConsole({ kind, token, fetchImpl = fetch }) {
  const customer = await resolveSearchConsoleCustomer(kind, token);
  if (!customer.ok) return { status: customer.status, body: { error: customer.error } };
  if (!(await limited('start', token, 15))) return { status: 429, body: { error: 'Too many Search Console requests. Try again tomorrow.' } };
  const begun = await beginAuthorization({
    ownerId: customer.ownerId,
    ownerKind: customer.ownerKind,
    capabilityToken: customer.capabilityToken,
  });
  if (!begun.ok) {
    const message = begun.reason === 'unconfigured' ? GSC_COPY.unconfigured : GSC_COPY.error;
    return { status: begun.status || 503, body: { error: message } };
  }
  return { status: 200, body: { url: begun.url } };
}

export async function statusSearchConsole({ kind, token, fetchImpl = fetch }) {
  const customer = await resolveSearchConsoleCustomer(kind, token);
  if (!customer.ok) return { status: customer.status, body: { error: customer.error } };
  if (!(await limited('status', token, 60))) return { status: 429, body: { error: 'Too many Search Console requests. Try again tomorrow.' } };
  const loaded = await loadProperties(customer.ownerId, fetchImpl);
  return { status: 200, body: publicView(searchConsoleView(loaded)) };
}

export async function selectSearchConsoleProperty({ kind, token, siteUrl, fetchImpl = fetch }) {
  const customer = await resolveSearchConsoleCustomer(kind, token);
  if (!customer.ok) return { status: customer.status, body: { error: customer.error } };
  if (!(await limited('property', token, 20))) return { status: 429, body: { error: 'Too many Search Console requests. Try again tomorrow.' } };
  const loaded = await loadProperties(customer.ownerId, fetchImpl);
  if (!loaded.connected) return { status: 400, body: { error: GSC_COPY.notConnected } };
  const view = searchConsoleView(loaded);
  if (view.state === 'quota' || view.state === 'error') return { status: view.state === 'quota' ? 429 : 502, body: publicView(view) };
  if (!propertyAllowed(siteUrl, view.properties)) {
    return { status: 400, body: { error: 'Choose a property from the list on this Google account.' } };
  }
  const saved = await writeProperty(customer.ownerId, siteUrl);
  if (!saved) return { status: 503, body: { error: GSC_COPY.error } };
  return {
    status: 200,
    body: publicView(searchConsoleView({ ...loaded, property: siteUrl })),
  };
}

export async function disconnectSearchConsole({ kind, token, fetchImpl = fetch }) {
  const customer = await resolveSearchConsoleCustomer(kind, token);
  if (!customer.ok) return { status: customer.status, body: { error: customer.error } };
  if (!(await limited('disconnect', token, 15))) return { status: 429, body: { error: 'Too many Search Console requests. Try again tomorrow.' } };
  const conn = await readConnection(customer.ownerId);
  if (conn?.refreshToken) await revokeToken(conn.refreshToken, fetchImpl);
  await deleteConnection(customer.ownerId);
  return { status: 200, body: publicView(searchConsoleView({ connected: false })) };
}

export async function finishSearchConsole({ state, code, error, fetchImpl = fetch, now = Date.now() }) {
  if (error) {
    const consumed = await consumeOauthState(state, now);
    const location = consumed.ok ? customerReturnUrl({ ...consumed.record, status: 'denied' }) : '';
    return { ok: false, status: 400, location, message: GSC_COPY.denied };
  }
  const result = await completeAuthorization({ state, code, fetchImpl, now });
  if (!result.ok) {
    const location = result.capabilityToken
      ? customerReturnUrl({ ownerKind: result.ownerKind, capabilityToken: result.capabilityToken, status: 'error' })
      : '';
    console.error(`search console callback failed reason=${result.reason || 'invalid'} status=${result.status || 400}`);
    return { ok: false, status: result.status || 400, location, message: GSC_COPY.error };
  }
  const location = customerReturnUrl({
    ownerKind: result.ownerKind,
    capabilityToken: result.capabilityToken,
    status: 'connected',
  });
  return { ok: true, status: 303, location };
}
