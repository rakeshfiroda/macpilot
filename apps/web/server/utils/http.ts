import {
  getHeader,
  getRequestURL,
  readRawBody,
  setResponseHeader,
  setResponseStatus,
  type H3Event,
} from 'h3';
import { z } from 'zod';
import { AppError } from '../domain/errors';
import { isFresh, signedRequestMessage, verifyP256 } from '../domain/signedRequest';
import type { Deps } from './deps';

const MAX_BODY_BYTES = 8 * 1024;

/** Wraps a route: request id, consistent error format, no stack traces to clients. */
export function apiHandler<T>(fn: (event: H3Event, requestId: string) => Promise<T>) {
  return defineEventHandler(async (event) => {
    const requestId = crypto.randomUUID();
    setResponseHeader(event, 'X-Request-Id', requestId);
    try {
      return await fn(event, requestId);
    } catch (err) {
      const e =
        err instanceof AppError
          ? err
          : err instanceof z.ZodError || err instanceof SyntaxError
            ? new AppError('INVALID_REQUEST', 'The request is not valid.')
            : null;
      if (!e)
        console.error(
          `[macpilot] ${requestId} unhandled error`,
          err instanceof Error ? err.message : 'unknown',
        );
      const out = e ?? new AppError('INTERNAL', 'Something went wrong. Try again.', true);
      setResponseStatus(event, out.status);
      return {
        error: { code: out.code, message: out.message, requestId, retryable: out.retryable },
      };
    }
  });
}

export async function rawBody(event: H3Event): Promise<string> {
  const declared = Number(getHeader(event, 'content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new AppError('INVALID_REQUEST', 'Request too large.');
  const body = (await readRawBody(event, 'utf8')) ?? '';
  if (Buffer.byteLength(body) > MAX_BODY_BYTES)
    throw new AppError('INVALID_REQUEST', 'Request too large.');
  return body;
}

export function parseJson<S extends z.ZodType>(raw: string, schema: S): z.infer<S> {
  return schema.parse(raw === '' ? {} : JSON.parse(raw));
}

export async function requireUser(event: H3Event, deps: Deps): Promise<string> {
  return deps.auth.userIdFromAuthorization(getHeader(event, 'authorization'));
}

export function clientIp(event: H3Event): string {
  // Vercel sets x-forwarded-for; the first entry is the client.
  return (
    getHeader(event, 'x-forwarded-for')?.split(',')[0]?.trim() ||
    event.node.req.socket.remoteAddress ||
    'unknown'
  ).slice(0, 64);
}

interface SignatureHeaders {
  timestamp: number;
  signature: string;
}

function signatureHeaders(event: H3Event): SignatureHeaders {
  const ts = Number(getHeader(event, 'x-macpilot-timestamp'));
  const signature = getHeader(event, 'x-macpilot-signature') ?? '';
  if (!/^[A-Za-z0-9_-]{86}$/.test(signature) || !Number.isSafeInteger(ts)) {
    throw new AppError('BAD_SIGNATURE', 'Missing or malformed request signature.');
  }
  return { timestamp: ts, signature };
}

/** Verifies a request signed with one of `publicKeys` (see domain/signedRequest.ts). */
export async function verifySignedRequest(
  event: H3Event,
  body: string,
  publicKeys: string[],
  now: Date,
) {
  const { timestamp, signature } = signatureHeaders(event);
  if (!isFresh(timestamp, now.getTime()))
    throw new AppError(
      'STALE_REQUEST',
      'Request timestamp is outside the allowed window. Check the Mac clock.',
    );
  const msg = await signedRequestMessage(
    event.method,
    getRequestURL(event).pathname,
    timestamp,
    body,
  );
  for (const k of publicKeys) if (await verifyP256(k, msg, signature)) return;
  throw new AppError('BAD_SIGNATURE', 'Request signature is not valid.');
}

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** Authenticates the Mac agent by its device key. Returns the device id. */
export async function requireDevice(event: H3Event, deps: Deps, body: string): Promise<string> {
  const deviceId = uuid.safeParse(getHeader(event, 'x-macpilot-device-id'));
  if (!deviceId.success) throw new AppError('UNAUTHENTICATED', 'Missing device id.');
  const auth = await deps.store.getDeviceAuth(deviceId.data);
  if (!auth) throw new AppError('UNAUTHENTICATED', 'Unknown device.');
  if (auth.revoked) throw new AppError('DEVICE_REVOKED', 'This Mac was removed from your account.');
  await verifySignedRequest(event, body, auth.publicKeys, deps.clock.now());
  return deviceId.data;
}

export const schemas = {
  uuid,
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  name: z.string().trim().min(1).max(80),
};

/**
 * A phone acting for its user: needs the Supabase session AND a signature by one of the
 * controller's keys, so a stolen session token alone is not enough.
 */
export async function requireSignedController(
  event: H3Event,
  deps: Deps,
  raw: string,
  body: { controllerId: string; keyId: string },
): Promise<string> {
  const userId = await requireUser(event, deps);
  const ctrl = await deps.store.getControllerAuth(body.controllerId);
  const key = ctrl?.keys.find((k) => k.id === body.keyId);
  if (!ctrl || ctrl.userId !== userId || ctrl.revoked || !key)
    throw new AppError('FORBIDDEN', 'This phone is not paired with your account.');
  await verifySignedRequest(event, raw, [key.publicKey], deps.clock.now());
  return userId;
}
