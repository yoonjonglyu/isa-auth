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
    naver?: any;
  }
}

export interface NaverAuthOptions {
  clientId: string;
  callbackUrl: string;
  responseType?: 'code' | 'token';
  isPopup?: boolean;
  state?: string;
  useLegacySdk?: boolean;
  loginButtonId?: string;
  callbackHandle?: (status: boolean) => void;
  onSuccess?: (response: any) => void;
  onFail?: (error: any) => void;
}

export class NaverAuthProvider implements AuthProvider {
  private clientId: string;
  private callbackUrl: string;
  private responseType: 'code' | 'token';
  private isPopup: boolean;
  private state?: string;
  private lastState?: string;
  private useLegacySdk: boolean;
  private loginButtonId?: string;
  private callbackHandle?: (status: boolean) => void;
  private onSuccess?: (response: any) => void;
  private onFail?: (error: any) => void;
  private naverLoginInstance: any = null;
  private accessToken: string | null = null;
  private userInfo: any = null;

  constructor(options: NaverAuthOptions) {
    this.clientId = options.clientId;
    this.callbackUrl = options.callbackUrl;
    this.responseType = options.responseType || 'code';
    this.isPopup = options.isPopup ?? true;
    this.state = options.state;
    this.useLegacySdk = options.useLegacySdk ?? false;
    this.loginButtonId = options.loginButtonId;
    this.callbackHandle = options.callbackHandle;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  buildAuthUrl(): string {
    const state = this.state || generateRandomState();
    this.lastState = state;

    return buildAuthorizeUrl({
      authorizeUrl: 'https://nid.naver.com/oauth2.0/authorize',
      clientId: this.clientId,
      redirectUri: this.callbackUrl,
      responseType: this.responseType,
      state,
    });
  }

  async loadLegacySdk(): Promise<void> {
    if (typeof window === 'undefined' || window.naver?.LoginWithNaverId) return;
    await loadCDN(
      'naver-login-sdk',
      'https://static.nid.naver.com/js/naveridlogin_js_sdk_2.0.2.js',
      { async: true, defer: true }
    );
  }

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;

    if (this.useLegacySdk) {
      await this.loadLegacySdk();
      if (window.naver?.LoginWithNaverId) {
        const btnId = this.loginButtonId || 'naverIdLogin';
        let btnEl = document.getElementById(btnId);
        if (!btnEl && typeof document !== 'undefined') {
          btnEl = document.createElement('div');
          btnEl.id = btnId;
          btnEl.style.display = 'none';
          document.body.appendChild(btnEl);
        }

        this.naverLoginInstance = new window.naver.LoginWithNaverId({
          clientId: this.clientId,
          callbackUrl: this.callbackUrl,
          isPopup: this.isPopup,
          loginButton: { color: 'green', type: 3, height: 48 },
        });

        try {
          this.naverLoginInstance.init();
        } catch (err) {
          // ignore
        }
      }
    }
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    // If legacy SDK is configured and initialized
    if (this.useLegacySdk && this.naverLoginInstance) {
      const btnId = this.loginButtonId || 'naverIdLogin';
      const buttonElement = document.getElementById(btnId);
      const link = buttonElement?.querySelector('a') as HTMLElement | null;
      if (link) {
        link.click();
        return;
      }
    }

    // Standard Direct OAuth 2.0 flow
    const authUrl = this.buildAuthUrl();

    if (this.isPopup) {
      const popup = openOAuthPopup(authUrl, 'naver_oauth_login', 500, 650);
      if (!popup) {
        window.location.href = authUrl;
        return;
      }
      try {
        const result = await waitForOAuthPopupMessage(popup, { expectedState: this.lastState });
        if (result.access_token || result.token) {
          this.accessToken = result.access_token || result.token || null;
        } else if (result.code) {
          // Store code as token until backend exchange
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
    if (this.naverLoginInstance && typeof this.naverLoginInstance.logout === 'function') {
      try {
        this.naverLoginInstance.logout();
      } catch (e) {
        // ignore
      }
    }
  }

  async getAccessToken(): Promise<string | null> {
    if (this.accessToken) return this.accessToken;
    if (this.naverLoginInstance && this.naverLoginInstance.accessToken) {
      return this.naverLoginInstance.accessToken.accessToken || null;
    }
    return null;
  }

  async getUserInfo(): Promise<any> {
    if (this.userInfo) return this.userInfo;
    if (this.naverLoginInstance && typeof this.naverLoginInstance.getLoginStatus === 'function') {
      return new Promise((resolve) => {
        this.naverLoginInstance.getLoginStatus((status: boolean) => {
          if (status) {
            resolve(this.naverLoginInstance.user);
          } else {
            resolve(null);
          }
        });
      });
    }
    return null;
  }

  setToken(token: string) {
    this.accessToken = token;
  }

  setUser(user: any) {
    this.userInfo = user;
    if (this.onSuccess) this.onSuccess(user);
  }
}

export default NaverAuthProvider;
