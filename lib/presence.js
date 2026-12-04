// Recommended vs mentioned vs cited, from answer text and citations already stored.
// No model call. The score and the mention count are unchanged.
import { brandCore, brandsMatch, findBrandMention, host } from './analyze.js';

export const PRESENCE = Object.freeze({
  recommended: 'recommended',
  mentionedOnly: 'mentioned_only',
  citedLinkOnly: 'cited_link_only',
  notPresent: 'not_present',
});

const CODES = new Set(Object.values(PRESENCE));

export const PRESENCE_LABEL = Object.freeze({
  recommended: 'Recommended',
  mentioned_only: 'Mentioned only',
  cited_link_only: 'Cited link only',
  not_present: 'Not present',
});

export const PRESENCE_LEGEND = 'Recommended means the answer suggests the brand. Mentioned only means the name appears without a suggestion. Cited link only means a source link matches the site and the answer does not name the brand. Not present means the answer does not name the brand and does not link the site.';

const FRAME = /\b(best|recommend\w*|shortlist|top|alternatives|options|highest|who should|should i)\b/i;
const NEGATIVE = /\b(not|never|don'?t|do not|doesn'?t|does not|wouldn'?t|would not|won'?t|will not|avoid|skip|stay away|instead of|rather than)\b/i;
const ATTRIBUTION = /(?:according to|as reported by|cited by|source:|via|from)\s+$/i;
const CUE_SOURCE = [
  /\brecommend(?:s|ed|ing)?\b/gi,
  /\bsuggest(?:s|ed|ing)?\b/gi,
  /\b(?:top picks?|best choices?|best options?|best bets?|strong choices?|good fits?|worth trying|worth considering)\b/gi,
  /\b(?:go with|opt for)\b/gi,
  /\b(?:i(?:'d| would) (?:choose|use|pick)|you should (?:use|try|consider))\b/gi,
];

function domainName(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 200 || /[\s<>]/.test(raw)) return '';
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    const name = new URL(withScheme).hostname.replace(/^www\./i, '').toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(name) || !name.includes('.') || name.includes('..')) return '';
    return name;
  } catch {
    return '';
  }
}

/** True when a citation host is the brand site, or the host label is the brand. */
export function citationMatchesBrand(citations, { brand, domain } = {}) {
  const wanted = domainName(domain);
  const core = brandCore(brand).replace(/\s+/g, '');
  for (const item of citations ?? []) {
    const url = typeof item === 'string' ? item : item?.url;
    const name = host(url);
    if (!name) continue;
    if (wanted && (name === wanted || name.endsWith(`.${wanted}`))) return true;
    if (!wanted && core.length >= 3) {
      const label = name.split('.')[0].replace(/[^a-z0-9]/g, '');
      if (label === core) return true;
    }
  }
  return false;
}

