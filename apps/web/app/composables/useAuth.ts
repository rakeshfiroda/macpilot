import { AuthClient, type Session } from '~/utils/authClient';
import { clearUserData } from '~/utils/localData';

let client: AuthClient | null = null;
const session = ref<Session | null>(null);

/** App-wide auth state (client-only app). */
export function useAuth() {
  if (!client) {
    const cfg = useRuntimeConfig();
    client = new AuthClient(cfg.public.supabaseUrl, cfg.public.supabaseAnonKey);
    session.value = client.load();
  }
  const c = client;
  return {
    session: readonly(session),
    configured: computed(() => Boolean(useRuntimeConfig().public.supabaseUrl)),
    sendCode: (email: string) => c.sendCode(email),
    async verifyCode(email: string, code: string) {
      session.value = await c.verifyCode(email, code);
    },
    /** Fresh access token or null (and signs out locally if the refresh was rejected). */
    async accessToken(): Promise<string | null> {
      const s = await c.current();
      session.value = s;
      return s?.accessToken ?? null;
    },
    async signOut() {
      // Stop notifications to this phone first, while the session can still authorize it.
      const s = await c.current().catch(() => null);
      await Promise.race([
        removePushOnSignOut(s?.accessToken ?? null),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
      await c.signOut();
      session.value = null;
      clearUserData();
    },
  };
}
