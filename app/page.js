import Checker from './Checker.js';
import Lookup from './Lookup.js';
import { TRACKER, ADS, CITATIONS } from './links.js';
import { Ld, orgLd, appLd } from './site.js';
import TrackLink from './TrackLink.js';
import { EVENTS } from '../lib/analyticsEvents.js';
import { COST_AS_OF_LABEL, freeChecker, tracker, otterly, keyword } from '../lib/costCompare.js';
import { actorTrackingUrl } from '../lib/actorLink.js';
import { emailCaptureEnabled } from '../lib/emailAddress.js';
import { paidReportEnabled } from '../lib/paidReport.js';
import { trackingOfferActive, TRACKING_OFFER_HOME } from '../lib/trackingOffer.js';
import { trackingTierEnabled } from '../lib/trackingTier.js';
import { localServiceBusinessEnabled } from '../lib/localLimits.js';
import DirectoryBadges from './DirectoryBadges.js';
import ApifyActorLink from './ApifyActorLink.js';

const faq = [
  ['What is AI search visibility?', 'AI search visibility is how often AI assistants such as ChatGPT, Gemini and Perplexity mention or recommend your brand when people ask questions in your category. It is the AI-era version of ranking on Google.'],
  ['What is GEO (generative engine optimization)?', 'GEO, also called AEO (answer engine optimization) or LLM SEO, is the practice of improving how often and how favorably AI answers mention your brand, for example by earning mentions on the sources AI cites, publishing clear comparison content and keeping your product facts consistent across the web.'],
  ['How does this free checker work?', 'Enter a brand name on its own, or add a category. We ask ChatGPT (an OpenAI model with live web search) three buyer-style questions, then detect whether your brand is mentioned, where it ranks, which competitors appear and which websites are cited. The score is one run of those three questions. For a manual method, read how to see which sources ChatGPT cites.'],
  ['Is it really free?', 'Yes. You get 3 free checks per day. Results are cached for 24 hours. For ongoing tracking across ChatGPT, Gemini and Perplexity with your own prompts, use the full AI Visibility Tracker. The free AI visibility checker page explains what each check includes. For sourced prices, see AI Visibility Tracker vs Otterly, Profound, Peec AI and Semrush.'],
  ['Doesn\'t Business Hub replace this?', 'Business Hub shows a business its own mention totals over 28 days. This checker shows which competitors ChatGPT recommends instead of you, on which questions, and which sources it cited. Business Hub reports aggregate counts. This checker shows the prompts and per-question results. Read what ChatGPT\'s business dashboard won\'t tell you for the full comparison.'],
  ['Why do results change between checks?', 'AI answers are non-deterministic and depend on wording, location and fresh web results. That is why one snapshot is a starting point, and weekly tracking shows the real trend.'],
  ['Do you store my data?', 'We store the check result (brand, category, scores, questions, and cited domains) so a repeat check is instant and a share link works, plus a hashed counter for rate limiting. Raw answers stay with the browser that ran the check and are not put on the share link. If you ask for the report by email, we store that address until you unsubscribe. See the privacy policy. We also use Vercel Web Analytics for aggregate page views and actions. Event properties do not include your brand name, email, IP, or the text you type. This browser tab keeps the referring site hostname and campaign tags from the link that opened the site, not the full referring URL. Views and clicks on monthly tracking, checkout starts, and completed subscriptions are daily totals without a brand, email, or IP.'],
];

