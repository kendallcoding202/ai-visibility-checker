'use client';
import { SITE } from './site.js';
import { useEffect, useRef, useState } from 'react';
import { track } from '@vercel/analytics';
import { CITATION } from './links.js';
import { trackerInput, citationInput, runCost, trackerCtaUrl, VIS_PRICE, CIT_PRICE } from '../lib/apifyInput.js';
import { EVENTS, trackEvent } from '../lib/analyticsEvents.js';
import { browserChannel, channelProps } from '../lib/attribution.js';
import { PAID_REPORT_BODY, PAID_REPORT_PRICE } from '../lib/paidReport.js';
import { presenceClass, presenceLine, PRESENCE_LEGEND } from '../lib/presence.js';
import { TRACKING_OFFER_PRICE, TRACKING_TIER_PRICE } from '../lib/trackingTier.js';

export function ResultViewTracker({ d, shared = false }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    trackEvent(track, EVENTS.RESULT_VIEWED, {
      named: (d.mentionedIn ?? 0) > 0,
      source: shared ? 'share' : 'home',
      engine: 'chatgpt',
      cached: Boolean(d.cached),
      ...channelProps(browserChannel()),
    });
  }, [d, shared]);
  return null;
}

function useCopy() {
  const [done, setDone] = useState(false);
  return [done, async (text) => { try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copy this:', text); } setDone(true); setTimeout(() => setDone(false), 2500); }];
}

export function ShareLink({ id, brand, score, source = 'home' }) {
  const [done, copy] = useCopy();
  const url = `${SITE}/r/${id}`;
  const text = `ChatGPT gave ${brand} an AI visibility score of ${score}/100. Check yours free:`;
  return (<div className="share">
    <button type="button" className="ghost" onClick={() => { trackEvent(track, EVENTS.SHARE_CLICK, { channel: 'copy', source }); copy(url); }}>{done ? 'Link copied ✓' : '🔗 Copy share link'}</button>
    <a className="ghost" target="_blank" rel="noopener" onClick={() => trackEvent(track, EVENTS.SHARE_CLICK, { channel: 'x', source })} href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`}>Post on X</a>
    <a className="ghost" target="_blank" rel="noopener" onClick={() => trackEvent(track, EVENTS.SHARE_CLICK, { channel: 'linkedin', source })} href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}>Share on LinkedIn</a>
    <span className="muted">No account. The link shows this snapshot only. It does not include the raw answers or an email address.</span>
  </div>);
}

// Copy during the click, before the new tab takes focus. The async clipboard API can hang or
// reject once focus moves; the textarea path finishes in the same turn, and a blocked clipboard
// falls back to a prompt that shows the JSON.
function copyNow(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) return true;
  } catch { /* prompt below */ }
  window.prompt('Copy this:', text);
  return false;
}

// Apify Store has no URL parameter for per-visitor Actor input, so one click copies the ready JSON
// and opens the Actor in a new tab. The href is a fixed apify.com URL; user input never enters it.
function CopyAndOpen({ json, href, event, location, children }) {
  const [done, setDone] = useState(false);
  return (<a className="cta" target="_blank" rel="noopener" href={href}
    onClick={() => { trackEvent(track, event, { location, ...channelProps(browserChannel()) }); copyNow(json); setDone(true); setTimeout(() => setDone(false), 2500); }}>{done ? 'Input copied ✓ Apify opened in a new tab' : children}</a>);
}

export function TrackerCTA({ d }) {
  const [done, copy] = useCopy();
  const input = trackerInput(d);
  const json = JSON.stringify(input, null, 2);
  const answers = input.prompts.length * input.engines.length;
  return (<div className="ctabox" id="track">
    <h3 style={{ marginTop: 0 }}>Track this weekly on Apify</h3>
    <p>Run these same {input.prompts.length} questions for {d.brand} vs {input.competitors.slice(0, 3).join(', ') || 'your competitors'} on ChatGPT, Gemini &amp; Perplexity every week, with share of voice, sentiment, gap prompts and a shareable report. {answers} answers = about ${runCost(input, VIS_PRICE).toFixed(2)} per run, no API keys, no subscription. Apify&apos;s free plan includes $5 of usage a month.</p>
    <div className="share">
      <CopyAndOpen json={json} href={trackerCtaUrl(d)} event={EVENTS.TRACKER_CTA_CLICK} location="result-cta">Copy my input &amp; open the tracker →</CopyAndOpen>
      <button type="button" className="ghost" onClick={() => copy(json)}>{done ? 'Input copied ✓' : 'Copy input only'}</button>
    </div>
    <ol className="steps"><li>Click <b>Copy my input &amp; open the tracker</b>. Your input is now on the clipboard.</li><li>On Apify, click <b>Try for free</b>, switch the input from <b>Manual</b> to <b>JSON</b> and paste.</li><li>Click <b>Start</b>. Add a weekly schedule to keep tracking.</li></ol>
  </div>);
}

export function CitationCTA({ d }) {
  const input = citationInput(d);
  if (!input.prompts.length) return null;
  const answers = input.prompts.length * input.engines.length;
  return (<p className="muted">See every URL ChatGPT and Perplexity cite for these {input.prompts.length} questions, and whether your domain is one of them:{' '}
    <CopyAndOpen json={JSON.stringify(input, null, 2)} href={CITATION('result-sources')} event={EVENTS.CITATION_CTA_CLICK} location="result-sources">Copy input &amp; open the AI Citation Tracker →</CopyAndOpen>{' '}
    {answers} answers = ${runCost(input, CIT_PRICE).toFixed(2)}. Add your domain to <code>yourDomains</code> after pasting.</p>);
}

export function PaidReportCheckout({ brand, resultId }) {
  const [state, setState] = useState({ loading: false, error: '' });
  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('company')) return;
    trackEvent(track, EVENTS.CHECKOUT_STARTED, {
      checkout_type: 'paid_report',
      ...channelProps(browserChannel()),
    });
    setState({ loading: true, error: '' });
    try {
      const r = await fetch('/api/checkout-report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: f.get('email'),
          brand,
          resultId,
          company: f.get('company') || '',
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setState({ loading: false, error: data.error || 'Checkout could not be started.' });
        return;
      }
      if (data.url) window.location.href = data.url;
    } catch {
      setState({ loading: false, error: 'Network error. Please try again.' });
    }
  }
  return (<form className="emailbox" onSubmit={submit}>
    <h3>Get the full report, {PAID_REPORT_PRICE}</h3>
    <p>{PAID_REPORT_BODY} Delivered to your email after payment.</p>
    <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} placeholder="you@company.com" /></label>
    <input className="hp" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" />
    <button disabled={state.loading}>{state.loading ? 'Opening checkout…' : `Get the full report, ${PAID_REPORT_PRICE}`}</button>
    {state.error && <p className="err" role="alert">{state.error}</p>}
  </form>);
}

export function ReportEmail({ id, showTracking = false, trackingOffer = false }) {
  const start = useRef(Date.now());
  const [state, setState] = useState({ loading: false, error: '', done: '' });
  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('company')) return;
    setState({ loading: true, error: '', done: '' });
    try {
      const r = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: f.get('email'),
          consent: f.get('consent') === 'on',
          id,
          company: f.get('company') || '',
          elapsed: Date.now() - start.current,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setState({ loading: false, error: data.error || 'The email could not be sent.', done: '' });
        return;
      }
      setState({ loading: false, error: '', done: data.message || 'Check your inbox for a confirmation email.' });
    } catch {
      setState({ loading: false, error: 'Network error. Please try again.', done: '' });
    }
  }
  return (<form className="emailbox" onSubmit={submit}>
    <h3>Get your full report by email</h3>
    <p>We'll email the score, the questions, who was named, and the sources. If this browser ran the check, the raw answers are included. Open the confirmation email to finish. Every email has an unsubscribe link.</p>
    <p className="muted">{showTracking
      ? `Weekly re-checks of this saved brand on ChatGPT with web search are ${trackingOffer === true ? TRACKING_OFFER_PRICE : TRACKING_TIER_PRICE} after you confirm this email. Cancel anytime.`
      : 'This email is the report for this check.'}</p>
    <label>Email<input name="email" type="email" required autoComplete="email" maxLength={254} placeholder="you@company.com" /></label>
    <label className="consent"><input name="consent" type="checkbox" required /> <span>I agree to receive this report by email. I can unsubscribe in any email. <a href="/privacy">Privacy policy</a>.</span></label>
    <input className="hp" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" />
    <button disabled={state.loading}>{state.loading ? 'Sending…' : 'Email me the report'}</button>
    {state.error && <p className="err" role="alert">{state.error}</p>}
    {state.done && <p role="status">{state.done}</p>}
  </form>);
}

export function RawAnswers({ id, rows, shared }) {
  const [answers, setAnswers] = useState(null);
  const [hidden, setHidden] = useState(Boolean(shared) || !id);
  useEffect(() => {
    if (shared || !id) return;
    let cancel = false;
    (async () => {
      try {
        const r = await fetch(`/api/answers?id=${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store' });
        if (!r.ok) { if (!cancel) setHidden(true); return; }
        const data = await r.json();
        if (!cancel) setAnswers(Array.isArray(data.answers) ? data.answers : []);
      } catch {
        if (!cancel) setHidden(true);
      }
    })();
    return () => { cancel = true; };
  }, [id, shared]);
  return (<>
    <p className="muted">{PRESENCE_LEGEND}</p>
    {hidden && <p className="muted">{shared
      ? 'Raw answers are not included in a shared link. They stay with the browser that ran the check.'
      : 'The raw answer is only available in the browser that ran this check.'}</p>}
    {(rows ?? []).map((r, i) => <div className="q" key={r.prompt}><strong>{r.prompt}</strong><br />
      <span className={`pill ${presenceClass(r.presence, r.mentioned)}`}>{presenceLine(r)}</span>
      {r.mentioned && <span className="pill n">sentiment: {r.sentiment}</span>}
      <p>Top picks: {(r.brands ?? []).slice(0, 6).join(', ') || '–'}</p>
      {answers?.[i]?.text && <details>
        <summary>View the raw answer</summary>
        <pre className="raw">{answers[i].text}</pre>
      </details>}
    </div>)}
  </>);
}
