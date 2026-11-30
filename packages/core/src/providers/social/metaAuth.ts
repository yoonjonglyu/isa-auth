import { loadCDN } from 'isa-util';
import type { AuthProvider } from '../authProvider';
import {
  buildAuthorizeUrl,
  generateRandomState,
  openOAuthPopup,
  waitForOAuthPopupMessage,
} from '../pkce';

declare global {
  interface Window {
    FB?: any;
    fbAsyncInit?: () => void;
  }
}

export interface MetaAuthOptions {
  appId: string; // Meta / Facebook App ID
  version?: string; // Graph API version (default: 'v21.0')
  redirectUri?: string;
  scope?: string; // default: 'public_profile,email'
  isPopup?: boolean;
  onSuccess?: (response: any) => void;
  onFail?: (error: any) => void;
}

export class MetaAuthProvider implements AuthProvider {
  private appId: string;
  private version: string;
  private redirectUri?: string;
  private scope: string;
  private isPopup: boolean;
  private lastState?: string;
  private onSuccess?: (response: any) => void;
  private onFail?: (error: any) => void;
  private accessToken: string | null = null;
  private userInfo: any = null;

  constructor(options: MetaAuthOptions) {
    this.appId = options.appId;
    this.version = options.version || 'v21.0';
    this.redirectUri = options.redirectUri;
    this.scope = options.scope || 'public_profile,email';
    this.isPopup = options.isPopup ?? true;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  async loadFacebookSdk(): Promise<void> {
    if (typeof window !== 'undefined' && window.FB) {
      return;
    }
    await loadCDN('facebook-jssdk', 'https://connect.facebook.net/en_US/sdk.js', {
      async: true,
      defer: true,
    });
  }

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await this.loadFacebookSdk();

      if (window.FB) {
        window.FB.init({
          appId: this.appId,
          cookie: true,
          xfbml: true,
          version: this.version,
        });
      }
    } catch (e) {
      // Direct OAuth fallback
    }
  }

  buildAuthUrl(): string {
    const state = generateRandomState();
    this.lastState = state;
    return buildAuthorizeUrl({
      authorizeUrl: `https://www.facebook.com/${this.version}/dialog/oauth`,
      clientId: this.appId,
      redirectUri: this.redirectUri || (typeof window !== 'undefined' ? window.location.origin : ''),
      responseType: 'token',
      scope: this.scope,
      state,
    });
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    if (window.FB && typeof window.FB.login === 'function' && !this.redirectUri) {
      return new Promise<void>((resolve, reject) => {
        window.FB.login(
          (response: any) => {
            if (response.authResponse) {
              this.accessToken = response.authResponse.accessToken;
              this.fetchUserInfo()
                .then((user) => {
                  if (this.onSuccess) this.onSuccess(user || response);
                  resolve();
                })
                .catch(() => {
                  if (this.onSuccess) this.onSuccess(response);
                  resolve();
                });
            } else {
              const err = new Error('Meta login cancelled or failed');
              if (this.onFail) this.onFail(err);
              reject(err);
            }
          },
          { scope: this.scope }
        );
      });
    }

    // Direct OAuth Fallback
    const authUrl = this.buildAuthUrl();
    if (this.isPopup) {
      const popup = openOAuthPopup(authUrl, 'meta_oauth_login', 600, 700);
      if (!popup) {
        window.location.href = authUrl;
        return;
      }

      try {
        const result = await waitForOAuthPopupMessage(popup, { expectedState: this.lastState });
        if (result.access_token || result.token) {
          this.accessToken = result.access_token || result.token || null;
        } else if (result.code) {
          this.accessToken = result.code;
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
    this.accessToken = null;
    this.userInfo = null;
    if (typeof window !== 'undefined' && window.FB && typeof window.FB.logout === 'function') {
      try {
        window.FB.logout(() => {});
      } catch (e) {
        // ignore
      }
    }
  }

  async fetchUserInfo(): Promise<any> {
    if (typeof window === 'undefined') return null;

    if (
      window.FB &&
      typeof window.FB.api === 'function' &&
      window.FB.getAccessToken?.()
    ) {
      return new Promise((resolve, reject) => {
        window.FB.api(
          '/me',
          { fields: 'id,name,email,picture' },
          (response: any) => {
            if (!response || response.error) {
              reject(response?.error || new Error('Failed to fetch FB user'));
            } else {
              this.userInfo = response;
              resolve(response);
            }
          }
        );
      });
    }

    if (this.accessToken) {
      const res = await fetch(
        `https://graph.facebook.com/${this.version}/me?fields=id,name,email,picture`,
        {
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
          },
        }
      );
      if (res.ok) {
        this.userInfo = await res.json();
        return this.userInfo;
      }
    }

    return null;
  }

  async getAccessToken(): Promise<string | null> {
    return this.accessToken;
  }

  async getUserInfo(): Promise<any> {
    if (this.userInfo) return this.userInfo;
    try {
      return await this.fetchUserInfo();
    } catch (e) {
      return null;
    }
  }

  setToken(token: string) {
    this.accessToken = token;
  }

  setUser(user: any) {
    this.userInfo = user;
    if (this.onSuccess) this.onSuccess(user);
  }
}

export { MetaAuthProvider as FacebookAuthProvider };
export default MetaAuthProvider;
