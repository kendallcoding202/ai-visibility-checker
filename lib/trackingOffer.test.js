import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GET } from '../app/api/flags/route.js';
import Home from '../app/page.js';
import Pricing from '../app/pricing/page.js';
import Result from '../app/Result.js';
import Success from '../app/tracking/success/page.js';
import { TrackingOffer } from '../app/TrackingOffer.js';
import Compare from '../app/ai-visibility-tracker-vs-otterly-profound-peec-semrush/page.js';
import Keyword from '../app/ai-visibility-tracker-vs-keyword/page.js';
import BestTools from '../app/best-ai-visibility-tools/page.js';
import HubFree from '../app/business-hub-vs-free-ai-visibility-checker/page.js';
import HubTracker from '../app/business-hub-vs-ai-visibility-tracker/page.js';
import { resetStripeForTests, setStripeForTests, createTrackingCheckout } from './stripeApi.js';
import HowTo from '../app/how-to-check-if-chatgpt-mentions-your-brand/page.js';
import Otterly from '../app/otterly-alternatives/page.js';
import Profound from '../app/profound-alternatives/page.js';
import { generateMetadata, pricingDescription } from '../app/pricing/page.js';
import { reportEmail } from './emailCopy.js';
import { PAID_REPORT_PRICE } from './paidReport.js';
import { trackingOfferActive, trackingPromotionCode } from './trackingOffer.js';
import {
  TRACKING_SUCCESS_BODY,
  TRACKING_TIER_PRICE,
  trackingCheckoutLabel,
  trackingIncludedAnswer,
  trackingReportLine,
  trackingTierCard,
} from './trackingTier.js';
import { trackingOfferElement, trackingTierElement } from './trackingTierView.js';

const PROMO = 'promo_testTrackingOffer';
const ENDS = '2026-12-01T06:59:59Z';
const ENDS_MS = Date.parse(ENDS);
const PRICE = 'price_testtracking';
const FORBIDDEN = ['hurry', 'limited', 'guarantee', 'only'];
const SALE_COPY = [
  'Black Friday',
  'Cyber Monday',
  'BF2026',
  '$15/month',
  'first 3 months',
  'Offer ends',
  'tracking-offer-banner',
  'Nov 30, 11:59 PM MT',
];
const CLIENT_FILES = [
  'app/Checker.js',
  'app/Result.js',
  'app/ResultClient.js',
  'app/TrackingOffer.js',
  'app/TrackingCheckout.js',
  'lib/trackingTier.js',
  'lib/trackingTierView.js',
];
const ENV = [
  'STRIPE_TRACKING_PROMO_ID',
  'TRACKING_OFFER_ENDS_AT',
  'STRIPE_TRACKING_PRICE_ID',
  'STRIPE_SECRET_KEY',
  'TRACKING_TIER_ENABLED',
  'PAID_REPORT_ENABLED',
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

function silence() {
  const logs = [];
  const prev = console.error;
  console.error = (...args) => { logs.push(args.join(' ')); };
  return { logs, restore() { console.error = prev; } };
}

function sampleResult() {
  return {
    id: 'abc123abc123abc123abc123',
    brand: 'Notion',
    category: 'project management',
    mentionedIn: 2,
    total: 3,
    score: 72,
    avgRank: 2,
    runs: 1,
    cached: false,
    checkedAt: '2026-11-23T18:00:00.000Z',
    topBrands: [{ name: 'Notion', n: 2 }],
    competitorHits: [],
    topSources: [{ domain: 'www.g2.com', n: 1 }],
    rows: [{ prompt: 'What is the best project management tool?', mentioned: true, rank: 1, brands: ['Notion'] }],
  };
}

function listPriceCopy() {
  return [
    trackingCheckoutLabel(),
    trackingReportLine(),
    trackingIncludedAnswer(),
    trackingTierCard('Notion').price,
    TRACKING_SUCCESS_BODY,
  ];
}

function assertNoSaleCopy(text, label) {
  for (const phrase of SALE_COPY) {
    assert.equal(text.includes(phrase), false, `${phrase} in ${label}`);
  }
}

function sourceFiles() {
  const root = new URL('..', import.meta.url).pathname;
  const out = [];
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.next' || name === '.git') continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(js|css|md|txt|example)$/.test(name) && !name.endsWith('.test.js')) out.push(path);
    }
  }
  walk(root);
  return out;
}

