import { paidReportUnavailableCopy } from '../../lib/paidReportAccess.js';

const copy = paidReportUnavailableCopy();

export const metadata = {
  title: copy.title,
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Same page for an unknown token and an expired one. The wording does not say which.
export default function PaidReportUnavailable() {
  return (
    <main className="wrap">
      <article className="result report">
        <h1>{copy.title}</h1>
        <p>{copy.body}</p>
        <p><a href="/">Back to the checker</a></p>
      </article>
    </main>
  );
}
