import { NextResponse } from 'next/server';
import { contentSecurityPolicy, PAID_REPORT_REFERRER_POLICY } from './lib/securityHeaders.js';

export function proxy(request) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy({
    nonce,
    dev: process.env.NODE_ENV === 'development',
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set('Content-Security-Policy', csp);
  const path = request.nextUrl?.pathname ?? '';
  if (path === '/paid-report' || path.startsWith('/paid-report/')) {
    response.headers.set('Referrer-Policy', PAID_REPORT_REFERRER_POLICY);
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
