/**
 * OAuth 2.0 PKCE (Proof Key for Code Exchange) utilities
 * Compatible with modern browser Web Crypto API.
 */

import { base64UrlEncode } from '../auths/jwt/jwtUtils';

/**
 * Generates a cryptographically random state/nonce string.
 */
export function generateRandomState(length = 32): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(array);
  } else {
    for (let i = 0; i < length; i++) {
      array[i] = Math.floor(Math.random() * 256);
    }
  }

  let result = '';
  for (let i = 0; i < length; i++) {
    result += charset[array[i] % charset.length];
  }
  return result;
}

/**
 * Generates a cryptographically random code verifier string (43~128 chars).
 */
export function generateCodeVerifier(length = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto) {
    window.crypto.getRandomValues(array);
  } else {
    // Fallback for non-browser environments
    for (let i = 0; i < length; i++) {
      array[i] = Math.floor(Math.random() * 256);
    }
  }

  let result = '';
  for (let i = 0; i < length; i++) {
    result += charset[array[i] % charset.length];
  }
  return result;
}

/**
 * Calculates SHA-256 hash of verifier and encodes it as base64url.
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(verifier);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Fallback for simple testing or environments without subtle crypto
  return base64UrlEncode(verifier);
}

export interface BuildAuthorizeUrlOptions {
  authorizeUrl: string;
  clientId: string;
  redirectUri: string;
  responseType?: string;
  scope?: string;
  state?: string;
  codeChallenge?: string;
  codeChallengeMethod?: 'S256' | 'plain';
  extraParams?: Record<string, string>;
}

/**
 * Builds an OAuth 2.0 authorization URL
 */
export function buildAuthorizeUrl(options: BuildAuthorizeUrlOptions): string {
  const {
    authorizeUrl,
    clientId,
    redirectUri,
    responseType = 'code',
    scope,
    state,
    codeChallenge,
    codeChallengeMethod = 'S256',
    extraParams = {},
  } = options;

  const url = new URL(authorizeUrl);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', responseType);

  if (scope) url.searchParams.set('scope', scope);
  if (state) url.searchParams.set('state', state);
  if (codeChallenge) {
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', codeChallengeMethod);
  }

  for (const [key, value] of Object.entries(extraParams)) {
    url.searchParams.set(key, value);
  }

  return url.toString();
}

export interface OAuthCallbackResult {
  code?: string;
  state?: string;
  error?: string;
  error_description?: string;
  token?: string;
  access_token?: string;
  id_token?: string;
  token_type?: string;
  expires_in?: string;
  [key: string]: string | undefined;
}

/**
 * Parses query and hash params from OAuth redirect callback URL or browser location
 */
