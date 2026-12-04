// Search Console connect is off unless SEARCH_CONSOLE_ENABLED is exactly 1.
// Generative AI metrics: the Search Analytics API reference (updated 2026-11-16)
// has no type, dimension, or searchAppearance for AI Overviews, AI Mode, query
// groups, or impression share. The 2026-12-01 Search Central post describes those
// reports in the Search Console UI and does not name an API method. Do not invent them.

export const SEARCH_CONSOLE_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

export const SEARCH_ANALYTICS_TYPES = Object.freeze([
  'discover', 'googleNews', 'news', 'image', 'video', 'web', 'webMultimodal',
]);

/** Empty until Google documents a generative AI search type. Do not guess a name. */
export const GENERATIVE_SEARCH_TYPES = Object.freeze([]);

/** Empty until the search appearance table documents AI Overviews or AI Mode. */
export const GENERATIVE_SEARCH_APPEARANCES = Object.freeze([]);

export const API_REFERENCE_UPDATED = '2026-11-16';

const READABLE = new Set(['siteOwner', 'siteFullUser', 'siteRestrictedUser']);

export const GSC_COPY = Object.freeze({
  title: 'Google Search Console',
  intro: 'Connect a Search Console property on this Google account. AI Overviews and AI Mode stay next to the ChatGPT results on this page.',
  gapTitle: 'Generative AI metrics are not in the API',
  gapBody: 'Google shows AI Overviews and AI Mode in Search Console, including query groups, impressions, clicks, and click rate. The Search Analytics API, updated 16 Nov 2026, has no search type or dimension for those reports. The 1 Dec 2026 Search Central post describes them in Search Console and does not name an API method. This page does not estimate those numbers.',
  queryGroups: 'Query groups: not returned by the API.',
  impressionShare: 'Impression share: not returned by the API.',
  clicks: 'Clicks, impressions, and click rate for AI Overviews and AI Mode: not returned as a separate report.',
  connect: 'Connect Search Console',
  disconnect: 'Disconnect Search Console',
  disconnectNote: 'Disconnect deletes the saved token and asks Google to revoke it.',
  choose: 'Choose a property from this Google account.',
  useProperty: 'Use this property',
  notConnected: 'Search Console is not connected.',
  noProperties: 'This Google account has no Search Console properties.',
  quota: 'Google Search Console rate limit reached. Try again later.',
  error: 'Search Console could not be read. You can disconnect and connect again.',
  propertyMissing: 'The saved property is not on this Google account. Choose another.',
  denied: 'Google did not grant access. No token was saved.',
  ineligible: 'Search Console connect is available for an active monthly tracking subscription or a paid report.',
  unconfigured: 'Search Console connect is not configured.',
});

export function searchConsoleEnabled() {
  return process.env.SEARCH_CONSOLE_ENABLED === '1';
}

export function scopeAllowed(scope) {
  const parts = String(scope ?? '').split(/[\s,]+/).filter(Boolean);
  return parts.length === 1 && parts[0] === SEARCH_CONSOLE_SCOPE;
}

/** No request. There is no documented generative AI query to send. */
export function buildGenerativeQuery() {
  if (GENERATIVE_SEARCH_TYPES.length === 0 && GENERATIVE_SEARCH_APPEARANCES.length === 0) return null;
  return null;
}

export function mapSearchAnalyticsRows(body) {
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const out = [];
  for (const row of rows) {
    if (out.length >= 50) break;
    const clicks = Number(row?.clicks);
    const impressions = Number(row?.impressions);
    const ctr = Number(row?.ctr);
    const position = Number(row?.position);
    if (!Number.isFinite(clicks) || !Number.isFinite(impressions)) continue;
    out.push({
      keys: Array.isArray(row?.keys) ? row.keys.slice(0, 4).map((key) => String(key).slice(0, 300)) : [],
      clicks,
      impressions,
      ctr: Number.isFinite(ctr) ? ctr : null,
      position: Number.isFinite(position) ? position : null,
    });
  }
  return out;
}

/** Always the documented gap. Web totals are not relabeled as AI Overviews or AI Mode. */
export function generativeReport() {
  return {
    available: false,
    state: 'unavailable',
    queryGroups: null,
    impressionShare: null,
    clicks: null,
    impressions: null,
    ctr: null,
    aiOverviews: null,
    aiMode: null,
    source: `Search Analytics API reference, updated ${API_REFERENCE_UPDATED}`,
    note: GSC_COPY.gapBody,
    queryGroupsLine: GSC_COPY.queryGroups,
    impressionShareLine: GSC_COPY.impressionShare,
    clicksLine: GSC_COPY.clicks,
  };
}

function blockedHost(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0.0.0.0' || host.includes(':')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return false;
}

/** A Search Console property string. This does not fetch the URL. */
export function isPropertyShape(siteUrl) {
  if (typeof siteUrl !== 'string') return false;
  const value = siteUrl.trim();
  if (value !== siteUrl || value.length < 4 || value.length > 200) return false;
  if (/[\s\r\n\\@]/.test(value)) return false;
  if (value.startsWith('sc-domain:')) {
    const domain = value.slice('sc-domain:'.length).toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(domain) || !domain.includes('.') || domain.includes('..')) return false;
    if (blockedHost(domain)) return false;
    return true;
  }
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password || url.search || url.hash) return false;
  if (blockedHost(url.hostname)) return false;
  return true;
}

export function mapSiteList(body) {
  const entries = Array.isArray(body?.siteEntry) ? body.siteEntry : [];
  const out = [];
  const seen = new Set();
  for (const entry of entries) {
    const siteUrl = typeof entry?.siteUrl === 'string' ? entry.siteUrl : '';
    const permissionLevel = typeof entry?.permissionLevel === 'string' ? entry.permissionLevel : '';
    if (!isPropertyShape(siteUrl) || !READABLE.has(permissionLevel) || seen.has(siteUrl)) continue;
    seen.add(siteUrl);
    out.push({ siteUrl, permissionLevel });
    if (out.length >= 50) break;
  }
  return out;
}

/** Exact match against the API list. A caller-supplied URL is not fetched. */
export function propertyAllowed(siteUrl, properties) {
  if (!isPropertyShape(siteUrl)) return false;
  return (properties ?? []).some((item) => item?.siteUrl === siteUrl);
}

export function searchConsoleView({ connected, property = '', properties = [], httpStatus = 0 } = {}) {
  const gap = generativeReport();
  const list = Array.isArray(properties) ? properties : [];
  if (!connected) {
    return {
      state: 'not_connected', connected: false, property: null, properties: [], gap, message: GSC_COPY.notConnected,
    };
  }
  if (httpStatus === 429) {
    return {
      state: 'quota', connected: true, property: property || null, properties: list, gap, message: GSC_COPY.quota,
    };
  }
  if (httpStatus >= 400) {
    return {
      state: 'error', connected: true, property: property || null, properties: [], gap, message: GSC_COPY.error,
    };
  }
  if (!list.length) {
    return {
      state: 'no_data', connected: true, property: null, properties: [], gap, message: GSC_COPY.noProperties,
    };
  }
  if (!property) {
    return {
      state: 'choose_property', connected: true, property: null, properties: list, gap, message: GSC_COPY.choose,
    };
  }
  if (!propertyAllowed(property, list)) {
    return {
      state: 'no_data', connected: true, property: null, properties: list, gap, message: GSC_COPY.propertyMissing,
    };
  }
  return {
    state: 'unavailable', connected: true, property, properties: list, gap, message: GSC_COPY.gapBody,
  };
}
