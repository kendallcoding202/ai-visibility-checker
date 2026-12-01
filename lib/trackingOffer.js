// Server-only checkout promotion gate. Client components must not import this module.
// The promotion id is read at request time and is never returned to the browser.
// Public pages do not mention this promotion. They show the $24/month price.

const PROMO_ID = /^promo_[A-Za-z0-9]+$/;

function readEnv(name) {
  return String(process.env[name] ?? '').trim();
}

export function trackingOfferActive(now = Date.now()) {
  if (!PROMO_ID.test(readEnv('STRIPE_TRACKING_PROMO_ID'))) return false;
  const endsAt = Date.parse(readEnv('TRACKING_OFFER_ENDS_AT'));
  if (!Number.isFinite(endsAt)) return false;
  return Number(now) < endsAt;
}

export function trackingPromotionCode(now = Date.now()) {
  if (!trackingOfferActive(now)) return '';
  return readEnv('STRIPE_TRACKING_PROMO_ID');
}
