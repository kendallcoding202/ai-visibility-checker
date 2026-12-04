import { HashSaltError } from '../../../../lib/hash.js';
import { sameOrigin } from '../../../../lib/sameOrigin.js';
import { GSC_COPY, searchConsoleEnabled } from '../../../../lib/searchConsole.js';
import {
  disconnectSearchConsole,
  finishSearchConsole,
  searchConsoleHeaders,
  selectSearchConsoleProperty,
  startSearchConsole,
  statusSearchConsole,
} from '../../../../lib/searchConsoleFlow.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = searchConsoleHeaders();

function json(body, status) {
  return Response.json(body, { status, headers });
}

function plain(message, status) {
  return new Response(message, {
    status,
    headers: searchConsoleHeaders({ 'content-type': 'text/plain; charset=utf-8' }),
  });
}

function redirect(location) {
  return new Response(null, {
    status: 303,
    headers: searchConsoleHeaders({ location }),
  });
}

function failClosed(error) {
  if (error instanceof HashSaltError || error?.code === 'token_key') {
    return json({ error: GSC_COPY.unconfigured }, 503);
  }
  console.error(`search console failed name=${String(error?.name || 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40)}`);
  return json({ error: GSC_COPY.error }, 500);
}

export async function POST(req, { params }) {
  if (!searchConsoleEnabled()) return json({ error: 'Not found' }, 404);
  if (!sameOrigin(req)) return json({ error: 'Forbidden' }, 403);
  try {
    const action = String((await params).action ?? '');
    let body;
    try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
    const kind = body?.kind === 'report' || body?.kind === 'tracking' ? body.kind : '';
    const token = String(body?.token ?? '');
    if (action === 'start') {
      const result = await startSearchConsole({ kind, token });
      return json(result.body, result.status);
    }
    if (action === 'status') {
      const result = await statusSearchConsole({ kind, token });
      return json(result.body, result.status);
    }
    if (action === 'property') {
      const result = await selectSearchConsoleProperty({ kind, token, siteUrl: body?.siteUrl });
      return json(result.body, result.status);
    }
    if (action === 'disconnect') {
      const result = await disconnectSearchConsole({ kind, token });
      return json(result.body, result.status);
    }
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return failClosed(error);
  }
}

export async function GET(req, { params }) {
  if (!searchConsoleEnabled()) return json({ error: 'Not found' }, 404);
  try {
    const action = String((await params).action ?? '');
    if (action !== 'callback') return json({ error: 'Not found' }, 404);
    const url = new URL(req.url);
    const result = await finishSearchConsole({
      state: url.searchParams.get('state') ?? '',
      code: url.searchParams.get('code') ?? '',
      error: url.searchParams.get('error') ?? '',
    });
    if (result.location) return redirect(result.location);
    return plain(result.message, result.ok ? 200 : result.status || 400);
  } catch (error) {
    return failClosed(error);
  }
}
