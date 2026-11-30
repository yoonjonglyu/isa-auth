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
    AppleID?: any;
  }
}

export interface AppleAuthOptions {
  clientId: string; // Service ID (e.g. com.example.app.service)
  redirectURI?: string;
  scope?: string; // e.g. 'name email'
  state?: string;
  nonce?: string;
  usePopup?: boolean;
  responseMode?: 'form_post' | 'fragment' | 'query';
  onSuccess?: (response: any) => void;
  onFail?: (error: any) => void;
}

export class AppleAuthProvider implements AuthProvider {
  private clientId: string;
  private redirectURI: string;
  private scope: string;
  private state?: string;
  private lastState?: string;
  private nonce?: string;
  private usePopup: boolean;
  private responseMode?: 'form_post' | 'fragment' | 'query';
  private onSuccess?: (response: any) => void;
  private onFail?: (error: any) => void;
  private idToken: string | null = null;
  private userInfo: any = null;

  constructor(options: AppleAuthOptions) {
    this.clientId = options.clientId;
    this.redirectURI =
      options.redirectURI ||
      (typeof window !== 'undefined' ? window.location.origin : '');
    this.scope = options.scope !== undefined ? options.scope : 'name email';
    this.state = options.state;
    this.nonce = options.nonce;
    this.usePopup = options.usePopup ?? true;
    this.responseMode = options.responseMode;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  async loadAppleSdk(): Promise<void> {
    if (typeof window !== 'undefined' && window.AppleID && window.AppleID.auth) {
      return;
    }
    await loadCDN(
      'apple-auth-sdk',
      'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js',
      { async: true, defer: true }
    );
  }

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await this.loadAppleSdk();

      if (window.AppleID && window.AppleID.auth) {
        window.AppleID.auth.init({
          clientId: this.clientId,
          scope: this.scope,
          redirectURI: this.redirectURI,
          state: this.state || Math.random().toString(36).substring(2, 15),
          nonce: this.nonce,
          usePopup: this.usePopup,
        });
      }
    } catch (e) {
      // SDK load failure fallback
    }
  }

  buildAuthUrl(): string {
    const state = this.state || generateRandomState();
    this.lastState = state;
    const requestsUserFields = /\b(name|email)\b/.test(this.scope);
    const responseMode =
      this.responseMode || (requestsUserFields ? 'form_post' : 'fragment');

    return buildAuthorizeUrl({
      authorizeUrl: 'https://appleid.apple.com/auth/authorize',
      clientId: this.clientId,
      redirectUri: this.redirectURI,
      responseType: 'code id_token',
      scope: this.scope,
      state,
      extraParams: {
        response_mode: responseMode,
        ...(this.nonce ? { nonce: this.nonce } : {}),
      },
    });
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    if (window.AppleID && window.AppleID.auth) {
      try {
        const response = await window.AppleID.auth.signIn();
        if (response && response.authorization) {
          this.idToken = response.authorization.id_token;
          this.userInfo = response.user || null;

          // Decode JWT if Apple omitted user info on subsequent logins
          if (!this.userInfo && this.idToken) {
            const decoded = decodeToken(this.idToken);
            if (decoded?.payload) {
              this.userInfo = decoded.payload;
            }
          }

          if (this.onSuccess) {
            this.onSuccess(response);
          }
        }
        return;
      } catch (error) {
        console.error('[ISA-AUTH] Apple sign-in failed:', error);
        if (this.onFail) {
          this.onFail(error);
        }
        return;
      }
    }

    // Direct OAuth Fallback
    const authUrl = this.buildAuthUrl();
    if (this.usePopup) {
      const popup = openOAuthPopup(authUrl, 'apple_login', 500, 650);
      if (!popup) {
        window.location.href = authUrl;
        return;
      }
      try {
        const result = await waitForOAuthPopupMessage(popup, { expectedState: this.lastState });
        if (result.id_token) {
          this.idToken = result.id_token;
          const decoded = decodeToken(result.id_token);
          if (decoded?.payload) {
            this.userInfo = decoded.payload;
          }
        }
        if (result.code && !this.idToken) {
          this.idToken = result.code;
        }
        if (this.onSuccess) this.onSuccess(result);
      } catch (err) {
        if (this.onFail) this.onFail(err);
      }
    } else {
      window.location.href = authUrl;
    }
  }

  signOut(): void {
    this.idToken = null;
    this.userInfo = null;
  }

  async getAccessToken(): Promise<string | null> {
    return this.idToken;
  }

  async getUserInfo(): Promise<any> {
    return this.userInfo;
  }

  setToken(token: string) {
    this.idToken = token;
  }

  setUser(user: any) {
    this.userInfo = user;
    if (this.onSuccess) this.onSuccess(user);
  }
}

export default AppleAuthProvider;
