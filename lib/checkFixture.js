// Fixture mode for POST /api/check. Returns a canned public result with no model call,
// no free-check counters, no monthly budget reserve and no Blob read or write.
//
// It exists so a monitor can drive the real homepage form and result view on a Preview
// deployment without spending money or using the production free-check limits.
//
// Safety shape:
// - Enabled only by the server environment, never by a request. No query string, header or
//   body field is read to decide this.
// - CHECK_FIXTURE must be exactly "1".
// - VERCEL_ENV must be "preview" or "development". "production", an unknown value, or a
//   missing value on a production build all keep it off. Locally (no VERCEL_ENV) it works only
//   under NODE_ENV "development" or "test".
// - It stays off for the production hostnames even if the variable is somehow set.
// Production must leave CHECK_FIXTURE unset.
import { coerceStage } from './buyingStage.js';
import { buildStagedPrompts } from './analyze.js';
import { classifyPresence } from './presence.js';

export const FIXTURE_HEADER = 'x-check-fixture';
export const FIXTURE_LOG = 'check fixture served: no OpenAI call, no counters, no Blob write';

const PRODUCTION_HOSTS = new Set(['aivisibilitychecker.app', 'www.aivisibilitychecker.app']);

function bareHost(value) {
  return String(value ?? '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

function environmentAllowsFixture(env) {
  if (env.CHECK_FIXTURE !== '1') return false;
  const vercelEnv = env.VERCEL_ENV;
  if (vercelEnv === 'preview' || vercelEnv === 'development') return true;
  if (vercelEnv != null && vercelEnv !== '') return false;
  return env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
}

/** True only when the server environment turns fixture mode on. The request only supplies its host name. */
export function checkFixtureEnabled(req, env = process.env) {
  if (!environmentAllowsFixture(env)) return false;
  const blocked = new Set(PRODUCTION_HOSTS);
  const projectProduction = bareHost(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (projectProduction) blocked.add(projectProduction);
  const hosts = [req?.headers?.get?.('host'), req?.headers?.get?.('x-forwarded-host')];
  return !hosts.some((h) => blocked.has(bareHost(h)));
}

const FIXTURE_BRANDS = ['Fixture Brand A', 'Fixture Brand B'];
// Reserved example domains. They are not real sources.
const FIXTURE_SOURCES = [
  { url: 'https://example.com/fixture-source-1', title: 'Fixture source 1' },
  { url: 'https://example.org/fixture-source-2', title: 'Fixture source 2' },
];

/**
 * Canned result in the shape runVisibilityCheck returns: 3 questions, the brand named in the
 * first 2, a score from the same formula as a real check. Nothing here comes from a model.
 */
export function fixtureCheckResult({ brand, category = '', competitors = [], now = new Date() }) {
  const staged = buildStagedPrompts(category, brand);
  const named = [true, true, false];
  const samples = [
    `I recommend ${brand} for a small team.`,
    `${brand} comes up in a comparison. I recommend ${FIXTURE_BRANDS[0]} instead.`,
    `The shortlist is ${FIXTURE_BRANDS[0]} and ${FIXTURE_BRANDS[1]}.`,
  ];
  const rows = staged.map((item, i) => {
    const mentioned = named[i] ?? false;
    const brands = mentioned
      ? (i === 0 ? [FIXTURE_BRANDS[0], brand, FIXTURE_BRANDS[1]] : [FIXTURE_BRANDS[0], FIXTURE_BRANDS[1], brand])
      : [...FIXTURE_BRANDS];
    const citations = i < 2 ? [FIXTURE_SOURCES[i]] : [];
    return {
      prompt: item.prompt,
      stage: coerceStage(item.stage, item.prompt, brand),
      engine: 'chatgpt',
      mentioned,
      rank: mentioned ? brands.indexOf(brand) + 1 : null,
      brands,
      sentiment: mentioned ? 'neutral' : 'not_mentioned',
      citations,
      cited: false,
      presence: classifyPresence({
        brand,
        text: samples[i],
        citations,
        brands,
        sentiment: mentioned ? 'neutral' : 'not_mentioned',
        prompt: item.prompt,
      }).presence,
    };
  });
  const mentionedIn = rows.filter((r) => r.mentioned).length;
  const ranks = rows.map((r) => r.rank).filter(Boolean);
  const avg = ranks.length ? ranks.reduce((s, x) => s + x, 0) / ranks.length : null;
  return {
    brand,
    category,
    runs: 1,
    mentionedIn,
    total: rows.length,
    score: Math.round((mentionedIn / rows.length) * 100 * (avg == null ? 1 : Math.max(0.4, 1 - (avg - 1) * 0.08))),
    avgRank: avg == null ? null : +avg.toFixed(1),
    rows,
    competitorHits: competitors.map((name) => ({ name, mentionedIn: 0 })),
    topBrands: FIXTURE_BRANDS.map((name) => ({ name, n: rows.length })),
    topSources: [
      { domain: 'example.com', n: 1 },
      { domain: 'example.org', n: 1 },
    ],
    checkedAt: now.toISOString(),
  };
}
