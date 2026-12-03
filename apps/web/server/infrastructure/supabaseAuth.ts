import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from '../domain/errors';

/**
 * Verifies Supabase access tokens locally against the project's JWKS
 * (asymmetric JWT signing keys). No privileged Supabase key is needed on the server
 * for authentication.
 */
export class SupabaseAuthVerifier {
  private readonly jwks: JWTVerifyGetKey;
  private readonly issuer: string;

  constructor(supabaseUrl: string, jwks?: JWTVerifyGetKey) {
    const base = supabaseUrl.replace(/\/+$/, '');
    this.issuer = `${base}/auth/v1`;
    this.jwks =
      jwks ??
      createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`), {
        cooldownDuration: 60_000,
      });
  }

  async userIdFromAuthorization(header: string | undefined): Promise<string> {
    const m = header?.match(/^Bearer ([A-Za-z0-9_\-.]+)$/);
    if (!m) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
    try {
      const { payload } = await jwtVerify(m[1]!, this.jwks, {
        issuer: this.issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
      });
      if (payload.role !== 'authenticated' || typeof payload.sub !== 'string')
        throw new Error('bad claims');
      return payload.sub;
    } catch {
      throw new AppError('UNAUTHENTICATED', 'Your session has expired. Sign in again.');
    }
  }
}
