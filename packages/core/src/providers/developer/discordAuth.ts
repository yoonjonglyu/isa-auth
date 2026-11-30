import type { AuthProvider } from '../authProvider';
import {
  buildAuthorizeUrl,
  generateCodeVerifier,
  generateCodeChallenge,
  generateRandomState,
  openOAuthPopup,
  waitForOAuthPopupMessage,
} from '../pkce';

export interface DiscordAuthOptions {
  clientId: string;
  redirectUri?: string;
  scope?: string;
  isPopup?: boolean;
  state?: string;
  usePkce?: boolean;
  prompt?: 'consent' | 'none';
  onSuccess?: (response: any) => void;
  onFail?: (error: any) => void;
}

export class DiscordAuthProvider implements AuthProvider {
  private clientId: string;
  private redirectUri: string;
  private scope: string;
  private isPopup: boolean;
  private state?: string;
  private lastState?: string;
  private usePkce: boolean;
  private prompt?: string;
  private onSuccess?: (response: any) => void;
  private onFail?: (error: any) => void;
  private codeVerifier?: string;
  private accessToken: string | null = null;
  private userInfo: any = null;

  constructor(options: DiscordAuthOptions) {
    this.clientId = options.clientId;
    this.redirectUri =
      options.redirectUri ||
      (typeof window !== 'undefined' ? window.location.origin : '');
    this.scope = options.scope || 'identify email';
    this.isPopup = options.isPopup ?? true;
    this.state = options.state;
    this.usePkce = options.usePkce ?? true;
    this.prompt = options.prompt;
    this.onSuccess = options.onSuccess;
    this.onFail = options.onFail;
  }

  async init(): Promise<void> {
    if (this.usePkce) {
      this.codeVerifier = generateCodeVerifier();
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem('isa_discord_code_verifier', this.codeVerifier);
      }
    }
  }

  async buildLoginUrl(): Promise<string> {
    const state = this.state || generateRandomState();
    this.lastState = state;

    let codeChallenge: string | undefined;
    if (this.usePkce && this.codeVerifier) {
      codeChallenge = await generateCodeChallenge(this.codeVerifier);
    }

    const extraParams: Record<string, string> = {};
    if (this.prompt) extraParams.prompt = this.prompt;

    return buildAuthorizeUrl({
      authorizeUrl: 'https://discord.com/oauth2/authorize',
      clientId: this.clientId,
      redirectUri: this.redirectUri,
      scope: this.scope,
      state,
      codeChallenge,
      codeChallengeMethod: codeChallenge ? 'S256' : undefined,
      extraParams,
    });
  }

  async signIn(): Promise<void> {
    if (typeof window === 'undefined') return;

    try {
      const authUrl = await this.buildLoginUrl();

      if (this.isPopup) {
        const popup = openOAuthPopup(authUrl, 'discord_oauth_login', 500, 750);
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
      console.error('[ISA-AUTH] Discord sign-in failed:', err);
      if (this.onFail) this.onFail(err);
    }
  }

  signOut(): void {
    this.accessToken = null;
    this.userInfo = null;
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem('isa_discord_code_verifier');
    }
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

export default DiscordAuthProvider;
