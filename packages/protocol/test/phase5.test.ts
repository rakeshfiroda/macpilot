import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createReplyKey,
  needsConfirmation,
  openReply,
  PAYLOAD_VALIDATORS,
  sceneProblems,
  sealReply,
  type Scene,
} from '../src';

const fixture = JSON.parse(
  readFileSync(new URL('../../../contracts/fixtures/sealed-reply.json', import.meta.url), 'utf8'),
);

describe('sealed reply', () => {
  it('opens the fixture sealed the way the Mac seals it', async () => {
    const pub = fixture.phonePublicKey as string;
    const raw = Buffer.from(pub, 'base64url');
    const key = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        d: fixture.phonePrivateKey,
        x: raw.subarray(1, 33).toString('base64url'),
        y: raw.subarray(33).toString('base64url'),
      },
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
    expect(await openReply(key, fixture.macPublicKey, fixture.box, fixture.context)).toBe(
      fixture.text,
    );
  });
  it('round-trips and is bound to the command id', async () => {
    const k = await createReplyKey();
    expect(k.publicKey).toHaveLength(87);
    const sealed = await sealReply(k.publicKey, 'secret ✓', 'cmd-1');
    expect(await openReply(k.privateKey, sealed.publicKey, sealed.box, 'cmd-1')).toBe('secret ✓');
    await expect(openReply(k.privateKey, sealed.publicKey, sealed.box, 'cmd-2')).rejects.toThrow();
    const other = await createReplyKey();
    await expect(
      openReply(other.privateKey, sealed.publicKey, sealed.box, 'cmd-1'),
    ).rejects.toThrow();
  });
});

const scene = (steps: Scene['steps']): Scene => ({
  id: '11111111-2222-4333-8444-555555555555',
  name: 'Good Night',
  icon: 'moon',
  steps,
});

describe('scene rules', () => {
  it('accepts allowed steps with valid payloads', () => {
    const s = scene([
      { type: 'media.pause', payload: {} },
      { type: 'audio.output.setVolume', payload: { volume: 20 } },
      { type: 'automation.wait', payload: { seconds: 2 } },
      { type: 'system.sleep', payload: {} },
    ]);
    expect(sceneProblems(s)).toEqual([]);
    expect(needsConfirmation(s)).toBe(true);
  });
  it('rejects bad payloads, long waits and sleep before the end', () => {
    const s = scene([
      { type: 'system.sleep', payload: {} },
      { type: 'audio.output.setVolume', payload: { volume: 200 } },
      { type: 'automation.wait', payload: { seconds: 30 } },
      { type: 'automation.wait', payload: { seconds: 31 } },
      { type: 'automation.wait', payload: { seconds: 30 } },
      { type: 'automation.wait', payload: { seconds: 30, x: 1 } },
    ]);
    expect(sceneProblems(s)).toEqual([
      'Step 1: sleep must be the last step.',
      'Step 2: settings are not valid.',
      'Step 4: wait 1 to 30 seconds.',
      'Step 6: wait 1 to 30 seconds.',
    ]);
    const long = scene(
      [30, 30, 1].map((seconds) => ({
        type: 'automation.wait' as const,
        payload: { seconds },
      })),
    );
    expect(sceneProblems(long)).toEqual(['Waits add up to more than 60 seconds.']);
  });
  it('low and moderate scenes run without confirmation', () => {
    expect(needsConfirmation(scene([{ type: 'system.lock', payload: {} }]))).toBe(false);
  });
  it('save payload schema rejects unknown step types and too many steps', () => {
    const v = PAYLOAD_VALIDATORS['automation.saveScene'];
    const ok = { scene: scene([{ type: 'media.pause', payload: {} }]), baseRevision: 0 };
    expect(v(ok)).toBe(true);
    expect(
      v({ ...ok, scene: { ...ok.scene, steps: [{ type: 'apps.forceQuit', payload: {} }] } }),
    ).toBe(false);
    const many = Array.from({ length: 13 }, () => ({ type: 'media.pause', payload: {} }));
    expect(v({ ...ok, scene: { ...ok.scene, steps: many } })).toBe(false);
  });
});
