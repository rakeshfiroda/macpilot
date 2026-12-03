import type { DeviceState, StateMessage } from './generated/types';
import { validateDeviceState, validateStateMessage } from './generated/validators.js';

export interface SyncedState {
  sessionEpoch: string | null;
  revision: number;
  state: DeviceState;
  /** Epoch ms when the last authoritative message was applied. */
  updatedAt: number | null;
}

export type ApplyOutcome =
  | { kind: 'applied'; next: SyncedState }
  | { kind: 'stale' }
  | { kind: 'needsSnapshot'; reason: 'gap' | 'epochChanged' | 'noBaseline' }
  | { kind: 'invalid' };

export const EMPTY_SYNCED_STATE: SyncedState = Object.freeze({
  sessionEpoch: null,
  revision: 0,
  state: {},
  updatedAt: null,
}) as SyncedState;

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let node = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]!;
    const child = node[k];
    const copy =
      child && typeof child === 'object' && !Array.isArray(child) ? { ...(child as object) } : {};
    node[k] = copy;
    node = copy as Record<string, unknown>;
  }
  node[parts[parts.length - 1]!] = value;
}

/**
 * Apply an authoritative state message from the agent.
 * - Snapshots replace state when they start a new epoch or are not older than current.
 * - Patches apply only when they are exactly revision+1 within the current epoch.
 *   Older/equal revisions are stale and dropped; gaps or a new epoch require a snapshot.
 */
export function applyStateMessage(
  current: SyncedState,
  msg: unknown,
  now = Date.now(),
): ApplyOutcome {
  if (!validateStateMessage(msg)) return { kind: 'invalid' };
  const m = msg as StateMessage;

  if (m.type === 'device.state.snapshot') {
    if (current.sessionEpoch === m.sessionEpoch && m.revision < current.revision)
      return { kind: 'stale' };
    return {
      kind: 'applied',
      next: { sessionEpoch: m.sessionEpoch, revision: m.revision, state: m.state, updatedAt: now },
    };
  }

  if (current.sessionEpoch === null) return { kind: 'needsSnapshot', reason: 'noBaseline' };
  if (current.sessionEpoch !== m.sessionEpoch)
    return { kind: 'needsSnapshot', reason: 'epochChanged' };
  if (m.revision <= current.revision) return { kind: 'stale' };
  if (m.revision !== current.revision + 1) return { kind: 'needsSnapshot', reason: 'gap' };

  const next = structuredClone(current.state) as Record<string, unknown>;
  for (const [path, value] of Object.entries(m.changes as Record<string, unknown>)) {
    if (path.split('.').some((p) => FORBIDDEN_SEGMENTS.has(p))) return { kind: 'invalid' };
    setPath(next, path, value);
  }
  // A patch must leave the state schema-valid; otherwise ask for a fresh snapshot.
  if (!validateDeviceState(next)) return { kind: 'invalid' };
  return {
    kind: 'applied',
    next: {
      sessionEpoch: m.sessionEpoch,
      revision: m.revision,
      state: next as DeviceState,
      updatedAt: now,
    },
  };
}
