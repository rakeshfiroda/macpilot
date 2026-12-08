/**
 * Queries that also look inside shadow roots. YouTube Music may render its components in shadow
 * DOM, where `document.querySelector` cannot see. Closed roots are reached through the content-script
 * API `chrome.dom.openOrClosedShadowRoot` when it exists.
 */
export type Scope = Document | Element | ShadowRoot;
export type Sel = string | readonly string[];
/** Alternatives: the first one that matches anything wins. */
export type Pick = Sel | { readonly any: readonly Sel[] };

interface ChromeDom {
  openOrClosedShadowRoot?: (el: HTMLElement) => ShadowRoot | null;
}

export function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  const dom = (globalThis as { chrome?: { dom?: ChromeDom } }).chrome?.dom;
  if (!dom?.openOrClosedShadowRoot || !(el instanceof HTMLElement)) return null;
  try {
    return dom.openOrClosedShadowRoot(el) ?? null;
  } catch {
    return null;
  }
}

/** Shadow roots below a scope (not the scope's own), depth first. */
function scanShadowRoots(scope: Scope): ShadowRoot[] {
  const out: ShadowRoot[] = [];
  const stack: ParentNode[] = [scope];
  while (stack.length) {
    const node = stack.pop()!;
    for (const el of Array.from(node.querySelectorAll('*'))) {
      const sr = shadowOf(el);
      if (sr) {
        out.push(sr);
        stack.push(sr);
      }
    }
  }
  return out;
}

// The shadow-root scan walks the whole page, so it is cached briefly. Mutation observers call
// invalidateShadowCache(); a query that finds nothing in a cache older than 100 ms rescans once.
const TTL_MS = 1000;
let cache = new WeakMap<Scope, { at: number; roots: ShadowRoot[] }>();

export function invalidateShadowCache() {
  cache = new WeakMap();
}

function rootsBelow(scope: Scope, fresh = false): ShadowRoot[] {
  const now = Date.now();
  const hit = cache.get(scope);
  if (!fresh && hit && now - hit.at < TTL_MS) return hit.roots.filter((r) => r.host.isConnected);
  const roots = scanShadowRoots(scope);
  cache.set(scope, { at: now, roots });
  return roots;
}

function cacheAge(scope: Scope): number {
  const hit = cache.get(scope);
  return hit ? Date.now() - hit.at : Infinity;
}

/** Search spaces for a scope: the scope itself, its own shadow root, and every root below. */
function spaces(scope: Scope, fresh: boolean): ParentNode[] {
  const own = scope instanceof Element ? shadowOf(scope) : null;
  const list: ParentNode[] = [scope];
  if (own) list.push(own, ...rootsBelow(own, fresh));
  list.push(...rootsBelow(scope, fresh));
  return list;
}

function queryAllOnce(scope: Scope, sel: string, fresh: boolean): Element[] {
  const seen = new Set<Element>();
  const out: Element[] = [];
  for (const space of spaces(scope, fresh)) {
    for (const el of Array.from(space.querySelectorAll(sel))) {
      if (!seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    }
  }
  return out;
}

export function deepQueryAll<T extends Element = Element>(scope: Scope, sel: string): T[] {
  const found = queryAllOnce(scope, sel, false);
  if (found.length || cacheAge(scope) < 100) return found as T[];
  return queryAllOnce(scope, sel, true) as T[];
}

export function deepQuery<T extends Element = Element>(scope: Scope, sel: string): T | null {
  return (deepQueryAll(scope, sel)[0] as T | undefined) ?? null;
}

/** Resolve a selector or a chain of selectors, each hop searched inside the previous match. */
export function resolveAll(scope: Scope, sel: Pick): Element[] {
  if (typeof sel === 'object' && 'any' in sel) {
    for (const alt of sel.any) {
      const found = resolveAll(scope, alt);
      if (found.length) return found;
    }
    return [];
  }
  const chain = typeof sel === 'string' ? [sel] : sel;
  let scopes: Scope[] = [scope];
  for (let i = 0; i < chain.length; i++) {
    const hop = chain[i]!;
    const next: Element[] = [];
    for (const s of scopes)
      next.push(
        ...(i < chain.length - 1
          ? ([deepQuery(s, hop)].filter(Boolean) as Element[])
          : deepQueryAll(s, hop)),
      );
    if (!next.length) return [];
    scopes = next;
  }
  return [...new Set(scopes as Element[])];
}

export function resolve<T extends Element = Element>(scope: Scope, sel: Pick): T | null {
  return (resolveAll(scope, sel)[0] as T | undefined) ?? null;
}

/** Page structure for diagnostics: counts and tag names only, no text content. */
export function structure(doc: Document) {
  const roots = scanShadowRoots(doc);
  let elements = doc.querySelectorAll('*').length;
  const tags = new Set<string>();
  for (const space of [doc as ParentNode, ...roots]) {
    const els = Array.from(space.querySelectorAll('*'));
    if (space !== doc) elements += els.length;
    for (const el of els) {
      const t = el.localName;
      if (t.startsWith('ytmusic-') && tags.size < 80) tags.add(t);
    }
  }
  return { elements, shadowRoots: roots.length, ytmusicTags: [...tags].sort() };
}
