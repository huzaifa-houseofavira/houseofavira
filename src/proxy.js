import { NextResponse } from 'next/server';

// Bounded in-memory rate limiting map for serverless edge/node containers.
// Note: Resets on cold starts; entries expire cleanly and map size is capped to avoid memory leaks.
const rateLimit = new Map();
const MAX_RATE_LIMIT_ENTRIES = 5000;

const LIMITS = {
  '/api/orders/user': { max: 30, windowMs: 60000 },     // 30 req/min
  '/api/orders': { max: 10, windowMs: 60000 },           // 10 req/min
  '/api/track-order': { max: 15, windowMs: 60000 },      // 15 req/min
  '/api/contact': { max: 5, windowMs: 60000 },           // 5 req/min
  '/api/chatbot': { max: 20, windowMs: 60000 },          // 20 req/min
  '/api/send-reminder': { max: 30, windowMs: 60000 },    // 30 req/min
  '/api/send-custom-mail': { max: 60, windowMs: 60000 }, // 60 req/min (bulk admin promo sends)
  '/api/verify-payment': { max: 15, windowMs: 60000 },   // 15 req/min
  '/api/upload': { max: 60, windowMs: 60000 },           // 60 req/min (product gallery uploads)
  '/api/admin': { max: 60, windowMs: 60000 },            // 60 req/min
  '/api/shipping': { max: 60, windowMs: 60000 },         // 60 req/min
  '/api/razorpay/webhook': { max: 1000, windowMs: 60000 },// High limit for webhook
  'default': { max: 40, windowMs: 60000 }                // 40 req/min for other APIs
};

function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}

function pruneExpiredEntries(now) {
  for (const [k, rec] of rateLimit.entries()) {
    if (now > rec.resetTime) {
      rateLimit.delete(k);
    }
  }
  if (rateLimit.size > MAX_RATE_LIMIT_ENTRIES) {
    // Evict oldest keys first if still above hard cap
    const excess = rateLimit.size - MAX_RATE_LIMIT_ENTRIES;
    let deleted = 0;
    for (const k of rateLimit.keys()) {
      rateLimit.delete(k);
      deleted++;
      if (deleted >= excess) break;
    }
  }
}

function getRateLimitConfig(pathname) {
  for (const route in LIMITS) {
    if (route !== 'default' && pathname.startsWith(route)) {
      return LIMITS[route];
    }
  }
  return LIMITS['default'];
}

export function proxy(request) {
  const response = NextResponse.next();
  const { pathname } = request.nextUrl;

  // Set default cookies for non-API routes (if matched by accident or if needed)
  if (!pathname.startsWith('/api/')) {
    if (!request.cookies.get('NEXT_LOCALE')?.value) {
      response.cookies.set('NEXT_LOCALE', 'en', { maxAge: 60 * 60 * 24 * 30, path: '/' });
    }
    if (!request.cookies.get('USER_CURRENCY')?.value) {
      response.cookies.set('USER_CURRENCY', 'INR', { maxAge: 60 * 60 * 24 * 30, path: '/' });
    }
    return response;
  }

  // Rate Limiting for API routes
  const ip = getClientIp(request);
  const config = getRateLimitConfig(pathname);
  
  const key = `${ip}-${pathname}`;
  const now = Date.now();

  if (rateLimit.size >= MAX_RATE_LIMIT_ENTRIES) {
    pruneExpiredEntries(now);
  }
  
  const existing = rateLimit.get(key);
  const record = existing && now <= existing.resetTime
    ? { count: existing.count + 1, resetTime: existing.resetTime }
    : { count: 1, resetTime: now + config.windowMs };
  
  rateLimit.set(key, record);
  
  if (record.count > config.max) {
    return new NextResponse(
      JSON.stringify({ error: 'Too many requests, please try again later.' }),
      { 
        status: 429, 
        headers: { 
          'Content-Type': 'application/json',
          'Retry-After': Math.ceil((record.resetTime - now) / 1000).toString()
        } 
      }
    );
  }

  // Ensure private, user-specific, payment, and admin APIs are NEVER edge-cached
  const isPrivateApi =
    pathname.startsWith('/api/orders') ||
    pathname.startsWith('/api/shipping') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/verify-payment') ||
    pathname.startsWith('/api/razorpay') ||
    pathname.startsWith('/api/track-order') ||
    pathname.startsWith('/api/chatbot') ||
    pathname.startsWith('/api/contact') ||
    pathname.startsWith('/api/send-') ||
    pathname.startsWith('/api/revalidate') ||
    pathname.startsWith('/api/upload');

  if (isPrivateApi) {
    response.headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  }

  return response;
}

// Apply middleware ONLY to API routes to prevent Vercel Invocation spikes
export const config = {
  matcher: [
    '/api/:path*',
  ],
};
