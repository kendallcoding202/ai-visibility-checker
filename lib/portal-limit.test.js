import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POST, PORTAL_DAILY_LIMIT } from '../app/api/tracking/portal/route.js';
import { hashKey } from './hash.js';
import { readJSON, resetStoreForTests, setJSON, setTestDoubles } from './store.js';
import { resetPrivateStoreForTests } from './privateStore.js';

const TOKEN = 'a'.repeat(43);
const IP = '203.0.113.44';

function portalRequest(ip = IP, token = TOKEN) {
  return new Request('https://aivisibilitychecker.app/api/tracking/portal', {
    method: 'POST',
    headers: {
      origin: 'https://aivisibilitychecker.app',
      host: 'aivisibilitychecker.app',
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ token }),
  });
}

function dayKey(prefix, value) {
  const day = new Date().toISOString().slice(0, 10);
  return `${prefix}/${day}/${hashKey(value)}`;
}

test('parallel portal requests cannot pass the daily limit', async () => {
  resetStoreForTests();
  resetPrivateStoreForTests();
  setTestDoubles({ testSleep: async () => {} });
  const logs = [];
  const original = console.error;
  console.error = (...args) => { logs.push(args.map(String).join(' ')); };
  try {
    const near = PORTAL_DAILY_LIMIT - 1;
    await setJSON(dayKey('portal-ip', IP), { n: near });
    const raced = await Promise.all(Array.from({ length: 8 }, () => POST(portalRequest())));
    const opened = raced.filter((res) => res.status !== 429);
    const blocked = raced.filter((res) => res.status === 429);
    assert.equal(opened.length, 1);
    assert.equal(blocked.length, 7);
    assert.equal((await readJSON(dayKey('portal-ip', IP))).value.n, PORTAL_DAILY_LIMIT);
    for (const res of blocked) {
      assert.deepEqual(await res.json(), { error: 'Too many billing requests. Try again tomorrow.' });
    }

    const burstIp = '203.0.113.45';
    const burstToken = 'b'.repeat(43);
    const burst = await Promise.all(Array.from({ length: PORTAL_DAILY_LIMIT + 10 }, () => POST(portalRequest(burstIp, burstToken))));
    const allowed = burst.filter((res) => res.status !== 429).length;
    const denied = burst.filter((res) => res.status === 429).length;
    const ipCount = (await readJSON(dayKey('portal-ip', burstIp))).value.n;
    const tokenCount = (await readJSON(dayKey('portal-token', burstToken))).value.n;
    assert.equal(allowed + denied, PORTAL_DAILY_LIMIT + 10);
    assert.equal(allowed >= 1, true);
    assert.equal(allowed <= PORTAL_DAILY_LIMIT, true);
    assert.equal(denied >= 10, true);
    assert.equal(ipCount <= PORTAL_DAILY_LIMIT, true);
    assert.equal(tokenCount <= PORTAL_DAILY_LIMIT, true);
    assert.equal(logs.some((line) => line.includes(TOKEN) || line.includes(burstToken) || line.includes(burstIp) || line.includes(IP)), false);
  } finally {
    console.error = original;
    setTestDoubles();
    resetStoreForTests();
    resetPrivateStoreForTests();
  }
});
