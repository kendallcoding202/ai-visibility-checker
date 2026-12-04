import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { POST, GET } from '../app/api/search-console/[action]/route.js';
import { makeToken, saveSubscriber } from './subscribers.js';
import { hashKey } from './hash.js';
import { newReportToken, saveReportAccess } from './paidReportAccess.js';
import { resetStoreForTests, setJSON } from './store.js';
import { getPrivateJSON, putPrivateJSON, resetPrivateStoreForTests } from './privateStore.js';
import { openToken, sealToken } from './tokenCipher.js';
import {
  API_REFERENCE_UPDATED,
  GSC_COPY,
  GENERATIVE_SEARCH_APPEARANCES,
  GENERATIVE_SEARCH_TYPES,
  SEARCH_ANALYTICS_TYPES,
  SEARCH_CONSOLE_SCOPE,
  buildGenerativeQuery,
  generativeReport,
  isPropertyShape,
  mapSearchAnalyticsRows,
  mapSiteList,
  propertyAllowed,
  searchConsoleEnabled,
  searchConsoleView,
} from './searchConsole.js';
import {
  authorizeUrl,
  beginAuthorization,
  newPkce,
  readConnection,
} from './searchConsoleOAuth.js';
import {
  disconnectSearchConsole,
  finishSearchConsole,
  selectSearchConsoleProperty,
  startSearchConsole,
  statusSearchConsole,
} from './searchConsoleFlow.js';

const SCOPE = SEARCH_CONSOLE_SCOPE;
const KEY = Buffer.alloc(32, 7).toString('base64');
const REFRESH = 'refresh-token-aaaabbbbcccc';
const SECRET = 'test-client-secret-value';
const ENV = [
  'SEARCH_CONSOLE_ENABLED',
  'SEARCH_CONSOLE_TOKEN_KEY',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'GOOGLE_OAUTH_REDIRECT_URI',
];

function saveEnv() {
  return new Map(ENV.map((key) => [key, process.env[key]]));
}

