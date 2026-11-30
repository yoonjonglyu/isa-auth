import type { AuthProvider } from '../authProvider';
import {
  buildAuthorizeUrl,
  generateRandomState,
  openOAuthPopup,
  waitForOAuthPopupMessage,
} from '../pkce';

export interface LineAuthOptions {
  clientId: string; // Channel ID
  callbackUrl?: string;
  scope?: string; // 'profile openid email'
  state?: string;
  nonce?: string;
  isPopup?: boolean;
  botPrompt?: 'normal' | 'aggressive';
  onSuccess?: (response: any) => void;
  onFail?: (error: any) => void;
}

export class LineAuthProvider implements AuthProvider {
  private clientId: string;
  private callbackUrl: string;
  private scope: string;
  private state?: string;
  private lastState?: string;
  private nonce?: string;
  private isPopup: boolean;
  private botPrompt?: string;
  private onSuccess?: (response: any) => void;
  private onFail?: (error: any) => void;
  private accessToken: string | null = null;
  private userInfo: any = null;

  constructor(options: LineAuthOptions) {
    this.clientId = options.clientId;
    this.callbackUrl =
      options.callbackUrl ||
      (typeof window !== 'undefined' ? window.location.origin : '');
    this.scope = options.scope || 'profile openid email';
    this.state = options.state;
    this.nonce = options.nonce;
    this.isPopup = options.isPopup ?? true;
    this.botPrompt = options.botPrompt;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  async init(): Promise<void> {}

  buildLoginUrl(): string {
    const state = this.state || generateRandomState();
    this.lastState = state;
    const nonce = this.nonce || generateRandomState();

    const extraParams: Record<string, string> = { nonce };
    if (this.botPrompt) extraParams.bot_prompt = this.botPrompt;

    return buildAuthorizeUrl({
      authorizeUrl: 'https://access.line.me/oauth2/v2.1/authorize',
      clientId: this.clientId,
      redirectUri: this.callbackUrl,
      responseType: 'code',
      scope: this.scope,
      state,
      extraParams,
    });
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    try {
      const authUrl = this.buildLoginUrl();

      if (this.isPopup) {
        const popup = openOAuthPopup(authUrl, 'line_oauth_login', 500, 650);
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
    } catch (err) {
      console.error('[ISA-AUTH] Line sign-in failed:', err);
      if (this.onFail) this.onFail(err);
    }
  }

  signOut(): void {
    this.accessToken = null;
    this.userInfo = null;
  }

  async getAccessToken(): Promise<string | null> {
    return this.accessToken;
  }

  async getUserInfo(): Promise<any> {
    return this.userInfo;
  }

  setToken(token: string) {
    this.accessToken = token;
  }

  setUser(user: any) {
    this.userInfo = user;
    if (this.onSuccess) this.onSuccess(user);
  }
}

export default LineAuthProvider;
