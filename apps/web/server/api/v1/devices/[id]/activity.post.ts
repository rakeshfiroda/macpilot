import { z } from 'zod';
import { getRouterParam } from 'h3';
import { ACTIVITY_STATUSES, recordActivity } from '../../../../application/activity';
import { AppError } from '../../../../domain/errors';
import { useDeps } from '../../../../utils/deps';
import {
  apiHandler,
  parseJson,
  rawBody,
  requireUser,
  schemas,
  verifySignedRequest,
} from '../../../../utils/http';

const Body = z.object({
  controllerId: schemas.uuid,
  keyId: schemas.uuid,
  commandId: schemas.uuid,
  type: z
    .string()
    .regex(/^[a-z]+(\.[A-Za-z]+)+$/)
    .max(64),
  status: z.enum(ACTIVITY_STATUSES),
  sentAt: z.number().int().positive(),
  errorCode: z
    .string()
    .regex(/^[A-Z0-9_]{1,64}$/)
    .nullable()
    .optional(),
});

/**
 * A phone reports a command it sent and how it ended. Needs the Supabase session AND a signature
 * by a controller key paired with this Mac, like the realtime token.
 */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const deviceId = schemas.uuid.parse(getRouterParam(event, 'id'));
  const raw = await rawBody(event);
  const userId = await requireUser(event, deps);
  const body = parseJson(raw, Body);
  const ctrl = await deps.store.getControllerAuth(body.controllerId);
  const key = ctrl?.keys.find((k) => k.id === body.keyId);
  if (!ctrl || ctrl.userId !== userId || ctrl.revoked || !key)
    throw new AppError('FORBIDDEN', 'This phone is not paired with your account.');
  if (!ctrl.pairedDeviceIds.includes(deviceId))
    throw new AppError('NOT_PAIRED', 'This phone is not paired with this Mac.');
  await verifySignedRequest(event, raw, [key.publicKey], deps.clock.now());
  return recordActivity(
    deps.store,
    deps.clock,
    { userId, deviceId, controllerId: body.controllerId },
    body,
  );
});
