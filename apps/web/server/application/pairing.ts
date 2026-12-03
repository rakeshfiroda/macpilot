import {
  MAX_CODE_ATTEMPTS,
  PAIRING_CODE_LENGTH,
  PAIRING_TTL_MS,
  formatCode,
  isWellFormedCode,
  normalizeCode,
  randomCode,
  sha256,
} from '../domain/codes';
import { AppError } from '../domain/errors';
import { keyFingerprint } from '../domain/fingerprint';
import type { Clock, PendingPairing, Store } from './ports';

/** Mac (signed): create a short-lived, single-use pairing code to show as text + QR. */
export async function createPairingChallenge(
  store: Store,
  clock: Clock,
  deviceId: string,
  appUrl: string,
) {
  const now = clock.now();
  if (!(await store.consumeRateLimit(`pair-challenge:${deviceId}`, 20, 10 * 60_000, now))) {
    throw new AppError('RATE_LIMITED', 'Too many pairing attempts. Try again later.', true);
  }
  const code = randomCode(PAIRING_CODE_LENGTH);
  const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS);
  const { id } = await store.createPairingChallenge(deviceId, await sha256(code), expiresAt);
  const display = formatCode(code);
  return {
    challengeId: id,
    code: display,
    expiresAt: expiresAt.toISOString(),
    pairingUrl: `${appUrl}/pair?code=${encodeURIComponent(display)}`,
  };
}

/** Phone (signed-in user): claim a pairing code with this browser's public key. */
export async function claimPairing(
  store: Store,
  clock: Clock,
  input: {
    userId: string;
    code: string;
    controllerName: string;
    controllerPlatform: string | null;
    publicKey: string;
  },
) {
  const now = clock.now();
  if (
    !(await store.consumeRateLimit(
      `pair-claim:${input.userId}`,
      MAX_CODE_ATTEMPTS * 2,
      10 * 60_000,
      now,
    ))
  ) {
    throw new AppError(
      'RATE_LIMITED',
      'Too many attempts. Wait a few minutes and try again.',
      true,
    );
  }
  const code = normalizeCode(input.code);
  if (!isWellFormedCode(code, PAIRING_CODE_LENGTH)) {
    throw new AppError('CODE_INVALID', 'That pairing code is not valid.');
  }
  const out = await store.claimPairing({
    codeHash: await sha256(code),
    userId: input.userId,
    controllerName: input.controllerName,
    controllerPlatform: input.controllerPlatform,
    publicKey: input.publicKey,
    now,
  });
  if (out.kind === 'invalid') {
    await store.recordSecurityEvent({
      userId: input.userId,
      deviceId: null,
      eventType: 'pairing.code_invalid',
      severity: 'warning',
    });
    throw new AppError('CODE_INVALID', 'That pairing code is not valid for your account.');
  }
  if (out.kind === 'expired')
    throw new AppError(
      'CODE_EXPIRED',
      'This pairing code has expired. Create a new one on your Mac.',
    );
  return {
    challengeId: out.challengeId,
    deviceId: out.deviceId,
    deviceName: out.deviceName,
    controllerId: out.controllerId,
    keyId: out.keyId,
    fingerprint: await keyFingerprint(input.publicKey),
  };
}

async function present(p: PendingPairing) {
  return {
    challengeId: p.challengeId,
    status: p.status,
    expiresAt: p.expiresAt.toISOString(),
    controller: p.controller
      ? {
          id: p.controller.id,
          name: p.controller.name,
          platform: p.controller.platform,
          keyId: p.controller.keyId,
          publicKey: p.controller.publicKey,
          fingerprint: await keyFingerprint(p.controller.publicKey),
        }
      : null,
  };
}

/** Mac (signed): see who claimed the code, to show name + fingerprint for approval. */
export async function getPairingForDevice(
  store: Store,
  clock: Clock,
  deviceId: string,
  challengeId: string,
) {
  const p = await store.getPairingForDevice(deviceId, challengeId, clock.now());
  if (!p) throw new AppError('NOT_FOUND', 'Unknown pairing request.');
  return present(p);
}

/** Phone: wait for the Mac's decision. Public key is not echoed back to the phone. */
export async function getPairingForUser(
  store: Store,
  clock: Clock,
  userId: string,
  challengeId: string,
) {
  const p = await store.getPairingForUser(userId, challengeId, clock.now());
  if (!p) throw new AppError('NOT_FOUND', 'Unknown pairing request.');
  return { challengeId: p.challengeId, status: p.status, expiresAt: p.expiresAt.toISOString() };
}

/** Mac (signed): record the local approval decision. The Mac stores the key locally first. */
export async function resolvePairing(
  store: Store,
  clock: Clock,
  deviceId: string,
  challengeId: string,
  approve: boolean,
) {
  const out = await store.resolvePairing(deviceId, challengeId, approve, clock.now());
  if (out === 'invalid')
    throw new AppError('PAIRING_NOT_CLAIMED', 'This pairing request cannot be resolved.');
  await store.recordSecurityEvent({
    userId: null,
    deviceId,
    eventType: approve ? 'pairing.approved' : 'pairing.rejected',
    severity: 'info',
  });
  return { status: out };
}
