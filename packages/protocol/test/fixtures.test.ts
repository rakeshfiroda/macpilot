import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_SYNCED_STATE,
  applyStateMessage,
  importPublicKey,
  verifySignedCommand,
  type SyncedState,
} from '../src';

const fixtures = join(__dirname, '../../../contracts/fixtures');
const load = (f: string) => JSON.parse(readFileSync(join(fixtures, f), 'utf8'));

describe('shared signed-command fixtures', async () => {
  const fx = load('signed-commands.json');
  const keys = new Map<string, CryptoKey>();
  for (const k of fx.trustedKeys)
    keys.set(`${k.controllerId}/${k.keyId}`, await importPublicKey(k.publicKey));
  const seen = new Set<string>();
  const ctx = {
    deviceId: fx.deviceId,
    now: fx.now,
    trustedKey: async (c: string, k: string) => keys.get(`${c}/${k}`) ?? null,
    checkAndRecordReplay: async (commandId: string, nonce: string) => {
      const hit = seen.has(`c:${commandId}`) || seen.has(`n:${nonce}`);
      seen.add(`c:${commandId}`);
      seen.add(`n:${nonce}`);
      return hit;
    },
  };
  const results: Array<[string, string]> = [];
  for (const c of fx.cases) {
    const r = await verifySignedCommand(c.message, ctx);
    results.push([c.name, r.ok ? 'ok' : r.code]);
  }
  fx.cases.forEach((c: { name: string; expected: string }, i: number) => {
    it(`${c.name} → ${c.expected}`, () => {
      expect(results[i]![1]).toBe(c.expected);
    });
  });
});

describe('shared state-sync fixtures', () => {
  const fx = load('state-sync.json');
  let state: SyncedState = EMPTY_SYNCED_STATE;
  fx.steps.forEach((step: any, i: number) => {
    it(`step ${i}: ${step.message.type} r${step.message.revision} → ${step.expected}`, () => {
      const out = applyStateMessage(state, step.message, 1);
      expect(out.kind).toBe(step.expected);
      if (out.kind === 'needsSnapshot') expect(out.reason).toBe(step.reason);
      if (out.kind === 'applied') {
        expect(out.next.state).toEqual(step.state);
        expect(out.next.revision).toBe(step.revision);
        state = out.next;
      }
    });
  });
});
