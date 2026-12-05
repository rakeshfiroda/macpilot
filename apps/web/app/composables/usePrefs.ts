import { localKey, readLocal, writeLocal } from '~/utils/localData';
import { normalizePrefs, type DashboardPrefs } from '~/utils/prefs';

const shared = new Map<string, Ref<DashboardPrefs>>();

/** Dashboard preferences for one Mac, shared by every screen showing it and saved on change. */
export function usePrefs(deviceId: string) {
  const userId = useAuth().session.value?.userId ?? 'anon';
  const key = localKey(userId, deviceId, 'prefs');
  let prefs = shared.get(key);
  if (!prefs) {
    const p = ref(normalizePrefs(readLocal(key))) as Ref<DashboardPrefs>;
    shared.set(key, p);
    prefs = p;
  }
  const p = prefs;
  function update(fn: (draft: DashboardPrefs) => DashboardPrefs) {
    p.value = normalizePrefs(fn(p.value));
    writeLocal(key, p.value);
  }
  return { prefs: readonly(p), update };
}