function pagesMarkup() {
  return renderToStaticMarkup(createElement('div', null,
    createElement(Home),
    createElement(Pricing),
    createElement(HowTo),
    createElement(Compare),
    createElement(Profound),
    createElement(Otterly),
    createElement(Keyword),
    createElement(BestTools),
    createElement(HubFree),
    createElement(HubTracker),
    createElement(Success),
    trackingOfferElement(true, 'Notion', 'abc'),
    trackingTierElement(true, 'Notion'),
    createElement(TrackingOffer, { brand: 'Notion', resultId: 'abc' }),
    createElement(Result, { d: sampleResult(), showTrackingTier: true, showPaidReport: true }),
  ));
}

test('tracking offer is active only before the end, with a promotion code id and a parseable end', () => {
  const prev = saveEnv();
  try {
    delete process.env.STRIPE_TRACKING_PROMO_ID;
    delete process.env.TRACKING_OFFER_ENDS_AT;
    assert.equal(trackingOfferActive(ENDS_MS - 1), false);
    assert.equal(trackingPromotionCode(ENDS_MS - 1), '');

    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    process.env.TRACKING_OFFER_ENDS_AT = ENDS;
    assert.equal(trackingOfferActive(ENDS_MS - 1), true);
    assert.equal(trackingOfferActive(ENDS_MS), false);
    assert.equal(trackingOfferActive(ENDS_MS + 1), false);
    assert.equal(trackingPromotionCode(ENDS_MS - 1), PROMO);
    assert.equal(trackingPromotionCode(ENDS_MS), '');

    process.env.STRIPE_TRACKING_PROMO_ID = `  ${PROMO}  `;
    process.env.TRACKING_OFFER_ENDS_AT = `  ${ENDS}  `;
    assert.equal(trackingOfferActive(ENDS_MS - 1), true);

    process.env.TRACKING_OFFER_ENDS_AT = '2099-01-01T00:00:00.000Z';
    assert.equal(trackingOfferActive(), true);
    process.env.TRACKING_OFFER_ENDS_AT = '2000-01-01T00:00:00.000Z';
    assert.equal(trackingOfferActive(), false);

    process.env.TRACKING_OFFER_ENDS_AT = ENDS;
    for (const id of ['', 'promo_', 'promo_has space', 'coupon_abc', 'PROMO_abc', 'promo_abc!', 'notpromo_abc']) {
      process.env.STRIPE_TRACKING_PROMO_ID = id;
      assert.equal(trackingOfferActive(ENDS_MS - 1), false, id);
    }
    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    for (const date of ['', 'not-a-date', 'tomorrow', '06:59:59Z']) {
      process.env.TRACKING_OFFER_ENDS_AT = date;
      assert.equal(trackingOfferActive(ENDS_MS - 1), false, date);
    }
    delete process.env.STRIPE_TRACKING_PROMO_ID;
    process.env.TRACKING_OFFER_ENDS_AT = ENDS;
    assert.equal(trackingOfferActive(ENDS_MS - 1), false);
    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    delete process.env.TRACKING_OFFER_ENDS_AT;
    assert.equal(trackingOfferActive(ENDS_MS - 1), false);
  } finally {
    restoreEnv(prev);
  }
});

