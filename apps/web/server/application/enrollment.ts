import { randomBase64Url, toBase64Url } from '@macpilot/protocol';
import {
  ENROLLMENT_TTL_MS,
  USER_CODE_LENGTH,
  formatCode,
  isWellFormedCode,
  normalizeCode,
  randomCode,
  sha256,
} from '../domain/codes';
import { AppError } from '../domain/errors';
import { keyFingerprint } from '../domain/fingerprint';
import type { Architecture, Clock, Store } from './ports';

export interface StartEnrollmentInput {
  publicKey: string;
  name: string;
  osVersion?: string | null;
  architecture?: Architecture | null;
  model?: string | null;
  agentVersion?: string | null;
  clientIp: string;
}

/** Step 1 (Mac, unauthenticated): register a public key and get a user code. */
export async function startEnrollment(
  store: Store,
  clock: Clock,
  input: StartEnrollmentInput,
  appUrl: string,
) {
  const now = clock.now();
  if (!(await store.consumeRateLimit(`enroll-start:${input.clientIp}`, 10, 10 * 60_000, now))) {
    throw new AppError('RATE_LIMITED', 'Too many enrollment attempts. Try again later.', true);
  }
  const userCode = randomCode(USER_CODE_LENGTH);
  const pollSecret = randomBase64Url(32);
  const expiresAt = new Date(now.getTime() + ENROLLMENT_TTL_MS);
  const { id } = await store.createEnrollment({
    userCodeHash: await sha256(userCode),
    pollSecretHash: await sha256(pollSecret),
    publicKey: input.publicKey,
    name: input.name,
    osVersion: input.osVersion ?? null,
    architecture: input.architecture ?? null,
    model: input.model ?? null,
    agentVersion: input.agentVersion ?? null,
    expiresAt,
  });
  const display = formatCode(userCode);
  return {
    enrollmentId: id,
    userCode: display,
    pollSecret,
    expiresAt: expiresAt.toISOString(),
    verificationUrl: `${appUrl}/link?code=${encodeURIComponent(display)}`,
    fingerprint: await keyFingerprint(input.publicKey),
  };
}

/** Step 2 (signed-in user): approve the code shown on the Mac. */
export async function approveEnrollment(
  store: Store,
  clock: Clock,
  userId: string,
  rawCode: string,
) {
  const now = clock.now();
  if (!(await store.consumeRateLimit(`enroll-approve:${userId}`, 10, 10 * 60_000, now))) {
    throw new AppError(
      'RATE_LIMITED',
      'Too many attempts. Wait a few minutes and try again.',
      true,
    );
  }
  const code = normalizeCode(rawCode);
  if (!isWellFormedCode(code, USER_CODE_LENGTH)) {
    throw new AppError('CODE_INVALID', 'That code is not valid. Check the code shown on your Mac.');
  }
  const out = await store.approveEnrollment(await sha256(code), userId, now);
  if (out.kind === 'invalid') {
    await store.recordSecurityEvent({
      userId,
      deviceId: null,
      eventType: 'enrollment.code_invalid',
      severity: 'warning',
    });
    throw new AppError('CODE_INVALID', 'That code is not valid. Check the code shown on your Mac.');
  }
  if (out.kind === 'expired')
    throw new AppError('CODE_EXPIRED', 'This code has expired. Start linking again on your Mac.');
  await store.recordSecurityEvent({
    userId,
    deviceId: out.deviceId,
    eventType: 'device.enrolled',
    severity: 'info',
  });
  return { deviceId: out.deviceId, deviceName: out.deviceName };
}

/**
 * Step 3 (Mac): poll with the poll secret and a signature by the enrolled key over
 * the enrollment id, proving it still holds the private key.
 */
export async function pollEnrollment(
  store: Store,
  clock: Clock,
  input: { enrollmentId: string; pollSecret: string },
  verifySignature: (publicKey: string) => Promise<boolean>,
) {
  const e = await store.getEnrollmentForPoll(input.enrollmentId);
  const secretHash = await sha256(input.pollSecret);
  if (!e || toBase64Url(secretHash) !== toBase64Url(e.pollSecretHash)) {
    throw new AppError('NOT_FOUND', 'Unknown enrollment.');
  }
  if (!(await verifySignature(e.publicKey)))
    throw new AppError('BAD_SIGNATURE', 'Signature check failed.');
  if (e.status === 'pending') {
    if (e.expiresAt <= clock.now()) return { status: 'expired' as const };
    return { status: 'pending' as const };
  }
  if (e.status === 'approved' && e.deviceId) {
    await store.completeEnrollment(input.enrollmentId);
    return { status: 'approved' as const, deviceId: e.deviceId };
  }
  if (e.status === 'completed' && e.deviceId)
    return { status: 'approved' as const, deviceId: e.deviceId };
  return { status: 'expired' as const };
}
