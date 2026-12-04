import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { POST } from '../app/api/check/route.js';
import { FIXTURE_HEADER, checkFixtureEnabled, fixtureCheckResult } from './checkFixture.js';
import { buildPrompts } from './analyze.js';
import { publicResult } from './publicResult.js';
import { resetStoreForTests, setTestDoubles } from './store.js';
import Result from '../app/Result.js';

const ENV_KEYS = ['HASH_SALT', 'NODE_ENV', 'VERCEL_ENV', 'CHECK_FIXTURE', 'OPENAI_API_KEY', 'BLOB_READ_WRITE_TOKEN', 'VERCEL_PROJECT_PRODUCTION_URL'];

async function withEnv(overrides, fn) {
  const prev = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) {
    if (!Object.hasOwn(overrides, key) || overrides[key] == null) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of ENV_KEYS) {
      const value = prev.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetStoreForTests();
  }
}

const req = (host = 'preview.example', extra = {}) => new Request(`https://${host}/api/check`, { method: 'POST', headers: { host, ...extra } });

test('fixture mode is off unless CHECK_FIXTURE is exactly 1', () => {
  const base = { VERCEL_ENV: 'preview', NODE_ENV: 'production' };
  assert.equal(checkFixtureEnabled(req(), { ...base }), false);
  for (const v of ['0', 'true', 'yes', ' 1', '1 ', '2', '']) {
    assert.equal(checkFixtureEnabled(req(), { ...base, CHECK_FIXTURE: v }), false, JSON.stringify(v));
  }
  assert.equal(checkFixtureEnabled(req(), { ...base, CHECK_FIXTURE: '1' }), true);
});

test('fixture mode only turns on for preview, development, or local dev/test', () => {
  const on = (env) => checkFixtureEnabled(req(), { CHECK_FIXTURE: '1', ...env });
  assert.equal(on({ VERCEL_ENV: 'preview', NODE_ENV: 'production' }), true);
  assert.equal(on({ VERCEL_ENV: 'development', NODE_ENV: 'development' }), true);
  assert.equal(on({ NODE_ENV: 'development' }), true);
  assert.equal(on({ NODE_ENV: 'test' }), true);
  assert.equal(on({ VERCEL_ENV: 'production', NODE_ENV: 'production' }), false);
  assert.equal(on({ VERCEL_ENV: 'production', NODE_ENV: 'development' }), false);
  assert.equal(on({ VERCEL_ENV: 'staging', NODE_ENV: 'production' }), false);
  assert.equal(on({ VERCEL_ENV: 'Preview', NODE_ENV: 'production' }), false);
  assert.equal(on({ NODE_ENV: 'production' }), false);
  assert.equal(on({}), false);
});

