// Who may connect Search Console: an active tracking subscriber, or a paid report buyer.
// The owner id is derived here. A request body cannot choose it.
import { hashKey } from './hash.js';
import { loadPaidReport } from './paidReportAccess.js';
import { GSC_COPY } from './searchConsole.js';
import { subscriberByToken } from './subscribers.js';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export async function resolveSearchConsoleCustomer(kind, token) {
  if (kind === 'tracking') {
    if (!TOKEN.test(String(token ?? ''))) return { ok: false, status: 400, error: 'This link is not valid.' };
    const record = await subscriberByToken('manage', token);
    if (!record?.email || record.trackingActive !== true) {
      return { ok: false, status: 403, error: GSC_COPY.ineligible };
    }
    return {
      ok: true,
      ownerId: `tracking:${hashKey(String(record.email).toLowerCase())}`,
      ownerKind: 'tracking',
      capabilityToken: token,
      brand: String(record.trackingBrand || record.snapshot?.brand || '').slice(0, 60),
    };
  }
  if (kind === 'report') {
    const report = await loadPaidReport(token);
    if (!report) return { ok: false, status: 403, error: GSC_COPY.ineligible };
    return {
      ok: true,
      ownerId: `report:${hashKey(token)}`,
      ownerKind: 'report',
      capabilityToken: token,
      brand: String(report.result?.brand || '').slice(0, 60),
    };
  }
  return { ok: false, status: 400, error: 'Bad request' };
}
