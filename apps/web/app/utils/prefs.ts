/**
 * Dashboard preferences for one Mac on this phone: which widgets show, in what order, and the
 * user's favorites. Stored locally (utils/localData), so each phone keeps its own layout.
 */
export const WIDGETS = [
  'scenes',
  'favorites',
  'nowPlaying',
  'output',
  'actions',
  'brightness',
  'input',
  'battery',
  'clipboard',
] as const;
export type WidgetId = (typeof WIDGETS)[number];

export const WIDGET_INFO: Record<WidgetId, { title: string; icon: string }> = {
  favorites: { title: 'Favorites', icon: 'star' },
  scenes: { title: 'Scenes', icon: 'sparkles' },
  clipboard: { title: 'Clipboard', icon: 'clipboard' },
  nowPlaying: { title: 'Now Playing', icon: 'music' },
  output: { title: 'Sound', icon: 'speaker' },
  actions: { title: 'Mac Actions', icon: 'grid' },
  brightness: { title: 'Brightness', icon: 'sun' },
  input: { title: 'Microphone', icon: 'mic' },
  battery: { title: 'Battery', icon: 'battery' },
};

export const FAVORITE_ACTION_IDS = [
  'lock',
  'displayOff',
  'screenOn',
  'playPause',
  'next',
  'awake1h',
  'mute',
  'micMute',
  'darkMode',
  'youtube',
] as const;
/** Actions that existed before `knownActions` was stored (older saved layouts). */
const LEGACY_ACTIONS = ['lock', 'displayOff', 'playPause', 'next', 'awake1h', 'mute', 'youtube'];
/** New actions added once to layouts saved before they existed (the person can remove them). */
const AUTO_ADD: readonly FavoriteActionId[] = ['micMute'];
export type FavoriteActionId = (typeof FAVORITE_ACTION_IDS)[number];

export interface FavoriteApp {
  bundleId: string;
  name: string;
}

export interface DashboardPrefs {
  widgets: Array<{ id: WidgetId; visible: boolean }>;
  /** Hide controls this Mac can't support at all (e.g. no battery, no built-in display). */
  hideUnsupported: boolean;
  favoriteActions: FavoriteActionId[];
  favoriteApps: FavoriteApp[];
  /** Action ids this layout has already been offered; lets new ones be added exactly once. */
  knownActions?: string[];
}

export const MAX_FAVORITE_APPS = 8;
const BUNDLE_ID = /^[A-Za-z0-9.-]{1,255}$/;

/** Always first and not reorderable. */
export const PINNED_WIDGET: WidgetId = 'scenes';

export function defaultPrefs(): DashboardPrefs {
  return {
    widgets: WIDGETS.map((id) => ({ id, visible: true })),
    hideUnsupported: true,
    favoriteActions: ['lock', 'displayOff', 'playPause', 'micMute'],
    favoriteApps: [],
    knownActions: [...FAVORITE_ACTION_IDS],
  };
}

/**
 * Reads stored preferences defensively: unknown entries dropped, widgets added since the layout
 * was saved placed after the widget that precedes them in the default order.
 */
export function normalizePrefs(raw: unknown): DashboardPrefs {
  const d = defaultPrefs();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const widgets: DashboardPrefs['widgets'] = [];
  const seen = new Set<string>();
  if (Array.isArray(r.widgets)) {
    for (const w of r.widgets as Array<{ id?: unknown; visible?: unknown }>) {
      const id = w?.id;
      if (typeof id !== 'string' || seen.has(id) || !(WIDGETS as readonly string[]).includes(id))
        continue;
      seen.add(id);
      widgets.push({ id: id as WidgetId, visible: w.visible !== false });
    }
  }
  WIDGETS.forEach((id, i) => {
    if (seen.has(id)) return;
    const prev = WIDGETS.slice(0, i)
      .reverse()
      .find((p) => seen.has(p));
    const at = prev ? widgets.findIndex((w) => w.id === prev) + 1 : widgets.length;
    widgets.splice(at, 0, { id, visible: true });
    seen.add(id);
  });

  // Scenes are pinned first on Control (a row of one-tap buttons right under the Mac's name).
  const si = widgets.findIndex((w) => w.id === PINNED_WIDGET);
  if (si > 0) widgets.unshift(...widgets.splice(si, 1));

  const actions = Array.isArray(r.favoriteActions)
    ? [...new Set(r.favoriteActions)].filter((a): a is FavoriteActionId =>
        (FAVORITE_ACTION_IDS as readonly unknown[]).includes(a),
      )
    : d.favoriteActions;
  const known = Array.isArray(r.knownActions)
    ? (r.knownActions as unknown[]).filter((a): a is string => typeof a === 'string')
    : LEGACY_ACTIONS;
  for (const id of AUTO_ADD) if (!known.includes(id) && !actions.includes(id)) actions.push(id);

  const apps: FavoriteApp[] = [];
  if (Array.isArray(r.favoriteApps)) {
    for (const a of r.favoriteApps as Array<Partial<FavoriteApp>>) {
      if (
        typeof a?.bundleId === 'string' &&
        BUNDLE_ID.test(a.bundleId) &&
        typeof a.name === 'string' &&
        !apps.some((x) => x.bundleId === a.bundleId)
      )
        apps.push({ bundleId: a.bundleId, name: a.name.slice(0, 80) });
      if (apps.length >= MAX_FAVORITE_APPS) break;
    }
  }
  return {
    widgets,
    hideUnsupported: typeof r.hideUnsupported === 'boolean' ? r.hideUnsupported : true,
    favoriteActions: actions,
    favoriteApps: apps,
    knownActions: [...FAVORITE_ACTION_IDS],
  };
}

/** Moves a widget one place up (-1) or down (+1). Returns a new array. */
export function moveWidget(
  list: DashboardPrefs['widgets'],
  id: WidgetId,
  by: -1 | 1,
): DashboardPrefs['widgets'] {
  const i = list.findIndex((w) => w.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  if (id === PINNED_WIDGET || list[j]!.id === PINNED_WIDGET) return list;
  const next = list.slice();
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
