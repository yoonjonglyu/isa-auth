import { loadCDN } from 'isa-util';
import type { AuthProvider } from '../authProvider';
import { decodeToken } from '../../auths/jwt/jwtUtils';
import {
  buildAuthorizeUrl,
  generateRandomState,
  openOAuthPopup,
  waitForOAuthPopupMessage,
} from '../pkce';

declare global {
  interface Window {
    google?: any;
  }
}

export interface GoogleAuthOptions {
  clientId: string;
  callback?: (token: string) => string | Promise<string>;
  scope?: string;
  autoPrompt?: boolean;
  redirectUri?: string;
  isPopup?: boolean;
  onSuccess?: (userOrToken: any) => void;
  onFail?: (error: any) => void;
}

export class GoogleAuthProvider implements AuthProvider {
  private clientId: string;
  private callback?: (token: string) => string | Promise<string>;
  private scope: string;
  private autoPrompt: boolean;
  private redirectUri?: string;
  private isPopup: boolean;
  private onSuccess?: (userOrToken: any) => void;
  private onFail?: (error: any) => void;
  private idToken: string | null = null;
  private accessToken: string | null = null;
  private userInfo: any = null;
  private tokenClient: any = null;
  private pendingSignIn: { resolve: () => void; reject: (err: any) => void } | null = null;

  constructor(
    options:
      | GoogleAuthOptions
      | { clientId: string; callback?: (token: string) => string | Promise<string> }
  ) {
    this.clientId = options.clientId;
    this.callback = options.callback;
    const opts = options as GoogleAuthOptions;
    this.scope = opts.scope || 'openid email profile';
    this.autoPrompt = opts.autoPrompt ?? false;
    this.redirectUri = opts.redirectUri;
    this.isPopup = opts.isPopup ?? true;
    this.onSuccess = opts.onSuccess;
    this.onFail = opts.onFail;
  }

  async loadGoogleSdk(): Promise<void> {
    if (typeof window !== 'undefined' && window.google && window.google.accounts) {
      return;
    }
    await loadCDN('google-gsi', 'https://accounts.google.com/gsi/client', {
      async: true,
      defer: true,
    });
  }

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await this.loadGoogleSdk();
    } catch {
      // Allow fallback to direct OAuth URL without SDK
      return;
    }

    if (window.google?.accounts?.id) {
      window.google.accounts.id.initialize({
        client_id: this.clientId,
        callback: (response: any) => {
          if (response?.credential) {
            this.handleCredentialResponse(response.credential);
          }
        },
      });

      if (this.autoPrompt) {
        window.google.accounts.id.prompt();
      }
    }

    if (window.google?.accounts?.oauth2) {
      try {
        this.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: this.clientId,
          scope: this.scope,
          callback: async (tokenResponse: any) => {
            const pending = this.pendingSignIn;
            this.pendingSignIn = null;

            if (tokenResponse?.error) {
              if (this.onFail) this.onFail(tokenResponse);
              if (pending) pending.reject(tokenResponse);
              return;
            }
            this.accessToken = tokenResponse.access_token;
            try {
              const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
              });
              if (res.ok) {
                this.userInfo = await res.json();
              }
            } catch (e) {
              // ignore
            }
            if (this.callback) await this.callback(tokenResponse.access_token);
            if (this.onSuccess) this.onSuccess(this.userInfo || tokenResponse);
            if (pending) pending.resolve();
          },
          error_callback: (err: any) => {
            const pending = this.pendingSignIn;
            this.pendingSignIn = null;
            if (this.onFail) this.onFail(err);
            if (pending) pending.reject(err);
          },
        });
      } catch (err) {
        // ignore
      }
    }
  }

  handleCredentialResponse(credential: string) {
    this.idToken = credential;
    const decoded = decodeToken(credential);
    if (decoded?.payload) {
      this.userInfo = decoded.payload;
    }
    if (this.callback) {
      this.callback(credential);
    }
    if (this.onSuccess) {
      this.onSuccess(this.userInfo || { id_token: credential });
    }
  }

  promptOneTap(): void {
    if (typeof window !== 'undefined' && window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
    }
  }

  renderGoogleButton(parent: HTMLElement, options?: any): void {
    if (typeof window !== 'undefined' && window.google?.accounts?.id) {
      window.google.accounts.id.renderButton(
        parent,
        options || { theme: 'outline', size: 'large' }
      );
    }
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    // 1. If Google OAuth2 tokenClient is available, use it for user-initiated popup
    if (this.tokenClient && typeof this.tokenClient.requestAccessToken === 'function') {
      return new Promise<void>((resolve, reject) => {
        this.pendingSignIn = { resolve, reject };
        this.tokenClient.requestAccessToken({ prompt: 'consent' });
      });
    }

    // 2. Try ID prompt if token client not available
    if (window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
      return;
    }

    // 3. Fallback to standard Google OAuth 2.0 URL
    const state = generateRandomState();
    const authUrl = buildAuthorizeUrl({
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      clientId: this.clientId,
      redirectUri: this.redirectUri || window.location.origin,
      responseType: 'token id_token',
      scope: this.scope,
      state,
      extraParams: {
        nonce: generateRandomState(),
      },
    });

    if (this.isPopup) {
      const popup = openOAuthPopup(authUrl, 'google_login');
      if (!popup) {
        window.location.href = authUrl;
        return;
      }
      try {
        const callbackResult = await waitForOAuthPopupMessage(popup, { expectedState: state });
        if (callbackResult.access_token) {
          this.accessToken = callbackResult.access_token;
        }
        if (callbackResult.id_token) {
          this.handleCredentialResponse(callbackResult.id_token);
        }
      } catch (err) {
        if (this.onFail) this.onFail(err);
      }
    } else {
      window.location.href = authUrl;
    }
  }

  signOut(): void {
    const tokenToRevoke = this.accessToken;
    this.accessToken = null;
    this.idToken = null;
    this.userInfo = null;
    this.pendingSignIn = null;
    if (typeof window !== 'undefined' && window.google?.accounts) {
      try {
        if (typeof window.google.accounts.id?.disableAutoSelect === 'function') {
          window.google.accounts.id.disableAutoSelect();
        }
      } catch (e) {
        // ignore
      }
      try {
        if (typeof window.google.accounts.oauth2?.revoke === 'function' && tokenToRevoke) {
          window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
        }
      } catch (e) {
        // ignore
      }
    }
  }

  async getAccessToken(): Promise<string | null> {
    return this.accessToken || this.idToken || null;
  }

  async getUserInfo(): Promise<any> {
    return this.userInfo || null;
  }
}

export default GoogleAuthProvider;
