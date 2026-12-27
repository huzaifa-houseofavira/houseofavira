'use client';

import { auth } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';

/**
 * Resolves the current signed-in user's Firebase ID token cleanly, waiting
 * briefly for initial auth hydration if needed.
 */
export async function getAuthToken({ forceRefresh = false } = {}) {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }

  let currentUser = auth.currentUser;
  if (!currentUser) {
    currentUser = await new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub?.();
          resolve(null);
        }
      }, 2500);
      const unsub = onAuthStateChanged(auth, (u) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(u || null);
        }
      });
    });
  }

  if (!currentUser) return null;
  return currentUser.getIdToken(forceRefresh);
}

/**
 * Performs a fetch call with an attached Firebase Bearer ID token, retrying once
 * with a refreshed token if the server responds 401.
 */
export async function authFetch(url, options = {}) {
  const buildInit = (token) => {
    const headers = new Headers(options.headers || {});
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return {
      ...options,
      headers,
    };
  };

  let token = await getAuthToken();
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  let response = await fetch(url, buildInit(token));
  if (response.status === 401 && auth.currentUser) {
    token = await getAuthToken({ forceRefresh: true });
    if (token) {
      response = await fetch(url, buildInit(token));
    }
  }

  return response;
}

export const adminFetch = authFetch;
