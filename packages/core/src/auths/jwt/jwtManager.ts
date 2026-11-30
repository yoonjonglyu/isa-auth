import {
  decodeToken,
  getTokenPayload,
  isExpiredToken,
  JwtHeader,
  JwtPayload,
  DecodedToken,
} from './jwtUtils';

export interface JwtManagerOptions {
  secret?: string;
  clockTolerance?: number; // seconds
}

export class JwtManager {
  private secret: string;
  private clockTolerance: number;

  constructor(options: JwtManagerOptions = {}) {
    this.secret = options.secret || '';
    this.clockTolerance = options.clockTolerance || 0;
  }

  setSecret(secret: string) {
    this.secret = secret;
  }

  decode<T = JwtPayload>(token: string): T | null {
    return getTokenPayload<T>(token);
  }

  decodeWithHeader<T = JwtPayload>(token: string): DecodedToken<T> | null {
    return decodeToken<T>(token);
  }

  isExpired(token: string): boolean {
    return isExpiredToken(token, this.clockTolerance);
  }

  /**
   * Browser-safe signature verification using Web Crypto API for HMAC (HS256)
   */
  async verifyHmacSha256(token: string): Promise<boolean> {
    if (!this.secret || !token) return false;
    const parts = token.trim().split('.');
    if (parts.length !== 3) return false;

    const decoded = decodeToken(token);
    if (!decoded || decoded.header?.alg !== 'HS256') return false;
    if (this.isExpired(token)) return false;

    const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
    if (!subtle) {
      return false;
    }

    try {
      const enc = new TextEncoder();
      const key = await subtle.importKey(
        'raw',
        enc.encode(this.secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify']
      );

      // Signature base64url decode
      let sigBase64 = parts[2].replace(/-/g, '+').replace(/_/g, '/');
      while (sigBase64.length % 4 !== 0) sigBase64 += '=';

      let sigBytes: Uint8Array;
      if (typeof atob === 'function') {
        sigBytes = Uint8Array.from(atob(sigBase64), (c) => c.charCodeAt(0));
      } else if (typeof (globalThis as any).Buffer !== 'undefined') {
        sigBytes = new Uint8Array((globalThis as any).Buffer.from(sigBase64, 'base64'));
      } else {
        return false;
      }

      const dataBytes = enc.encode(`${parts[0]}.${parts[1]}`);

      return await subtle.verify(
        'HMAC',
        key,
        sigBytes,
        dataBytes
      );
    } catch {
      return false;
    }
  }
}