function sentences(text) {
  return String(text ?? '').split(/\n+|(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function negatedAround(sentence, start, end, brandAt) {
  const left = Math.max(0, Math.min(start, brandAt) - 24);
  const right = Math.max(end, brandAt);
  return NEGATIVE.test(sentence.slice(left, right));
}

function attributed(sentence, brandAt) {
  return ATTRIBUTION.test(sentence.slice(Math.max(0, brandAt - 24), brandAt));
}

function closerOther(sentence, cueAt, brandAt, brand, brands) {
  const ours = Math.abs(brandAt - cueAt);
  for (const other of brands ?? []) {
    if (!other || brandsMatch(other, brand)) continue;
    const at = findBrandMention(sentence, other);
    if (at >= 0 && Math.abs(at - cueAt) < ours) return true;
  }
  return false;
}

function cueRecommends(sentence, brand, brands) {
  const brandAt = findBrandMention(sentence, brand);
  if (brandAt < 0 || attributed(sentence, brandAt)) return false;
  for (const source of CUE_SOURCE) {
    source.lastIndex = 0;
    let match;
    while ((match = source.exec(sentence))) {
      const cueAt = match.index;
      if (Math.abs(brandAt - cueAt) > 120) continue;
      if (negatedAround(sentence, cueAt, cueAt + match[0].length, brandAt)) continue;
      if (closerOther(sentence, cueAt, brandAt, brand, brands)) continue;
      const betweenStart = Math.min(cueAt + match[0].length, brandAt);
      const betweenEnd = Math.max(cueAt, brandAt);
      if (/\b(over|than)\b/i.test(sentence.slice(betweenStart, betweenEnd))) continue;
      return true;
    }
  }
  return false;
}

function shortlistRecommends(sentence, brand) {
  const cue = sentence.match(/\b(best (?:options|tools|choices|picks)|top picks|recommend(?:s|ed)?|shortlist)\b/i);
  if (!cue) return false;
  const beforeCue = sentence.slice(Math.max(0, cue.index - 24), cue.index);
  if (NEGATIVE.test(beforeCue)) return false;
  const after = sentence.slice(cue.index + cue[0].length);
  const at = findBrandMention(after, brand);
  if (at < 0 || at > 160) return false;
  const between = after.slice(0, at);
  if (NEGATIVE.test(between) || /\b(over|than)\b/i.test(between)) return false;
  if (attributed(after, at)) return false;
  return /^(?:\s*(?:are|include|includes|:)\s+|\s*)/i.test(between);
}

function listRecommends(text, prompt, brand) {
  if (!(FRAME.test(String(text ?? '')) || FRAME.test(String(prompt ?? '')))) return false;
  for (const line of String(text ?? '').split(/\n/)) {
    const match = line.match(/^\s*(?:\d{1,2}[.)]|[-*•])\s+(\S[\s\S]{0,180})$/);
    if (!match) continue;
    const body = match[1];
    const at = findBrandMention(body, brand);
    if (at < 0 || at > 48) continue;
    const before = body.slice(0, at);
    if (/\b(than|vs\.?|versus|over|not)\s+$/i.test(before)) continue;
    if (NEGATIVE.test(before) || attributed(body, at)) continue;
    return true;
  }
  return false;
}

/**
 * recommended, mentioned_only, cited_link_only, or not_present.
 * An empty string means there was no answer text and no citation to judge.
 */
export function classifyPresence({
  brand,
  text = '',
  citations = [],
  domain = '',
  brands = [],
  sentiment = '',
  prompt = '',
} = {}) {
  const answer = String(text ?? '');
  const hasText = answer.trim().length > 0;
  const hasCitations = Array.isArray(citations) && citations.length > 0;
  if (!brand || (!hasText && !hasCitations)) return { presence: '', label: '' };
  const named = hasText && findBrandMention(answer, brand) >= 0;
  const cited = citationMatchesBrand(citations, { brand, domain });
  let presence = PRESENCE.notPresent;
  if (named) {
    const recommended = sentences(answer).some((sentence) => (
      cueRecommends(sentence, brand, brands) || shortlistRecommends(sentence, brand)
    )) || listRecommends(answer, prompt, brand);
    presence = recommended ? PRESENCE.recommended : PRESENCE.mentionedOnly;
    if (presence === PRESENCE.recommended && sentiment === 'negative') presence = PRESENCE.mentionedOnly;
  } else if (cited) {
    presence = PRESENCE.citedLinkOnly;
  }
  return { presence, label: PRESENCE_LABEL[presence] };
}

export function isPresence(value) {
  return CODES.has(value);
}

export function engineLabel(engine) {
  if (engine === 'chatgpt') return 'ChatGPT';
  if (engine === 'perplexity') return 'Perplexity';
  return '';
}

export function presenceLine(row) {
  const code = row?.presence;
  let base;
  if (!PRESENCE_LABEL[code]) {
    base = row?.mentioned ? (row.rank ? `Mentioned, #${row.rank}` : 'Mentioned') : 'Not mentioned';
  } else {
    base = PRESENCE_LABEL[code];
    if ((code === 'recommended' || code === 'mentioned_only') && row?.rank) base = `${base}, #${row.rank}`;
  }
  const engine = engineLabel(row?.engine);
  return engine ? `${engine}: ${base}` : base;
}

export function presenceClass(code, mentioned) {
  if (code === 'recommended') return 'yes';
  if (code === 'mentioned_only' || code === 'cited_link_only') return 'n';
  if (code === 'not_present') return 'no';
  return mentioned ? 'yes' : 'no';
}