export function parseOAuthCallback(urlOrSearch?: string): OAuthCallbackResult {
  const result: OAuthCallbackResult = {};

  const parseString = (str: string) => {
    if (!str) return;
    const cleaned = str.replace(/^[?#&]+/, '');
    if (!cleaned) return;
    const params = new URLSearchParams(cleaned);
    params.forEach((val, key) => {
      result[key] = val;
    });
  };

  if (urlOrSearch) {
    if (/^https?:\/\//i.test(urlOrSearch)) {
      try {
        const parsedUrl = new URL(urlOrSearch);
        if (parsedUrl.search) {
          parseString(parsedUrl.search);
        }
        if (parsedUrl.hash) {
          parseString(parsedUrl.hash);
        }
      } catch {
        // Fallback if malformed URL
      }
    } else if (urlOrSearch.includes('?')) {
      const parts = urlOrSearch.split('?');
      const queryAndHash = parts[1] || '';
      if (queryAndHash.includes('#')) {
        const [query, hash] = queryAndHash.split('#');
        parseString(query);
        parseString(hash);
      } else {
        parseString(queryAndHash);
      }
    } else if (urlOrSearch.includes('#')) {
      parseString(urlOrSearch.split('#')[1]);
    } else {
      parseString(urlOrSearch);
    }
  } else if (typeof window !== 'undefined') {
    if (window.location.search) {
      parseString(window.location.search);
    }
    if (window.location.hash) {
      parseString(window.location.hash);
    }
  }

  if (result.access_token && !result.token) {
    result.token = result.access_token;
  }

  return result;
}

export interface HandleOAuthCallbackOptions {
  targetOrigin?: string;
  closePopup?: boolean;
  storageKey?: string;
  urlOrSearch?: string;
}

/**
 * Handles the OAuth redirect or popup callback.
 * If running inside a popup (window.opener exists), communicates the payload back to the opener via postMessage.
 * Automatically parses both query string and hash fragment.
 */
export function handleOAuthCallback(options?: HandleOAuthCallbackOptions): OAuthCallbackResult {
  const result = parseOAuthCallback(options?.urlOrSearch);

  if (typeof window !== 'undefined') {
    if (options?.storageKey && window.sessionStorage) {
      try {
        window.sessionStorage.setItem(options.storageKey, JSON.stringify(result));
      } catch (e) {
        // ignore
      }
    }

    if (window.opener && typeof window.opener.postMessage === 'function') {
      const targetOrigin = options?.targetOrigin || window.location.origin;
      window.opener.postMessage(
        {
          type: 'ISA_AUTH_OAUTH_CALLBACK',
          payload: result,
        },
        targetOrigin
      );

      if (options?.closePopup !== false) {
        window.close();
      }
    }
  }

  return result;
}

/**
 * Opens a centered popup window for OAuth authorization.
 */
export function openOAuthPopup(
  url: string,
  title = 'isa_auth_oauth_login',
  width = 500,
  height = 650
): Window | null {
  if (typeof window === 'undefined') return null;

  const left = window.screenX + Math.max(0, (window.outerWidth - width) / 2);
  const top = window.screenY + Math.max(0, (window.outerHeight - height) / 2);

  const popup = window.open(
    url,
    title,
    `width=${width},height=${height},left=${left},top=${top},status=no,resizable=yes,scrollbars=yes`
  );

  return popup;
}

export interface WaitForPopupOptions {
  timeoutMs?: number;
  expectedOrigin?: string;
  expectedState?: string;
}

/**
 * Waits for a message from an OAuth popup window or detects if it was closed.
 */
export function waitForOAuthPopupMessage(
  popup: Window | null,
  timeoutMsOrOptions: number | WaitForPopupOptions = 120000
): Promise<OAuthCallbackResult> {
  const opts: WaitForPopupOptions =
    typeof timeoutMsOrOptions === 'number'
      ? { timeoutMs: timeoutMsOrOptions }
      : timeoutMsOrOptions || {};

  const timeoutMs = opts.timeoutMs ?? 120000;
  const expectedOrigin =
    opts.expectedOrigin ??
    (typeof window !== 'undefined' && window.location ? window.location.origin : '*');
  const expectedState = opts.expectedState;

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      return reject(new Error('Window is undefined'));
    }

    if (!popup) {
      return reject(new Error('Popup blocked or failed to open'));
    }

    let timer: any = null;
    let checkClosedInterval: any = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (checkClosedInterval) clearInterval(checkClosedInterval);
      window.removeEventListener('message', handleMessage);
    };

    const handleMessage = (event: MessageEvent) => {
      if (expectedOrigin !== '*' && event.origin !== expectedOrigin) {
        return;
      }
      if (event.source && event.source !== popup) {
        return;
      }
      if (event.data && event.data.type === 'ISA_AUTH_OAUTH_CALLBACK') {
        cleanup();
        const payload: OAuthCallbackResult = event.data.payload || {};
        if (expectedState && payload.state !== expectedState) {
          reject(new Error('OAuth state mismatch (possible CSRF attack)'));
        } else if (payload.error) {
          reject(new Error(payload.error_description || payload.error));
        } else {
          resolve(payload);
        }
      }
    };

    window.addEventListener('message', handleMessage);

    checkClosedInterval = setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new Error('Popup was closed by user before completing authentication'));
      }
    }, 500);

    timer = setTimeout(() => {
      cleanup();
      reject(new Error(`OAuth authentication timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
}
