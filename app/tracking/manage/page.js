import ManageForm from './ManageForm.js';
import SearchConsolePanel from '../../SearchConsolePanel.js';
import { subscriberByToken } from '../../../lib/subscribers.js';
import { GSC_COPY, searchConsoleEnabled } from '../../../lib/searchConsole.js';
import { classifyPresence, presenceClass, presenceLine, PRESENCE_LEGEND } from '../../../lib/presence.js';

export const metadata = { title: 'Manage monthly tracking', robots: { index: false, follow: false } };

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function latestRows(record) {
  const rows = record?.snapshot?.rows ?? [];
  const answers = Array.isArray(record?.answers) ? record.answers : [];
  const brand = record?.snapshot?.brand || record?.trackingBrand || '';
  return rows.map((row, index) => {
    const text = String(answers[index]?.text ?? '');
    const classified = classifyPresence({
      brand,
      text,
      prompt: row?.prompt,
      brands: row?.brands,
      sentiment: row?.sentiment,
      citations: row?.citations,
    });
    return {
      prompt: row?.prompt || '',
      presence: classified.presence || row?.presence || '',
      engine: row?.engine || (text ? 'chatgpt' : ''),
      mentioned: Boolean(row?.mentioned),
      rank: row?.rank,
      text,
    };
  });
}

export default async function Page({ searchParams }) {
  const params = await searchParams;
  const token = String(params.token ?? '');
  const gsc = String(params.gsc ?? '');
  let record = null;
  if (TOKEN.test(token)) {
    try { record = await subscriberByToken('manage', token); } catch { record = null; }
  }
  const rows = record ? latestRows(record) : [];
  return (<header className="hero"><div className="wrap">
    <h1>Manage monthly tracking</h1>
    {record
      ? <>
        <ManageForm
          token={token}
          brand={record.trackingBrand || record.snapshot?.brand || ''}
          active={Boolean(record.trackingActive)}
          canPortal={Boolean(record.stripeCustomerId)}
          unsubToken={record.unsubToken || ''}
        />
        {rows.length ? <>
          <h2>Latest weekly ChatGPT check</h2>
          <p className="muted">{PRESENCE_LEGEND}</p>
          {rows.map((row) => <div className="q" key={row.prompt}>
            <strong>{row.prompt}</strong><br />
            <span className={`pill ${presenceClass(row.presence, row.mentioned)}`}>{presenceLine(row)}</span>
            {row.text ? <pre className="raw">{row.text}</pre> : null}
          </div>)}
        </> : record.trackingActive ? <p>The first weekly check is emailed after payment is confirmed.</p> : null}
        {gsc === 'denied' ? <p>{GSC_COPY.denied}</p> : null}
        {record.trackingActive && searchConsoleEnabled()
          ? <SearchConsolePanel token={token} kind="tracking" />
          : null}
      </>
      : <p>This link is not valid.</p>}
  </div></header>);
}