const faqLinks = [
  ['how to see which sources ChatGPT cites', '/how-to-see-which-sources-chatgpt-cites'],
  ['free AI visibility checker page', '/free-ai-visibility-checker'],
  ['AI Visibility Tracker vs Otterly, Profound, Peec AI and Semrush', '/ai-visibility-tracker-vs-otterly-profound-peec-semrush'],
  ['what ChatGPT\'s business dashboard won\'t tell you', '/what-chatgpt-business-dashboard-wont-tell-you'],
  ['privacy policy', '/privacy'],
];
function CostCompare() {
  return (<section id="cost">
    <h2>What a check costs</h2>
    <p><strong>No monthly fee. No minimum. Pay only per check.</strong> This checker is free, {freeChecker.checksPerIpPerDay} checks per IP per day. The <TrackLink href={actorTrackingUrl('home')} event={EVENTS.TRACKER_CTA_CLICK} location="explainer" target="_blank" rel="noopener">AI Visibility Tracker</TrackLink> is ${tracker.pricePerAnswer} per answer on Apify.</p>
    <ApifyActorLink campaign="home" />
    <ul className="costs">
      <li><strong>Otterly.AI from ${otterly.monthlyPrice}/mo</strong> ({otterly.plan}). As of {COST_AS_OF_LABEL}. <a href={otterly.source}>Source</a>.</li>
      <li><strong>Keyword.com from ${keyword.monthlyPrice.toFixed(2)}/mo</strong> ({keyword.plan}). As of {COST_AS_OF_LABEL}. <a href={keyword.source}>Source</a>.</li>
    </ul>
  </section>);
}

function LinkedText({ text }) {
  const out = [];
  let rest = text;
  let k = 0;
  while (rest) {
    let hit = null;
    for (const [phrase, href] of faqLinks) {
      const i = rest.indexOf(phrase);
      if (i !== -1 && (!hit || i < hit.i)) hit = { i, phrase, href };
    }
    if (!hit) { out.push(rest); break; }
    if (hit.i) out.push(rest.slice(0, hit.i));
    out.push(<a key={k++} href={hit.href}>{hit.phrase}</a>);
    rest = rest.slice(hit.i + hit.phrase.length);
  }
  return out;
}