test('public tracking copy stays at the list price', () => {
  assert.equal(trackingCheckoutLabel(), 'Continue to checkout');
  assert.equal(TRACKING_TIER_PRICE, '$24/month');
  assert.equal(trackingReportLine(), 'Weekly re-checks of this saved brand on ChatGPT with web search are $24/month. Each result includes the run count and the raw answers. Cancel anytime.');
  assert.equal(trackingIncludedAnswer(), 'Monthly tracking is $24/month when that plan is offered. One saved brand is re-checked weekly on ChatGPT with web search. Each result is emailed with the run count and the raw answers. Cancel anytime.');
  const card = trackingTierCard('Notion');
  assert.equal(card.price, TRACKING_TIER_PRICE);
  assert.equal(card.offerNote, '');
  assert.equal(TRACKING_SUCCESS_BODY.startsWith('Checkout is complete for monthly tracking at $24/month.'), true);
  const tierSrc = readFileSync(new URL('./trackingTier.js', import.meta.url), 'utf8');
  assert.equal(tierSrc.includes("'$24/month'"), true);
  assertNoSaleCopy(tierSrc, 'trackingTier.js');
  assert.equal(tierSrc.includes('$12'), false);
  assert.equal(tierSrc.includes('50%'), false);
  for (const copy of listPriceCopy()) {
    for (const word of FORBIDDEN) assert.equal(copy.toLowerCase().includes(word), false, `${word} in ${copy}`);
    assert.equal(copy.includes('\u2014'), false, copy);
    assertNoSaleCopy(copy, copy);
  }
});

test('checkout adds the promotion code only while the offer is active and retries once without it', async () => {
  const prev = saveEnv();
  const spy = silence();
  resetStripeForTests();
  try {
    process.env.STRIPE_TRACKING_PRICE_ID = PRICE;
    delete process.env.STRIPE_TRACKING_PROMO_ID;
    delete process.env.TRACKING_OFFER_ENDS_AT;
    const idle = [];
    setStripeForTests({
      checkout: { sessions: { create: async (input) => { idle.push(JSON.parse(JSON.stringify(input))); return { url: 'https://checkout.stripe.com/c/pay/cs_test_idle' }; } } },
    });
    const plain = await createTrackingCheckout({
      email: 'owner@example.com', brand: 'Notion', successUrl: 'https://aivisibilitychecker.app/tracking/success', cancelUrl: 'https://aivisibilitychecker.app/tracking/canceled',
    });
    assert.equal(plain.ok, true);
    assert.equal(idle.length, 1);
    assert.equal(idle[0].discounts, undefined);
    assert.equal(idle[0].allow_promotion_codes, undefined);
    assert.equal(JSON.stringify(idle[0]).includes(PROMO), false);

    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    process.env.TRACKING_OFFER_ENDS_AT = '2099-01-01T00:00:00.000Z';
    try {
      for (const code of ['resource_missing', 'promotion_code_max_redemptions', 'coupon_expired']) {
        const calls = [];
        setStripeForTests({
          checkout: { sessions: { create: async (input) => {
            calls.push(JSON.parse(JSON.stringify(input)));
            if (calls.length === 1) {
              const error = new Error(`No such promotion code: ${PROMO}`);
              error.code = code;
              throw error;
            }
            return { url: 'https://checkout.stripe.com/c/pay/cs_test_retry' };
          } } },
        });
        const retried = await createTrackingCheckout({
          email: 'owner@example.com', brand: 'Notion', successUrl: 'https://aivisibilitychecker.app/tracking/success', cancelUrl: 'https://aivisibilitychecker.app/tracking/canceled',
        });
        assert.equal(retried.ok, true, code);
        assert.equal(calls.length, 2, code);
        assert.deepEqual(calls[0].discounts, [{ promotion_code: PROMO }]);
        assert.equal(calls[0].allow_promotion_codes, undefined, code);
        assert.equal(calls[1].discounts, undefined, code);
        assert.equal(calls[1].allow_promotion_codes, undefined, code);
        assert.equal(calls[1].line_items[0].price, PRICE);
      }
      const calls = [];
      setStripeForTests({
        checkout: { sessions: { create: async (input) => {
          calls.push(JSON.parse(JSON.stringify(input)));
          return { url: 'https://checkout.stripe.com/c/pay/cs_test_discount' };
        } } },
      });
      const discounted = await createTrackingCheckout({
        email: 'owner@example.com', brand: 'Notion', successUrl: 'https://aivisibilitychecker.app/tracking/success', cancelUrl: 'https://aivisibilitychecker.app/tracking/canceled',
      });
      assert.equal(discounted.ok, true);
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].discounts, [{ promotion_code: PROMO }]);
      assert.equal(calls[0].allow_promotion_codes, undefined);
      assert.equal(JSON.stringify(discounted).includes(PROMO), false);
    } finally {
      process.env.TRACKING_OFFER_ENDS_AT = ENDS;
    }

    const logged = spy.logs.join('\n');
    assert.match(logged, /stripe checkout discount failed code=resource_missing/);
    assert.match(logged, /stripe checkout discount failed code=promotion_code_max_redemptions/);
    assert.match(logged, /stripe checkout discount failed code=coupon_expired/);
    assert.equal(logged.includes(PROMO), false);
    assert.equal(logged.includes('No such promotion code'), false);
  } finally {
    spy.restore();
    resetStripeForTests();
    restoreEnv(prev);
  }
});

