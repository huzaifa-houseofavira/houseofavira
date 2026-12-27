import crypto from 'node:crypto';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = null;
let certsExpireAt = 0;
let lastCertFetchAt = 0;
let inflightCertFetch = null;

export function getFirebaseProjectId() {
  return (
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
}

function decodeBase64UrlJson(segment) {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json);
}

async function fetchGooglePublicCerts({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < certsExpireAt) {
    return cachedCerts;
  }

  if (inflightCertFetch) {
    return inflightCertFetch;
  }

  inflightCertFetch = (async () => {
    try {
      const res = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Failed fetching Google certs (${res.status})`);
      }

      const certs = await res.json();
      if (!certs || typeof certs !== 'object') {
        throw new Error('Malformed Google certs payload');
      }

      const cc = res.headers.get('cache-control') || '';
      const maxAgeMatch = cc.match(/max-age=(\d+)/i);
      const maxAgeSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 3600;

      cachedCerts = certs;
      lastCertFetchAt = Date.now();
      certsExpireAt = lastCertFetchAt + maxAgeSec * 1000;
      return cachedCerts;
    } finally {
      inflightCertFetch = null;
    }
  })();

  return inflightCertFetch;
}

/**
 * Verifies a Firebase ID token string against Google's official public X.509 certificates
 * using Node's native `node:crypto` RS256 verifier (compatible across all Node runtimes).
 * Returns decoded token claims (with `.uid`) or null if invalid/expired.
 */
export async function verifyIdTokenString(token, { projectIdOverride, certsOverride } = {}) {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const projectId = (projectIdOverride || getFirebaseProjectId()).trim();
  if (!projectId) {
    return null;
  }

  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      return null;
    }

    const header = decodeBase64UrlJson(parts[0]);
    const payload = decodeBase64UrlJson(parts[1]);

    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload !== 'object') return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 5) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;

    let certs = certsOverride || (await fetchGooglePublicCerts());
    let pem = certs?.[header.kid];

    // If key rotated before cache TTL expired, refresh once cleanly (rate-limited to 10s)
    if (!pem && !certsOverride && Date.now() - lastCertFetchAt > 10000) {
      certs = await fetchGooglePublicCerts({ forceRefresh: true });
      pem = certs?.[header.kid];
    }

    if (!pem || typeof pem !== 'string') {
      return null;
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();

    const sigBuffer = Buffer.from(parts[2], 'base64url');
    const isValid = verifier.verify(pem, sigBuffer);
    if (!isValid) {
      return null;
    }

    return {
      ...payload,
      uid: payload.sub,
    };
  } catch {
    return null;
  }
}
