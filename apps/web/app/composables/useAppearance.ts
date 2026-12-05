export type Appearance = 'dark' | 'light' | 'system';

const KEY = 'mp:appearance';
const COLORS = { dark: '#0b0b0f', light: '#f2f2f7' } as const;
const current = ref<Appearance>('dark');
let loaded = false;

function read(): Appearance {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'system' ? v : 'dark';
}

/** Applies an appearance to <html> and the status bar color (theme-color). */
export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  root.classList.toggle('dark', a === 'dark');
  root.classList.toggle('light', a === 'light');
  for (const m of Array.from(
    document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]'),
  )) {
    const scheme = m.media.includes('light') ? 'light' : 'dark';
    m.content = a === 'system' ? COLORS[scheme] : COLORS[a];
  }
}

/** Dark by default (spec 8.2); the user can pick Light or follow the system in Settings. */
export function useAppearance() {
  if (!loaded && typeof localStorage !== 'undefined') {
    loaded = true;
    current.value = read();
  }
  return {
    appearance: readonly(current),
    set(a: Appearance) {
      current.value = a;
      localStorage.setItem(KEY, a);
      // Cross-fade the whole page instead of an abrupt brightness jump, where supported.
      const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
      if (doc.startViewTransition && !prefersReducedMotion())
        doc.startViewTransition(() => applyAppearance(a));
      else applyAppearance(a);
    },
  };
}