test('fixture mode stays off on the production hostnames even if the variable is set', () => {
  const env = { CHECK_FIXTURE: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production' };
  for (const host of ['aivisibilitychecker.app', 'www.aivisibilitychecker.app', 'AIVisibilityChecker.app', 'aivisibilitychecker.app:443', 'aivisibilitychecker.app.']) {
    assert.equal(checkFixtureEnabled(req(host), env), false, host);
  }
  assert.equal(checkFixtureEnabled(req('preview.example', { 'x-forwarded-host': 'aivisibilitychecker.app' }), env), false);
  assert.equal(checkFixtureEnabled(req('custom.example'), { ...env, VERCEL_PROJECT_PRODUCTION_URL: 'custom.example' }), false);
  assert.equal(checkFixtureEnabled(req('preview.example'), { ...env, VERCEL_PROJECT_PRODUCTION_URL: 'custom.example' }), true);
});

test('the canned result has the same shape as a real check result', () => {
  const r = fixtureCheckResult({ brand: 'PathProofTest', category: 'website monitoring', competitors: ['Acme Co'], now: new Date('2026-12-02T12:00:00Z') });
  const realKeys = ['brand', 'category', 'runs', 'mentionedIn', 'total', 'score', 'avgRank', 'rows', 'competitorHits', 'topBrands', 'topSources', 'checkedAt'];
  assert.deepEqual(Object.keys(r).sort(), [...realKeys].sort());
  assert.equal(r.total, 3);
  assert.equal(r.mentionedIn, 2);
  assert.ok(Number.isInteger(r.score) && r.score >= 0 && r.score <= 100);
  assert.equal(r.avgRank, 2.5);
  assert.equal(r.checkedAt, '2026-12-02T12:00:00.000Z');
  assert.deepEqual(r.rows.map((x) => x.prompt), buildPrompts('website monitoring', 'PathProofTest'));
  for (const row of r.rows) {
    assert.deepEqual(Object.keys(row).sort(), ['brands', 'citations', 'cited', 'engine', 'mentioned', 'presence', 'prompt', 'rank', 'sentiment', 'stage']);
  }
  assert.deepEqual(r.competitorHits, [{ name: 'Acme Co', mentionedIn: 0 }]);
  assert.deepEqual(Object.keys(publicResult(r, { id: 'a'.repeat(24), cached: false })).sort(), [...realKeys, 'id', 'cached'].sort());
  assert.equal(fixtureCheckResult({ brand: 'PathProofTest' }).category, '');
  const json = JSON.stringify(r);
  assert.equal(/openai|chatgpt answered/i.test(json), false);
});

async function postFixture(body, { host = 'preview.example', origin = `https://${host}`, url } = {}) {
  return POST(new Request(url ?? `https://${host}/api/check`, {
    method: 'POST',
    headers: { origin, host, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

test('fixture POST returns the canned result with no OpenAI call, no counters, no cache and no Blob traffic', async () => {
  const blobCalls = [];
  const fetchCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { fetchCalls.push(args); throw new Error('network is off in this test'); };
  const realLog = console.log;
  const logs = [];
  console.log = (...args) => { logs.push(args.join(' ')); };
  try {
    await withEnv({ CHECK_FIXTURE: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real', BLOB_READ_WRITE_TOKEN: 'test-token-not-real' }, async () => {
      setTestDoubles({
        testRead: async (key) => { blobCalls.push(['read', key]); return { ok: true, value: null }; },
        testHead: async (key) => { blobCalls.push(['head', key]); throw new Error('no blob'); },
        testPut: async (key) => { blobCalls.push(['put', key]); return {}; },
      });
      const res = await postFixture({ brand: 'PathProofTest', category: 'website monitoring', competitors: '', website: '', elapsed: 2000 });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get(FIXTURE_HEADER), '1');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('set-cookie'), null);
      const body = await res.json();
      assert.equal(body.brand, 'PathProofTest');
      assert.equal(body.total, 3);
      assert.equal(body.mentionedIn, 2);
      assert.ok(body.score >= 0 && body.score <= 100);
      assert.equal(body.cached, false);
      assert.match(body.id, /^[a-f0-9]{24}$/);
      assert.equal(body.rows.length, 3);
      assert.equal('cost' in body, false);
    });
  } finally {
    globalThis.fetch = realFetch;
    console.log = realLog;
  }
  assert.deepEqual(blobCalls, []);
  assert.deepEqual(fetchCalls, []);
  assert.deepEqual(logs, ['check fixture served: no OpenAI call, no counters, no Blob write']);
});

test('fixture POST works without OPENAI_API_KEY and does not touch the in-memory store', async () => {
  await withEnv({ CHECK_FIXTURE: '1', NODE_ENV: 'development' }, async () => {
    const { readJSON } = await import('./store.js');
    const day = new Date().toISOString().slice(0, 10);
    const realLog = console.log;
    console.log = () => {};
    let res;
    try {
      res = await postFixture({ brand: 'Notion', elapsed: 2000 }, { host: 'localhost:3000' });
    } finally {
      console.log = realLog;
    }
    assert.equal(res.status, 200);
    const body = await res.json();
    for (const key of [`cache/${body.id}`, `day/${day}`, `month/${day.slice(0, 7)}`]) {
      assert.deepEqual(await readJSON(key), { ok: true, value: null }, key);
    }
  });
});

test('fixture mode still enforces origin, honeypot, fill time and input validation', async () => {
  const realLog = console.log;
  console.log = () => {};
  try {
    await withEnv({ CHECK_FIXTURE: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real' }, async () => {
      assert.equal((await postFixture({ brand: 'Notion', elapsed: 2000 }, { origin: 'https://evil.example' })).status, 403);
      assert.equal((await postFixture({ brand: 'Notion', website: 'x', elapsed: 2000 })).status, 403);
      assert.equal((await postFixture({ brand: 'Notion', elapsed: 10 })).status, 400);
      assert.equal((await postFixture({ brand: 'N', elapsed: 2000 })).status, 400);
      assert.equal((await postFixture({ brand: 'Notion', category: 'ab', elapsed: 2000 })).status, 400);
      assert.equal((await postFixture({ brand: 'a|b', elapsed: 2000 })).status, 400);
    });
  } finally {
    console.log = realLog;
  }
});

test('a request cannot turn fixture mode on: Production ignores the variable and every request knob', async () => {
  const realFetch = globalThis.fetch;
  const spy = console.error;
  console.error = () => {};
  try {
    for (const env of [
      { CHECK_FIXTURE: '1', VERCEL_ENV: 'production', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real' },
      { VERCEL_ENV: 'preview', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real' },
      { CHECK_FIXTURE: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real' },
    ]) {
      await withEnv(env, async () => {
        const host = 'aivisibilitychecker.app';
        const res = await postFixture(
          { brand: 'Notion', elapsed: 2000, fixture: true, CHECK_FIXTURE: '1', mode: 'fixture' },
          { host, url: `https://${host}/api/check?fixture=1&CHECK_FIXTURE=1` },
        );
        // No OPENAI_API_KEY here, so the real path stops at "warming up" before any spend.
        assert.equal(res.status, 503);
        assert.equal(res.headers.get(FIXTURE_HEADER), null);
        assert.equal((await res.json()).error, 'The checker is warming up. Please try again later.');
      });
    }
    // Same for a Preview host with the variable unset, and a header or query that names the fixture.
    await withEnv({ VERCEL_ENV: 'preview', NODE_ENV: 'production', HASH_SALT: 'test-salt-not-real' }, async () => {
      const res = await POST(new Request('https://preview.example/api/check?fixture=1', {
        method: 'POST',
        headers: { origin: 'https://preview.example', host: 'preview.example', 'content-type': 'application/json', [FIXTURE_HEADER]: '1' },
        body: JSON.stringify({ brand: 'Notion', elapsed: 2000, fixture: true }),
      }));
      assert.equal(res.status, 503);
      assert.equal(res.headers.get(FIXTURE_HEADER), null);
    });
  } finally {
    console.error = spy;
    globalThis.fetch = realFetch;
  }
});

test('the fixture branch returns before every OpenAI, counter, budget, cache and Blob call', () => {
  const src = readFileSync(new URL('../app/api/check/route.js', import.meta.url), 'utf8');
  const start = src.indexOf('if (checkFixtureEnabled(req))');
  assert.ok(start > 0);
  const end = src.indexOf("if ((process.env.OPENAI_API_KEY");
  assert.ok(end > start);
  const block = src.slice(start, end);
  for (const banned of ['OPENAI', 'readJSON', 'setJSON', 'reserveSpend', 'refundSpend', 'settleMonthCost', 'heldWithinBudget', 'runVisibilityCheck', 'saveRawAnswers', 'trackEvent', 'fetch(']) {
    assert.equal(block.includes(banned), false, banned);
  }
  assert.ok(block.includes('return Response.json('));
  for (const spend of ['readJSON(cacheKey)', 'reserveSpend(', 'runVisibilityCheck(', 'setJSON(cacheKey']) {
    assert.ok(src.indexOf(spend) > end, `${spend} must come after the fixture branch`);
  }
});

test('the real result view renders the fixture payload with the text a monitor asserts', () => {
  const payload = publicResult(fixtureCheckResult({ brand: 'PathProofTest', category: 'website monitoring' }), { id: 'b'.repeat(24), cached: false });
  const html = renderToStaticMarkup(Result({ d: payload }));
  assert.ok(html.includes('id="result"'));
  assert.ok(html.includes('The questions we asked'));
  assert.ok(html.includes('2/3'));
  assert.ok(html.includes('visibility score (0–100)'));
  assert.ok(html.includes(`>${payload.score}<`));
  assert.ok(html.includes('PathProofTest'));
});