export default function Page() {
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  return (<>
    <header className="hero"><div className="wrap">
      <h1>Free AI Visibility Checker: does ChatGPT recommend your brand?</h1>
      <p>Check whether ChatGPT names your brand, where it ranks you, which competitors it picks instead, and which sources it cites. Three buyer-style questions. Free, no sign-up.</p>
      <ul className="trust" aria-label="What the free check includes">
        <li>Uses ChatGPT with web search</li>
        <li>Shows the raw answers</li>
        <li>3 free checks per day</li>
      </ul>
      <h2 id="checker">Check your brand</h2>
      <Checker showPaidReport={paidReportEnabled()} showTrackingTier={trackingTierEnabled()} trackingOffer={trackingOfferActive()} emailCapture={emailCaptureEnabled()} />
      {paidReportEnabled() && <p className="muted" style={{ marginTop: '1rem' }}>After your free check, get a written report grouped by buying stage, with all three raw answers, cited sources, and what to fix, for $19. Download it as a PDF. One-time payment, no subscription.</p>}
      {trackingOfferActive() && <p className="muted" style={{ marginTop: '1rem' }}>{TRACKING_OFFER_HOME}</p>}
      {localServiceBusinessEnabled() && <p className="muted" style={{ marginTop: '1rem' }}><a href="/local">For local service businesses (plumbers, dentists, etc.) →</a></p>}
    </div></header>
    <main className="wrap">
      <details className="lookup-toggle">
        <summary><h2>See who ChatGPT recommends in your market</h2></summary>
        <Lookup />
      </details>
      <section>
        <h2>Why AI search visibility matters</h2>
        <p>More buyers now ask ChatGPT, Gemini and Perplexity “what's the best tool for…” instead of searching Google. If AI assistants don't mention your brand, you're invisible at the exact moment a buyer is choosing. <strong>Generative engine optimization (GEO)</strong>, also called AEO or LLM SEO, is how brands win those AI answers.</p>
        <p>This free tool gives you a quick snapshot of your <strong>ChatGPT brand mentions</strong>: mention rate, ranking position, competitor share and the cited sources that shape AI answers. Business Hub shows your own ChatGPT totals. This checker shows which questions, which competitors, and whether ChatGPT named you. To measure share of voice over time across ChatGPT, Gemini and Perplexity, use the <TrackLink href={TRACKER('explainer')} event={EVENTS.TRACKER_CTA_CLICK} location="explainer">AI Visibility Tracker</TrackLink>.</p>
      </section>
      <section>
        <h2>Doesn&apos;t Business Hub replace this?</h2>
        <p>Business Hub shows a business its own mention totals from ChatGPT usage over the past 28 days. This checker shows which competitors ChatGPT recommends instead of you, on which questions, and which sources it cited. For an online business, Business Hub counts a mention when ChatGPT references the website. This checker reports whether ChatGPT named your brand in the answer text.</p>
        <p>Read the full comparison: <a href="/what-chatgpt-business-dashboard-wont-tell-you">What ChatGPT&apos;s business dashboard won&apos;t tell you</a>.</p>
      </section>
      <section>
        <h2>Compare and learn</h2>
        <p><a href="/best-ai-visibility-tools">Best tools to check whether ChatGPT recommends your brand</a> · <a href="/free-ai-visibility-checker">Free AI visibility checker</a> · <a href="/profound-alternatives">Profound alternatives</a> · <a href="/ai-visibility-tracker-vs-otterly-profound-peec-semrush">AI Visibility Tracker vs Otterly, Profound, Peec AI and Semrush</a> · <a href="/ai-visibility-tracker-vs-keyword">AI Visibility Tracker vs Keyword.com</a> · <a href="/how-to-check-chatgpt-brand-mentions">How to check if ChatGPT recommends your brand</a> · <a href="/how-to-see-which-sources-chatgpt-cites">How to see which sources ChatGPT cites</a> · <a href="/why-chatgpt-recommends-competitors">Why ChatGPT recommends your competitors</a> · <a href="/which-sites-ai-cites-in-your-niche">Which sites AI Overviews and ChatGPT cite</a> · <a href="/what-chatgpt-business-dashboard-wont-tell-you">What ChatGPT&apos;s new business dashboard won&apos;t tell you</a> · <a href="/business-hub-vs-ai-visibility-tracker">Business Hub vs AI Visibility Tracker</a> · <a href="/business-hub-vs-free-ai-visibility-checker">Business Hub vs the free checker</a> · <a href="/how-to-check-if-chatgpt-mentions-your-brand">How to check if ChatGPT mentions your brand</a> · <a href="/otterly-alternatives">Otterly alternatives</a> · <a href="/ai-visibility-for-saas">AI visibility for SaaS</a></p>
      </section>
      <CostCompare />
      <section>
        <h2>FAQ</h2>
        {faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p><LinkedText text={a} /></p></details>)}
      </section>
    </main>
    <footer><div className="wrap">
      <p><a href="/pricing">Pricing</a> · <a href="/how-to-check-if-chatgpt-mentions-your-brand">How to check if ChatGPT mentions your brand</a> · <a href="/otterly-alternatives">Otterly alternatives</a> · <a href="/ai-visibility-for-saas">AI visibility for SaaS</a></p>
      <p>Built by Kendall Sorenson.</p>
      <ApifyActorLink campaign="footer" />
      <p>Tools: <TrackLink href={TRACKER('footer')} event={EVENTS.TRACKER_CTA_CLICK} location="footer">AI Visibility Tracker (ChatGPT, Gemini &amp; Perplexity)</TrackLink> · <TrackLink href={CITATIONS} event={EVENTS.CITATION_CTA_CLICK} location="footer">AI Citation Tracker (which sites ChatGPT, Perplexity &amp; Google AI Overviews cite)</TrackLink> · <a href={ADS}>Google Ads Transparency &amp; Ad Library Scraper</a></p>
      <p className="muted">We use Vercel Web Analytics for aggregate page views and actions. Event properties do not include your brand name, email, IP, or the text you type. <a href="/privacy">Privacy policy</a>.</p>
      <p className="muted">Not affiliated with OpenAI or Google. Results are a single AI snapshot and may vary.</p>
      <DirectoryBadges />
    </div></footer>
    <Ld data={orgLd} /><Ld data={appLd} /><Ld data={ld} />
  </>);
}
