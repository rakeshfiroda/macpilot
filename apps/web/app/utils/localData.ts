/**
 * Small per-user, per-Mac records kept on this phone (last-known state, dashboard preferences,
 * command history, recent music searches). Never secrets, tokens or command payloads. All of it is removed on sign-out.
 */
const PREFIX = 'mp:u:';

export type LocalKind = 'state' | 'prefs' | 'history' | 'searches' | 'automation' | 'push';

export function localKey(userId: string, deviceId: string, kind: LocalKind): string {
  return `${PREFIX}${userId}:${deviceId}:${kind}`;
}

export function readLocal<T>(key: string, storage: Storage = localStorage): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: unknown, storage: Storage = localStorage) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* full or unavailable (private mode): the app works without it */
  }
}

/** Removes every per-user record (all users) from this browser. */
export function clearUserData(storage: Storage = localStorage) {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(PREFIX)) keys.push(k);
  }
  for (const k of keys) storage.removeItem(k);
}
