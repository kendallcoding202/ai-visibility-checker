'use client';

import { useEffect, useState } from 'react';
import { GSC_COPY } from '../lib/searchConsole.js';

function googleUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com') return '';
    if (url.pathname !== '/o/oauth2/v2/auth') return '';
    return url.toString();
  } catch {
    return '';
  }
}

export default function SearchConsolePanel({ token, kind }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);

  async function post(action, extra = {}) {
    const response = await fetch(`/api/search-console/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token, kind, ...extra }),
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  }

  async function load() {
    try {
      const { response, data } = await post('status');
      if (!response.ok) {
        setError(data.error || GSC_COPY.error);
        setView(null);
        return;
      }
      setError('');
      setView(data);
      setChoice((current) => current || data.properties?.[0]?.siteUrl || '');
    } catch {
      setError('Network error. Please try again.');
    }
  }

  useEffect(() => {
    load();
    // The token and kind identify this customer. Reload only when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, kind]);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const { response, data } = await post('start');
      const url = googleUrl(data.url);
      if (!response.ok || !url) {
        setError(data.error || GSC_COPY.error);
        setBusy(false);
        return;
      }
      window.location.assign(url);
    } catch {
      setError('Network error. Please try again.');
      setBusy(false);
    }
  }

  async function useProperty() {
    setBusy(true);
    setError('');
    try {
      const { response, data } = await post('property', { siteUrl: choice });
      if (!response.ok) {
        setError(data.error || data.message || GSC_COPY.error);
        setBusy(false);
        return;
      }
      setView(data);
      setBusy(false);
    } catch {
      setError('Network error. Please try again.');
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError('');
    try {
      const { response, data } = await post('disconnect');
      if (!response.ok) {
        setError(data.error || GSC_COPY.error);
        setBusy(false);
        return;
      }
      setView(data);
      setChoice('');
      setBusy(false);
    } catch {
      setError('Network error. Please try again.');
      setBusy(false);
    }
  }

  const gapNote = view?.gap?.note || GSC_COPY.gapBody;
  return (
    <section className="gsc">
      <h2>{GSC_COPY.title}</h2>
      <p>{GSC_COPY.intro}</p>
      {error ? <p className="err" role="alert">{error}</p> : null}
      {!view ? <p className="muted">Loading Search Console.</p> : null}
      {view?.state === 'not_connected' ? <p>{view.message}</p> : null}
      {view && view.state !== 'not_connected' ? <p>{view.message}</p> : null}
      {view?.property ? <p><strong>Connected property:</strong> {view.property}</p> : null}
      <div>
        <p><strong>{GSC_COPY.gapTitle}</strong></p>
        <ul>
          <li>{GSC_COPY.queryGroups}</li>
          <li>{GSC_COPY.impressionShare}</li>
          <li>{GSC_COPY.clicks}</li>
        </ul>
        <p className="muted">{gapNote}</p>
      </div>
      {view?.state === 'choose_property' || view?.state === 'no_data' && view.properties?.length ? (
        <label>Property
          <select value={choice} onChange={(event) => setChoice(event.target.value)}>
            {(view.properties ?? []).map((item) => (
              <option key={item.siteUrl} value={item.siteUrl}>{item.siteUrl}</option>
            ))}
          </select>
        </label>
      ) : null}
      {view?.properties?.length && !view.property ? (
        <p><button type="button" onClick={useProperty} disabled={busy || !choice}>{GSC_COPY.useProperty}</button></p>
      ) : null}
      {view?.connected ? (
        <p>
          <button type="button" onClick={disconnect} disabled={busy}>{GSC_COPY.disconnect}</button>
          <span className="muted"> {GSC_COPY.disconnectNote}</span>
        </p>
      ) : (
        <p><button type="button" onClick={connect} disabled={busy || !view}>{busy ? 'Opening…' : GSC_COPY.connect}</button></p>
      )}
    </section>
  );
}
