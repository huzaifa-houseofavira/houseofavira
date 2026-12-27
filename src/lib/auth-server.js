import { NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { isAllowedAdminEmail } from '@/lib/admin-config';

/**
 * Extracts a Bearer token from an incoming Request's Authorization header.
 */
export function extractBearerToken(request) {
  const authHeader =
    request?.headers?.get?.('authorization') ||
    request?.headers?.get?.('Authorization') ||
    '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Verifies a raw Firebase ID token string.
 * Returns decoded token claims or null if invalid/expired/uninitialized.
 */
export async function verifyIdTokenString(token) {
  if (!token || typeof token !== 'string' || !adminAuth) {
    return null;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return decoded || null;
  } catch {
    return null;
  }
}

/**
 * Verifies the Bearer ID token on a Request if present.
 * Returns decoded claims or null (never throws).
 */
export async function verifyRequestUser(request) {
  const token = extractBearerToken(request);
  if (!token) return null;
  return verifyIdTokenString(token);
}

/**
 * Requires any authenticated Firebase user on an API Route.
 */
export async function requireUser(request) {
  if (!adminAuth) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Authentication service unavailable' },
        { status: 503 }
      ),
    };
  }

  const decoded = await verifyRequestUser(request);
  if (!decoded) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      ),
    };
  }

  return { ok: true, user: decoded };
}

/**
 * Checks whether a decoded Firebase token belongs to an authorized store admin.
 */
export function isAdminClaims(decoded) {
  if (!decoded) return false;
  if (decoded.admin === true) return true;
  return isAllowedAdminEmail(decoded.email);
}

/**
 * Requires an authenticated admin Firebase user on an API Route.
 */
export async function requireAdmin(request) {
  const authResult = await requireUser(request);
  if (!authResult.ok) return authResult;

  if (!isAdminClaims(authResult.user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Forbidden: Admin access required' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: authResult.user };
}

/**
 * Requires a valid Firebase ID token inside a Server Action (throws on failure).
 */
export async function requireUserToken(token) {
  if (!adminAuth) {
    throw new Error('Authentication service unavailable');
  }
  const decoded = await verifyIdTokenString(token);
  if (!decoded) {
    throw new Error('Unauthorized: Sign in required');
  }
  return decoded;
}

/**
 * Requires a valid Admin Firebase ID token inside a Server Action (throws on failure).
 */
export async function requireAdminToken(token) {
  const decoded = await requireUserToken(token);
  if (!isAdminClaims(decoded)) {
    throw new Error('Forbidden: Admin access required');
  }
  return decoded;
}
