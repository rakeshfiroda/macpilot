import { z } from 'zod';
import { AppError } from '../../../domain/errors';
import { notifyOwner, requirePush } from '../../../application/notifications';
import { useDeps } from '../../../utils/deps';
import {
  apiHandler,
  parseJson,
  rawBody,
  requireSignedController,
  schemas,
} from '../../../utils/http';

const Body = z.object({ controllerId: schemas.uuid, keyId: schemas.uuid, deviceId: schemas.uuid });

/** "Send a test notification": only to the calling phone's own subscriptions. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  requirePush(deps);
  const raw = await rawBody(event);
  const body = parseJson(raw, Body);
  const userId = await requireSignedController(event, deps, raw, body);
  if (
    !(await deps.store.consumeRateLimit(
      `push:test:${body.controllerId}`,
      5,
      600_000,
      deps.clock.now(),
    ))
  )
    throw new AppError(
      'RATE_LIMITED',
      'Too many test notifications. Try again in a few minutes.',
      true,
    );
  const mac = await deps.store.getDeviceOwner(body.deviceId);
  if (!mac || mac.userId !== userId) throw new AppError('NOT_FOUND', 'Mac not found.');
  const out = await notifyOwner(
    deps,
    { id: body.deviceId, ...mac },
    { type: 'test' },
    {
      controllerId: body.controllerId,
    },
  );
  if (out.delivered === 0)
    throw new AppError(
      'NOT_FOUND',
      'This phone has no working notification subscription. Turn notifications off and on again.',
    );
  return out;
});
