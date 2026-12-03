import {
  COMMAND_CATALOG,
  MIN_SUPPORTED_PROTOCOL_VERSION,
  PAYLOAD_VALIDATORS,
  PROTOCOL_VERSION,
} from './generated/catalog';
import type { CommandEnvelope, CommandType, SignedCommand } from './generated/types';
import { validateCommandEnvelope, validateSignedCommand } from './generated/validators.js';
import { verifySignature } from './signing';

/** Rejection codes shared with the Swift agent (ProtocolKit.RejectionCode). */
export type RejectionCode =
  | 'MALFORMED_MESSAGE'
  | 'INVALID_SIGNATURE'
  | 'UNTRUSTED_CONTROLLER'
  | 'WRONG_DEVICE'
  | 'PROTOCOL_VERSION_UNSUPPORTED'
  | 'UNKNOWN_COMMAND'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_PAYLOAD'
  | 'COMMAND_EXPIRED'
  | 'COMMAND_NOT_YET_VALID'
  | 'TTL_TOO_LONG'
  | 'REPLAYED_COMMAND';

export interface VerificationContext {
  deviceId: string;
  now: number;
  /** Look up a trusted (paired, unrevoked) controller key by controllerId + keyId. */
  trustedKey(controllerId: string, keyId: string): Promise<CryptoKey | null>;
  /** Returns true if commandId or nonce was already seen; records it otherwise. */
  checkAndRecordReplay(commandId: string, nonce: string, expiresAt: number): Promise<boolean>;
  maxClockSkewMs?: number;
  maxTtlMs?: number;
}

export type VerificationResult =
  | { ok: true; envelope: CommandEnvelope & { type: CommandType } }
  | { ok: false; code: RejectionCode; commandId?: string };

export const MAX_SIGNED_COMMAND_BYTES = 16 * 1024;
export const DEFAULT_MAX_CLOCK_SKEW_MS = 30_000;
export const DEFAULT_MAX_TTL_MS = 60_000;

/**
 * Reference implementation of the receiver pipeline. The Mac agent implements the
 * same ordered checks in Swift; the shared fixtures in /contracts/fixtures assert that
 * both produce identical outcomes.
 *
 * Order matters: signature verification happens before any field of the envelope is
 * trusted, and replay recording happens last so rejected messages cannot burn nonces.
 */
export async function verifySignedCommand(
  raw: unknown,
  ctx: VerificationContext,
): Promise<VerificationResult> {
  if (!validateSignedCommand(raw)) return { ok: false, code: 'MALFORMED_MESSAGE' };
  const signed = raw as SignedCommand;
  if (new TextEncoder().encode(signed.envelope).length > MAX_SIGNED_COMMAND_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(signed.envelope);
  } catch {
    return { ok: false, code: 'MALFORMED_MESSAGE' };
  }
  if (!validateCommandEnvelope(parsed)) return { ok: false, code: 'MALFORMED_MESSAGE' };
  const env = parsed as CommandEnvelope;

  const key = await ctx.trustedKey(env.controllerId, env.keyId);
  if (!key) return { ok: false, code: 'UNTRUSTED_CONTROLLER', commandId: env.commandId };
  if (!(await verifySignature(signed, key))) {
    return { ok: false, code: 'INVALID_SIGNATURE', commandId: env.commandId };
  }

  if (env.deviceId !== ctx.deviceId)
    return { ok: false, code: 'WRONG_DEVICE', commandId: env.commandId };
  if (
    env.protocolVersion < MIN_SUPPORTED_PROTOCOL_VERSION ||
    env.protocolVersion > PROTOCOL_VERSION
  ) {
    return { ok: false, code: 'PROTOCOL_VERSION_UNSUPPORTED', commandId: env.commandId };
  }
  if (!Object.hasOwn(COMMAND_CATALOG, env.type)) {
    return { ok: false, code: 'UNKNOWN_COMMAND', commandId: env.commandId };
  }
  const type = env.type as CommandType;
  const policy = COMMAND_CATALOG[type];
  if (new TextEncoder().encode(JSON.stringify(env.payload)).length > policy.maxPayloadBytes) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', commandId: env.commandId };
  }
  if (!PAYLOAD_VALIDATORS[type](env.payload)) {
    return { ok: false, code: 'INVALID_PAYLOAD', commandId: env.commandId };
  }

  const skew = ctx.maxClockSkewMs ?? DEFAULT_MAX_CLOCK_SKEW_MS;
  if (
    env.expiresAt <= env.issuedAt ||
    env.expiresAt - env.issuedAt > (ctx.maxTtlMs ?? DEFAULT_MAX_TTL_MS)
  ) {
    return { ok: false, code: 'TTL_TOO_LONG', commandId: env.commandId };
  }
  if (env.issuedAt > ctx.now + skew)
    return { ok: false, code: 'COMMAND_NOT_YET_VALID', commandId: env.commandId };
  if (env.expiresAt <= ctx.now)
    return { ok: false, code: 'COMMAND_EXPIRED', commandId: env.commandId };

  if (await ctx.checkAndRecordReplay(env.commandId, env.nonce, env.expiresAt)) {
    return { ok: false, code: 'REPLAYED_COMMAND', commandId: env.commandId };
  }
  return { ok: true, envelope: env as CommandEnvelope & { type: CommandType } };
}