test('the promotion code stays off the client props, flags, and rendered pages', async () => {
  const prev = saveEnv();
  try {
    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    process.env.TRACKING_OFFER_ENDS_AT = '2099-01-01T00:00:00.000Z';
    process.env.PAID_REPORT_ENABLED = '1';
    const flags = await GET();
    const body = await flags.json();
    assert.equal(body.trackingOffer, true);
    assert.equal(typeof body.trackingTier, 'boolean');
    assert.equal(typeof body.paidReport, 'boolean');
    assert.equal(typeof body.emailCapture, 'boolean');
    assert.equal(JSON.stringify(body).includes(PROMO), false);
    assert.equal(JSON.stringify(body).includes('promo_'), false);
    assert.equal(JSON.stringify(body).includes('STRIPE_TRACKING_PROMO_ID'), false);

    const offer = createElement(TrackingOffer, { brand: 'Notion', resultId: 'abc' });
    const tier = trackingTierElement(true, 'Notion');
    assert.equal(JSON.stringify(offer.props).includes(PROMO), false);
    assert.equal(JSON.stringify(offer.props).includes('promo_'), false);
    assert.equal(JSON.stringify(tier.props).includes(PROMO), false);

    const html = pagesMarkup();
    assertNoSaleCopy(html, 'pages while the checkout window is open');
    assert.equal(html.includes('id="tracking-offer-banner"'), false);
    assert.equal(html.includes(PROMO), false);
    assert.equal(html.includes('promo_'), false);
    assert.equal(html.includes('STRIPE_TRACKING_PROMO_ID'), false);
    assert.equal(html.includes(TRACKING_TIER_PRICE), true);
    assert.equal(html.includes('>Continue to checkout<'), true);
    assert.equal(html.includes(PAID_REPORT_PRICE), true);
    assert.equal(html.includes('$19'), true);

    process.env.TRACKING_TIER_ENABLED = '1';
    const mailed = reportEmail({
      snapshot: { brand: 'Notion', category: '', mentionedIn: 1, total: 3, score: 40, runs: 1, rows: [], topBrands: [], topSources: [] },
      answers: [],
      unsubUrl: 'https://aivisibilitychecker.app/email/unsubscribe?token=abc',
      trackerUrl: 'https://apify.com/crunchy_galaxy_qcr/ai-visibility-tracker',
    });
    assert.equal(mailed.text.includes(trackingReportLine()), true);
    assert.equal(mailed.html.includes(trackingReportLine()), true);
    assertNoSaleCopy(mailed.text, 'report email');
    assertNoSaleCopy(mailed.html, 'report email html');
    assert.equal(mailed.text.includes(PROMO), false);
    delete process.env.TRACKING_TIER_ENABLED;

    const meta = generateMetadata();
    assert.equal(meta.description, pricingDescription());
    assert.equal(meta.description.includes('New subscribers pay'), false);
    assert.equal(meta.description.includes(TRACKING_TIER_PRICE), true);
    assert.equal(meta.description.includes(PAID_REPORT_PRICE), true);
    assert.equal(meta.openGraph.description, meta.description);
    assert.equal(meta.twitter.description, meta.description);
    assertNoSaleCopy(meta.description, 'pricing metadata');
    assert.equal(meta.description.includes(PROMO), false);

    const success = renderToStaticMarkup(createElement(Success));
    assert.equal(success.includes(TRACKING_SUCCESS_BODY), true);
    assertNoSaleCopy(success, 'success page');
    const successSrc = readFileSync(new URL('../app/tracking/success/page.js', import.meta.url), 'utf8');
    assert.equal(successSrc.includes('sessions.retrieve'), false);
    assert.equal(successSrc.includes('amount_discount'), false);
    assert.equal(successSrc.includes('session_id'), false);

    for (const file of CLIENT_FILES) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      assert.equal(text.includes('STRIPE_TRACKING_PROMO_ID'), false, file);
      assert.equal(text.includes('lib/trackingOffer.js'), false, file);
      assert.equal(text.includes(PROMO), false, file);
      assertNoSaleCopy(text, file);
    }
    const webhook = readFileSync(new URL('../app/api/stripe/webhook/route.js', import.meta.url), 'utf8');
    assert.equal(webhook.includes('trackingOffer'), false);
    assert.equal(webhook.includes('STRIPE_TRACKING_PROMO_ID'), false);
    const checkoutRoute = readFileSync(new URL('../app/api/checkout/route.js', import.meta.url), 'utf8');
    assert.equal(checkoutRoute.includes('STRIPE_TRACKING_PROMO_ID'), false);
    assert.equal(checkoutRoute.includes('promotion_code'), false);
    assertNoSaleCopy(checkoutRoute, 'checkout route');
    const stripeApi = readFileSync(new URL('./stripeApi.js', import.meta.url), 'utf8');
    assert.equal(stripeApi.includes('trackingPromotionCode()'), true);
    assert.equal(stripeApi.includes('promo_'), false);
    assertNoSaleCopy(stripeApi, 'stripeApi');
  } finally {
    restoreEnv(prev);
  }
});

