import { loadCDN } from 'isa-util';
import type { AuthProvider } from '../authProvider';
import { buildAuthorizeUrl, openOAuthPopup, waitForOAuthPopupMessage } from '../pkce';

declare global {
  interface Window {
    Kakao?: any;
  }
}

export interface KakaoAuthOptions {
  javascriptKey: string;
  redirectUri?: string;
  scope?: string;
  isPopup?: boolean;
  state?: string;
  onSuccess?: (authObj: any) => void;
  onFail?: (error: any) => void;
}

export class KakaoAuthProvider implements AuthProvider {
  private javascriptKey: string;
  private redirectUri?: string;
  private scope?: string;
  private isPopup: boolean;
  private state?: string;
  private onSuccess?: (authObj: any) => void;
  private onFail?: (error: any) => void;
  private accessToken: string | null = null;
  private userInfo: any = null;

  constructor(options: KakaoAuthOptions) {
    this.javascriptKey = options.javascriptKey;
    this.redirectUri = options.redirectUri;
    this.scope = options.scope;
    this.isPopup = options.isPopup ?? true;
    this.state = options.state;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  buildAuthUrl(): string {
    const state =
      this.state || Math.random().toString(36).substring(2, 15);

    return buildAuthorizeUrl({
      authorizeUrl: 'https://kauth.kakao.com/oauth/authorize',
      clientId: this.javascriptKey,
      redirectUri: this.redirectUri || (typeof window !== 'undefined' ? window.location.origin : ''),
      responseType: 'code',
      scope: this.scope,
      state,
    });
  }

  async loadKakaoSdk(): Promise<void> {
    if (typeof window !== 'undefined' && window.Kakao) {
      return;
    }
    await loadCDN('kakao-sdk', 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js', {
      async: true,
      defer: true,
    });
  }

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await this.loadKakaoSdk();
      if (window.Kakao && !window.Kakao.isInitialized()) {
        window.Kakao.init(this.javascriptKey);
      }
    } catch (e) {
      // Allow fallback to direct OAuth without SDK
    }
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    // 1. Popup mode
    if (this.isPopup) {
      if (window.Kakao && typeof window.Kakao.Auth?.login === 'function' && !this.redirectUri) {
        return new Promise<void>((resolve, reject) => {
          window.Kakao.Auth.login({
            scope: this.scope,
            success: async (authObj: any) => {
              this.accessToken = authObj.access_token;
              try {
                await this.fetchUserInfo();
              } catch (e) {
                // ignore
              }
              if (this.onSuccess) this.onSuccess(authObj);
              resolve();
            },
            fail: (err: any) => {
              if (this.onFail) this.onFail(err);
              reject(err);
            },
          });
        });
      }

      // Direct OAuth Popup
      const authUrl = this.buildAuthUrl();
      const popup = openOAuthPopup(authUrl, 'kakao_login', 480, 600);
      try {
        const result = await waitForOAuthPopupMessage(popup);
        if (result.access_token || result.token) {
          this.accessToken = result.access_token || result.token || null;
        } else if (result.code) {
          this.accessToken = result.code;
        }
        if (this.onSuccess) this.onSuccess(result);
      } catch (err) {
        if (this.onFail) this.onFail(err);
      }
      return;
    }

    // 2. Redirect mode
    if (window.Kakao && typeof window.Kakao.Auth?.authorize === 'function' && this.redirectUri) {
      window.Kakao.Auth.authorize({
        redirectUri: this.redirectUri,
        scope: this.scope,
      });
      return;
    }

    window.location.href = this.buildAuthUrl();
  }

  signOut(): void {
    this.accessToken = null;
    this.userInfo = null;
    if (typeof window !== 'undefined' && window.Kakao && window.Kakao.Auth?.getAccessToken?.()) {
      try {
        window.Kakao.Auth.logout(() => {});
      } catch (e) {
        // ignore
      }
    }
  }

  async fetchUserInfo(): Promise<any> {
    if (typeof window === 'undefined') return null;

    if (window.Kakao && typeof window.Kakao.API?.request === 'function') {
      return new Promise((resolve, reject) => {
        window.Kakao.API.request({
          url: '/v2/user/me',
          success: (response: any) => {
            this.userInfo = response;
            resolve(response);
          },
          fail: (error: any) => reject(error),
        });
      });
    }

    if (this.accessToken) {
      const res = await fetch('https://kapi.kakao.com/v2/user/me', {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
        },
      });
      if (res.ok) {
        this.userInfo = await res.json();
        return this.userInfo;
      }
    }

    return null;
  }

  async getAccessToken(): Promise<string | null> {
    if (this.accessToken) return this.accessToken;
    if (typeof window !== 'undefined' && window.Kakao?.Auth?.getAccessToken) {
      return window.Kakao.Auth.getAccessToken() || null;
    }
    return null;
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

export default KakaoAuthProvider;
