import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPresence, citationMatchesBrand, engineLabel, presenceClass, presenceLine, PRESENCE_LEGEND } from './presence.js';
import { buildPaidReport } from './paidReportDocument.js';

const prompt = 'What are the best tools right now? Give me a ranked shortlist.';

test('an explicit suggestion is recommended', () => {
  const result = classifyPresence({
    brand: 'Acme',
    text: 'I recommend Acme for small teams.',
    brands: ['Acme'],
    prompt,
  });
  assert.equal(result.presence, 'recommended');
  assert.equal(result.label, 'Recommended');
});

test('a name without a suggestion is mentioned only', () => {
  const result = classifyPresence({
    brand: 'Acme',
    text: 'Acme is a tool in this category. I recommend Beta instead.',
    brands: ['Acme', 'Beta'],
    prompt,
  });
  assert.equal(result.presence, 'mentioned_only');
  const other = classifyPresence({
    brand: 'Beta',
    text: 'Acme is a tool in this category. I recommend Beta instead.',
    brands: ['Acme', 'Beta'],
    prompt,
  });
  assert.equal(other.presence, 'recommended');
});

test('a negated suggestion is not a recommendation', () => {
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'I would not recommend Acme.',
    brands: ['Acme'],
    prompt,
  }).presence, 'mentioned_only');
  assert.equal(classifyPresence({
    brand: 'Beta',
    text: 'I recommend Acme, not Beta.',
    brands: ['Acme', 'Beta'],
    prompt,
  }).presence, 'mentioned_only');
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'I recommend Acme, not Beta.',
    brands: ['Acme', 'Beta'],
    prompt,
  }).presence, 'recommended');
});

test('a comma-separated shortlist recommends each named brand', () => {
  const text = 'The best options are Acme, Beta, and Gamma.';
  for (const brand of ['Acme', 'Beta', 'Gamma']) {
    assert.equal(classifyPresence({
      brand, text, brands: ['Acme', 'Beta', 'Gamma'], prompt,
    }).presence, 'recommended', brand);
  }
});

test('a numbered answer subject is recommended, and the brand after than is not', () => {
  const text = '1. Beta is better than Acme';
  assert.equal(classifyPresence({
    brand: 'Beta', text, brands: ['Beta', 'Acme'], prompt,
  }).presence, 'recommended');
  assert.equal(classifyPresence({
    brand: 'Acme', text, brands: ['Beta', 'Acme'], prompt,
  }).presence, 'mentioned_only');
});

test('attribution is not a recommendation', () => {
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'According to Acme, the market is growing. I recommend Beta.',
    brands: ['Acme', 'Beta'],
    prompt,
  }).presence, 'mentioned_only');
});

test('negative sentiment keeps a suggested brand at mentioned only', () => {
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'I recommend Acme for small teams.',
    brands: ['Acme'],
    sentiment: 'negative',
    prompt,
  }).presence, 'mentioned_only');
});

test('a matching source link without the name is cited link only', () => {
  const citations = [{ url: 'https://www.acme.com/pricing', title: 'Pricing' }];
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'One writeup compares the category.',
    citations,
    domain: 'acme.com',
    prompt,
  }).presence, 'cited_link_only');
  assert.equal(citationMatchesBrand(citations, { brand: 'Acme', domain: 'acme.com' }), true);
});

test('a host label can match the brand, and a longer name does not', () => {
  assert.equal(classifyPresence({
    brand: 'Monday',
    text: 'Sources are listed below.',
    citations: [{ url: 'https://monday.com/blog' }],
  }).presence, 'cited_link_only');
  assert.equal(classifyPresence({
    brand: 'Notion',
    text: 'Sources are listed below.',
    citations: [{ url: 'https://notional.com/notes' }],
  }).presence, 'not_present');
});

test('no name and no matching link is not present', () => {
  assert.equal(classifyPresence({
    brand: 'Acme',
    text: 'Beta and Gamma are the two names here.',
    brands: ['Beta', 'Gamma'],
    citations: [{ url: 'https://example.com/list' }],
    domain: 'acme.com',
    prompt,
  }).presence, 'not_present');
});

test('an empty answer is not classified', () => {
  assert.deepEqual(classifyPresence({ brand: 'Acme' }), { presence: '', label: '' });
});

test('labels name the engine when the row has one', () => {
  assert.equal(engineLabel('chatgpt'), 'ChatGPT');
  assert.equal(engineLabel('perplexity'), 'Perplexity');
  assert.equal(presenceLine({ presence: 'recommended', engine: 'perplexity', rank: 2 }), 'Perplexity: Recommended, #2');
  assert.equal(presenceLine({ presence: 'cited_link_only', engine: 'chatgpt' }), 'ChatGPT: Cited link only');
  assert.equal(presenceLine({ mentioned: true, rank: 3 }), 'Mentioned, #3');
  assert.equal(presenceLine({ mentioned: false }), 'Not mentioned');
  assert.equal(presenceClass('recommended'), 'yes');
  assert.equal(presenceClass('mentioned_only'), 'n');
  assert.equal(presenceClass('cited_link_only'), 'n');
  assert.equal(presenceClass('not_present'), 'no');
});

test('the legend is plain and does not promise a result', () => {
  assert.equal(PRESENCE_LEGEND.includes('\u2014'), false);
  assert.equal(/guarantee|hurry|act now|limited time/i.test(PRESENCE_LEGEND), false);
  assert.match(PRESENCE_LEGEND, /Recommended means/);
  assert.match(PRESENCE_LEGEND, /Cited link only means/);
});

test('a report without stored answer text keeps the older mention line', () => {
  const prompt = 'What are the best docs tools right now? Give me a ranked shortlist.';
  const doc = buildPaidReport({
    result: {
      brand: 'Acme',
      mentionedIn: 1,
      total: 1,
      score: 40,
      rows: [{
        prompt,
        mentioned: true,
        rank: 1,
        brands: ['Acme'],
        citations: [{ url: 'https://acme.com/pricing' }],
      }],
    },
    answers: [],
  });
  const row = doc.sections.flatMap((section) => section.rows).find((item) => item.prompt === prompt);
  assert.equal(row.mention, 'Mentioned, #1');
  assert.equal(row.presence, '');
  const withText = buildPaidReport({
    result: {
      brand: 'Acme',
      domain: 'acme.com',
      mentionedIn: 1,
      total: 2,
      score: 40,
      rows: [
        { prompt, mentioned: true, rank: 1, brands: ['Acme'], citations: [{ url: 'https://example.com/list' }] },
        { prompt: 'Which docs platforms do experts rate highest in 2026?', mentioned: false, rank: null, brands: [], citations: [{ url: 'https://acme.com/pricing' }] },
      ],
    },
    answers: [
      { prompt, text: 'I recommend Acme for a small team.' },
      { prompt: 'Which docs platforms do experts rate highest in 2026?', text: 'A comparison page covers the category.' },
    ],
  });
  const rows = withText.sections.flatMap((section) => section.rows);
  assert.equal(rows.find((item) => item.prompt === prompt).mention, 'ChatGPT: Recommended, #1');
  assert.equal(rows.find((item) => item.mention.includes('Cited link only')).mention, 'ChatGPT: Cited link only');
  assert.match(withText.presenceLegend, /Cited link only means/);
});