function restoreEnv(prev) {
  for (const key of ENV) {
    const value = prev.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function enable() {
  process.env.SEARCH_CONSOLE_ENABLED = '1';
  process.env.SEARCH_CONSOLE_TOKEN_KEY = KEY;
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = SECRET;
  process.env.GOOGLE_OAUTH_REDIRECT_URI = 'https://aivisibilitychecker.app/api/search-console/callback';
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function googleFetch({ scope = SCOPE, status = 200, sites } = {}) {
  const calls = [];
  const impl = async (url, init) => {
    const target = String(url);
    calls.push({ url: target, init });
    const host = new URL(target).hostname;
    if (host !== 'oauth2.googleapis.com' && host !== 'www.googleapis.com') {
      throw new Error(`unexpected host ${host}`);
    }
    if (target.includes('/revoke')) return new Response('', { status: 200 });
    if (target.includes('/token')) {
      const params = new URLSearchParams(init?.body);
      if (status !== 200) return jsonResponse({ error: 'invalid_grant' }, status);
      return jsonResponse({
        access_token: 'ya29.access-token-value',
        ...(params.get('grant_type') === 'authorization_code' ? { refresh_token: REFRESH } : {}),
        expires_in: 3600,
        scope,
        token_type: 'Bearer',
      });
    }
    if (target.endsWith('/webmasters/v3/sites')) {
      return jsonResponse({
        siteEntry: sites ?? [
          { siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' },
          { siteUrl: 'sc-domain:example.com', permissionLevel: 'siteFullUser' },
          { siteUrl: 'http://169.254.169.254/', permissionLevel: 'siteOwner' },
          { siteUrl: 'https://unverified.example/', permissionLevel: 'siteUnverifiedUser' },
        ],
      });
    }
    throw new Error(`unexpected url ${target}`);
  };
  impl.calls = calls;
  return impl;
}

function silence() {
  const logs = [];
  const prev = console.error;
  console.error = (...args) => { logs.push(args.join(' ')); };
  return { logs, restore() { console.error = prev; } };
}

async function activeSubscriber(email) {
  const manageToken = makeToken();
  await saveSubscriber({
    email,
    status: 'confirmed',
    trackingActive: true,
    trackingBrand: 'Acme',
    confirmToken: makeToken(),
    unsubToken: makeToken(),
    manageToken,
    snapshot: { brand: 'Acme', rows: [] },
  });
  return manageToken;
}

function ownerFor(email) {
  return `tracking:${hashKey(email.toLowerCase())}`;
}

describe('search console', { concurrency: 1 }, () => {
  let prev;
  beforeEach(() => {
    prev = saveEnv();
    resetStoreForTests();
    resetPrivateStoreForTests();
    enable();
  });
  afterEach(() => {
    restoreEnv(prev);
    resetStoreForTests();
    resetPrivateStoreForTests();
  });

  test('the flag is off unless it is exactly 1', () => {
    delete process.env.SEARCH_CONSOLE_ENABLED;
    assert.equal(searchConsoleEnabled(), false);
    process.env.SEARCH_CONSOLE_ENABLED = 'true';
    assert.equal(searchConsoleEnabled(), false);
    process.env.SEARCH_CONSOLE_ENABLED = '1';
    assert.equal(searchConsoleEnabled(), true);
  });

  test('token encryption round-trips and fails for a different owner', () => {
    const ownerA = 'tracking:aaaaaaaaaaaaaaaaaaaaaaaa';
    const ownerB = 'tracking:bbbbbbbbbbbbbbbbbbbbbbbb';
    const sealed = sealToken(REFRESH, `gsc-refresh:${ownerA}`);
    assert.equal(openToken(sealed, `gsc-refresh:${ownerA}`), REFRESH);
    assert.equal(openToken(sealed, `gsc-refresh:${ownerB}`), null);
    process.env.SEARCH_CONSOLE_TOKEN_KEY = Buffer.alloc(32, 9).toString('base64');
    assert.equal(openToken(sealed, `gsc-refresh:${ownerA}`), null);
    assert.equal(sealed.includes(REFRESH), false);
    assert.equal(sealed.includes(KEY), false);
  });

  test('authorize uses the readonly scope, state, and PKCE', () => {
    const pkce = newPkce();
    const url = new URL(authorizeUrl({
      clientId: 'test-client.apps.googleusercontent.com',
      redirectUri: 'https://aivisibilitychecker.app/api/search-console/callback',
      state: 'a'.repeat(43),
      challenge: pkce.challenge,
    }));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('scope'), SCOPE);
    assert.equal(url.searchParams.getAll('scope').length, 1);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('code_challenge'), pkce.challenge);
    assert.notEqual(url.searchParams.get('code_challenge'), pkce.verifier);
    assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.toString().includes('client_secret'), false);
    assert.equal(url.toString().includes(SECRET), false);
    assert.equal(SEARCH_ANALYTICS_TYPES.includes('web'), true);
    assert.deepEqual(GENERATIVE_SEARCH_TYPES, []);
    assert.deepEqual(GENERATIVE_SEARCH_APPEARANCES, []);
    assert.equal(buildGenerativeQuery(), null);
    assert.equal(API_REFERENCE_UPDATED, '2026-11-16');
  });

  test('web analytics rows are mapped, and are not reported as generative AI', () => {
    const rows = mapSearchAnalyticsRows({
      rows: [{ keys: ['running shoes'], clicks: 12, impressions: 40, ctr: 0.3, position: 2.5 }],
    });
    assert.equal(rows[0].clicks, 12);
    assert.equal(rows[0].impressions, 40);
    const report = generativeReport();
    assert.equal(report.available, false);
    assert.equal(report.clicks, null);
    assert.equal(report.impressions, null);
    assert.equal(report.ctr, null);
    assert.equal(report.queryGroups, null);
    assert.equal(report.impressionShare, null);
    assert.equal(report.aiOverviews, null);
    assert.equal(report.aiMode, null);
    assert.equal(JSON.stringify(report).includes('12'), false);
    assert.equal(JSON.stringify(report).includes('\u2014'), false);
    assert.equal(/guarantee/i.test(report.note), false);
  });

  test('a property is accepted only as an exact API list entry', () => {
    const properties = mapSiteList({
      siteEntry: [
        { siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' },
        { siteUrl: 'http://169.254.169.254/', permissionLevel: 'siteOwner' },
        { siteUrl: 'http://127.0.0.1/', permissionLevel: 'siteOwner' },
        { siteUrl: 'https://example.com/', permissionLevel: 'siteUnverifiedUser' },
        { siteUrl: 'sc-domain:example.com', permissionLevel: 'siteRestrictedUser' },
        { siteUrl: 'file:///etc/passwd', permissionLevel: 'siteOwner' },
      ],
    });
    assert.deepEqual(properties.map((item) => item.siteUrl), ['https://example.com/', 'sc-domain:example.com']);
    assert.equal(propertyAllowed('https://example.com/', properties), true);
    assert.equal(propertyAllowed('https://example.com', properties), false);
    assert.equal(propertyAllowed('http://169.254.169.254/', properties), false);
    assert.equal(propertyAllowed('https://evil.example/webmasters', properties), false);
    assert.equal(isPropertyShape('http://169.254.169.254/'), false);
    assert.equal(isPropertyShape('javascript:alert(1)'), false);
  });

  test('view states cover not connected, no data, quota, error, and the API gap', () => {
    assert.equal(searchConsoleView({ connected: false }).state, 'not_connected');
    assert.equal(searchConsoleView({ connected: true, properties: [], httpStatus: 200 }).state, 'no_data');
    assert.equal(searchConsoleView({ connected: true, httpStatus: 429 }).state, 'quota');
    assert.equal(searchConsoleView({ connected: true, httpStatus: 500 }).state, 'error');
    const properties = [{ siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' }];
    assert.equal(searchConsoleView({ connected: true, properties }).state, 'choose_property');
    assert.equal(searchConsoleView({ connected: true, properties, property: 'https://example.com/' }).state, 'unavailable');
    assert.equal(searchConsoleView({ connected: true, properties, property: 'https://other.example/' }).state, 'no_data');
    assert.equal(searchConsoleView({ connected: true, properties, property: 'https://example.com/' }).gap.clicks, null);
    assert.match(GSC_COPY.quota, /rate limit/);
  });

  test('state is single use, and a bad or extra scope is not stored', async () => {
    const token = await activeSubscriber('owner-a@example.com');
    const owner = ownerFor('owner-a@example.com');
    const logs = silence();
    try {
      const started = await startSearchConsole({ kind: 'tracking', token, fetchImpl: googleFetch() });
      assert.equal(started.status, 200);
      const url = new URL(started.body.url);
      assert.equal(url.searchParams.get('scope'), SCOPE);
      assert.equal(url.toString().includes(token), false);
      assert.equal(url.toString().includes(SECRET), false);
      const state = url.searchParams.get('state');
      const badScope = googleFetch({
        scope: 'https://www.googleapis.com/auth/webmasters https://www.googleapis.com/auth/webmasters.readonly',
      });
      const rejected = await finishSearchConsole({ state, code: '4/0Acodevalue', fetchImpl: badScope });
      assert.equal(rejected.ok, false);
      assert.equal(await readConnection(owner), null);
      assert.equal(logs.logs.join('\n').includes(SECRET), false);
      assert.equal(logs.logs.join('\n').includes(REFRESH), false);
      assert.equal(logs.logs.join('\n').includes(KEY), false);

      const again = await startSearchConsole({ kind: 'tracking', token, fetchImpl: googleFetch() });
      const state2 = new URL(again.body.url).searchParams.get('state');
      const fetchImpl = googleFetch();
      const done = await finishSearchConsole({ state: state2, code: '4/0Acodevalue', fetchImpl });
      assert.equal(done.ok, true);
      assert.match(done.location, /^https:\/\/aivisibilitychecker\.app\/tracking\/manage\?/);
      const reused = await finishSearchConsole({ state: state2, code: '4/0Acodevalue', fetchImpl });
      assert.equal(reused.ok, false);
      assert.equal(reused.location, '');
      const stored = await readConnection(owner);
      assert.equal(stored.refreshToken, REFRESH);
      assert.equal(stored.property, '');
    } finally {
      logs.restore();
    }
  });

  test('an expired state is rejected', async () => {
    const begun = await beginAuthorization({
      ownerId: 'tracking:aaaaaaaaaaaaaaaaaaaaaaaa',
      ownerKind: 'tracking',
      capabilityToken: makeToken(),
      now: Date.now() - (11 * 60 * 1000),
    });
    const state = new URL(begun.url).searchParams.get('state');
    const result = await finishSearchConsole({
      state,
      code: '4/0Acodevalue',
      fetchImpl: googleFetch(),
      now: Date.now(),
    });
    assert.equal(result.ok, false);
    assert.equal(await readConnection('tracking:aaaaaaaaaaaaaaaaaaaaaaaa'), null);
  });

  test('one customer cannot read another customer token', async () => {
    const tokenA = await activeSubscriber('owner-a@example.com');
    const tokenB = await activeSubscriber('owner-b@example.com');
    const ownerA = ownerFor('owner-a@example.com');
    const ownerB = ownerFor('owner-b@example.com');
    const fetchA = googleFetch();
    const started = await startSearchConsole({ kind: 'tracking', token: tokenA, fetchImpl: fetchA });
    const state = new URL(started.body.url).searchParams.get('state');
    const done = await finishSearchConsole({ state, code: '4/0Acodevalue', fetchImpl: fetchA });
    assert.equal(done.ok, true);

    const fetchB = googleFetch();
    fetchB.calls = fetchB.calls;
    const statusB = await statusSearchConsole({ kind: 'tracking', token: tokenB, fetchImpl: fetchB });
    assert.equal(statusB.body.connected, false);
    assert.equal(statusB.body.state, 'not_connected');
    assert.equal(fetchB.calls.length, 0);
    assert.equal(JSON.stringify(statusB.body).includes(REFRESH), false);
    assert.equal(JSON.stringify(statusB.body).includes(SECRET), false);
    assert.equal((await readConnection(ownerB)), null);

    const stored = await getPrivateJSON(`gsc/conn/${hashKey(ownerA)}`);
    await putPrivateJSON(`gsc/conn/${hashKey(ownerB)}`, { ...stored, ownerId: ownerB });
    assert.equal(await readConnection(ownerB), null);
    assert.equal((await readConnection(ownerA)).refreshToken, REFRESH);

    const picked = await selectSearchConsoleProperty({
      kind: 'tracking',
      token: tokenB,
      siteUrl: 'https://example.com/',
      fetchImpl: googleFetch(),
    });
    assert.equal(picked.status, 400);
    assert.equal((await readConnection(ownerA)).property, '');

    const evil = googleFetch();
    const blocked = await selectSearchConsoleProperty({
      kind: 'tracking',
      token: tokenA,
      siteUrl: 'http://169.254.169.254/latest/meta-data',
      fetchImpl: evil,
    });
    assert.equal(blocked.status, 400);
    assert.equal(evil.calls.some((call) => call.url.includes('169.254')), false);
    assert.ok(evil.calls.every((call) => {
      const host = new URL(call.url).hostname;
      return host === 'oauth2.googleapis.com' || host === 'www.googleapis.com';
    }));
    const chosen = await selectSearchConsoleProperty({
      kind: 'tracking',
      token: tokenA,
      siteUrl: 'https://example.com/',
      fetchImpl: googleFetch(),
    });
    assert.equal(chosen.status, 200);
    assert.equal(chosen.body.property, 'https://example.com/');
    assert.equal(chosen.body.state, 'unavailable');
    assert.equal(chosen.body.gap.clicks, null);
    assert.equal(chosen.body.properties.some((item) => String(item.siteUrl).includes('169.254')), false);
    assert.equal(JSON.stringify(chosen.body).includes(REFRESH), false);

    const revoked = googleFetch();
    const off = await disconnectSearchConsole({ kind: 'tracking', token: tokenA, fetchImpl: revoked });
    assert.equal(off.body.connected, false);
    assert.ok(revoked.calls.some((call) => call.url.includes('/revoke')));
    assert.equal(await readConnection(ownerA), null);
    const body = revoked.calls.find((call) => call.url.includes('/revoke')).init.body;
    assert.equal(String(body).includes(REFRESH), true);
    assert.equal(revoked.calls.some((call) => JSON.stringify(call).includes(SECRET) && call.url.includes('/revoke')), false);
  });

  test('a paid report token can start connect, and a client owner id is ignored', async () => {
    const token = newReportToken();
    const sessionId = 'cs_test_report_session_12345';
    const resultId = 'ab'.repeat(12);
    await setJSON(`paid-report-snapshot/${sessionId}`, {
      resultId,
      pdfToken: token,
      result: { brand: 'Acme', domain: 'acme.com', rows: [] },
    });
    assert.equal(await saveReportAccess({ token, sessionId, resultId }), true);
    const tracking = await activeSubscriber('owner-a@example.com');
    const started = await startSearchConsole({
      kind: 'report',
      token,
      fetchImpl: googleFetch(),
    });
    assert.equal(started.status, 200);
    assert.equal(started.body.url.includes(token), false);
    const response = await POST(new Request('https://aivisibilitychecker.app/api/search-console/status', {
      method: 'POST',
      headers: {
        origin: 'https://aivisibilitychecker.app',
        host: 'aivisibilitychecker.app',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'report',
        token,
        ownerId: ownerFor('owner-a@example.com'),
      }),
    }), { params: Promise.resolve({ action: 'status' }) });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.connected, false);
    assert.equal(JSON.stringify(body).includes(tracking), false);

    delete process.env.SEARCH_CONSOLE_ENABLED;
    const hidden = await POST(new Request('https://aivisibilitychecker.app/api/search-console/start', {
      method: 'POST',
      headers: {
        origin: 'https://aivisibilitychecker.app',
        host: 'aivisibilitychecker.app',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ kind: 'tracking', token: tracking }),
    }), { params: Promise.resolve({ action: 'start' }) });
    assert.equal(hidden.status, 404);
    const callback = await GET(new Request('https://aivisibilitychecker.app/api/search-console/callback?code=abc&state=abc'), {
      params: Promise.resolve({ action: 'callback' }),
    });
    assert.equal(callback.status, 404);
  });

  test('inactive tracking and a foreign origin cannot connect', async () => {
    const token = makeToken();
    await saveSubscriber({
      email: 'inactive@example.com',
      status: 'confirmed',
      trackingActive: false,
      confirmToken: makeToken(),
      unsubToken: makeToken(),
      manageToken: token,
    });
    const denied = await startSearchConsole({ kind: 'tracking', token, fetchImpl: googleFetch() });
    assert.equal(denied.status, 403);
    const foreign = await POST(new Request('https://aivisibilitychecker.app/api/search-console/start', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        host: 'aivisibilitychecker.app',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ kind: 'tracking', token }),
    }), { params: Promise.resolve({ action: 'start' }) });
    assert.equal(foreign.status, 403);
  });
});
