// Minimal Supabase Auth client (email one-time code). Using the 6-digit code instead
// of a magic link keeps sign-in inside an installed iOS home-screen app, which has
// storage separate from Safari.
export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  userId: string;
  email: string;
}

const STORAGE_KEY = 'macpilot.session.v1';

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class AuthClient {
  private refreshing: Promise<Session | null> | null = null;

  constructor(
    private readonly url: string,
    private readonly anonKey: string,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
  ) {}

  private async post(path: string, body: unknown): Promise<any> {
    const res = await fetch(`${this.url.replace(/\/+$/, '')}/auth/v1${path}`, {
      method: 'POST',
      headers: { apikey: this.anonKey, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        res.status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : json.msg || json.error_description || 'Sign-in failed.';
      throw new AuthError(msg, res.status);
    }
    return json;
  }

  sendCode(email: string) {
    return this.post('/otp', { email, create_user: true });
  }

  async verifyCode(email: string, code: string): Promise<Session> {
    return this.store(await this.post('/verify', { type: 'email', email, token: code }));
  }

  load(): Session | null {
    try {
      const s = JSON.parse(this.storage.getItem(STORAGE_KEY) ?? 'null');
      return s && typeof s.accessToken === 'string' ? (s as Session) : null;
    } catch {
      return null;
    }
  }

  /** Returns a session whose access token is valid for at least another minute. */
  async current(): Promise<Session | null> {
    const s = this.load();
    if (!s) return null;
    if (s.expiresAt - Date.now() > 60_000) return s;
    this.refreshing ??= this.post('/token?grant_type=refresh_token', {
      refresh_token: s.refreshToken,
    })
      .then((r) => this.store(r))
      .catch((e) => {
        if (e instanceof AuthError && e.status >= 400 && e.status < 500) this.signOutLocal();
        return null;
      })
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  async signOut() {
    const s = this.load();
    this.signOutLocal();
    if (s) {
      await fetch(`${this.url}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: this.anonKey, authorization: `Bearer ${s.accessToken}` },
      }).catch(() => {});
    }
  }

  signOutLocal() {
    this.storage.removeItem(STORAGE_KEY);
  }

  private store(r: any): Session {
    if (!r?.access_token || !r?.refresh_token || !r?.user?.id)
      throw new AuthError('Unexpected sign-in response.', 500);
    const s: Session = {
      accessToken: r.access_token,
      refreshToken: r.refresh_token,
      expiresAt: Date.now() + Number(r.expires_in ?? 3600) * 1000,
      userId: r.user.id,
      email: r.user.email ?? '',
    };
    this.storage.setItem(STORAGE_KEY, JSON.stringify(s));
    return s;
  }
}