test('offer copy no longer renders on the homepage, pricing, or comparison pages', () => {
  const prev = saveEnv();
  try {
    process.env.STRIPE_TRACKING_PROMO_ID = PROMO;
    process.env.TRACKING_OFFER_ENDS_AT = new Date(Date.now() - 1000).toISOString();
    process.env.PAID_REPORT_ENABLED = '1';
    assert.equal(trackingOfferActive(), false);
    assert.equal(trackingPromotionCode(), '');
    const html = pagesMarkup();
    assertNoSaleCopy(html, 'pages after the end date');
    assert.equal(html.includes('id="tracking-offer-banner"'), false);
    assert.equal(html.includes('$24/month'), true);
    assert.equal(html.includes('$19'), true);
    assert.equal(html.includes('>$0<'), true);
    assert.equal(html.includes('3 free checks per day'), true);
    assert.equal(html.includes('3 checks per IP per day'), true);
    assert.equal(html.includes('>Continue to checkout<'), true);
    assert.equal(html.includes('What does monthly tracking include?'), true);
    assert.equal(html.includes(trackingIncludedAnswer()), true);
    assert.equal(html.includes('One saved brand, re-checked weekly on ChatGPT'), true);
    const meta = generateMetadata();
    assert.equal(meta.description.includes('New subscribers pay'), false);
    assert.equal(meta.description.includes('$24/month'), true);
    assert.equal(meta.description.includes('$19'), true);
    assertNoSaleCopy(meta.description, 'pricing metadata after the end date');

    const hits = [];
    for (const file of sourceFiles()) {
      const text = readFileSync(file, 'utf8');
      for (const phrase of SALE_COPY) {
        if (text.includes(phrase)) hits.push(`${file} ${phrase}`);
      }
    }
    assert.deepEqual(hits, []);
  } finally {
    restoreEnv(prev);
  }
});
