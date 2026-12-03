import { z } from 'zod';
import { getHeader } from 'h3';
import { issueControllerToken, issueDeviceToken } from '../../../application/realtime';
import { AppError } from '../../../domain/errors';
import { useDeps } from '../../../utils/deps';
import {
  apiHandler,
  parseJson,
  rawBody,
  requireDevice,
  requireUser,
  schemas,
  verifySignedRequest,
} from '../../../utils/http';

const ControllerBody = z.object({ controllerId: schemas.uuid, keyId: schemas.uuid });

/**
 * Short-lived, channel-scoped Ably TokenRequests.
 * - Mac agent: device-key signature (x-macpilot-device-id).
 * - Phone: Supabase session AND a signature by its paired controller key, so a stolen
 *   session token alone cannot join the device channels.
 */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const raw = await rawBody(event);
  if (getHeader(event, 'x-macpilot-device-id')) {
    const deviceId = await requireDevice(event, deps, raw);
    await deps.store.touchDevice(deviceId, deps.clock.now());
    return { tokenRequest: await issueDeviceToken(deps.tokens, deviceId) };
  }
  const userId = await requireUser(event, deps);
  const { controllerId, keyId } = parseJson(raw, ControllerBody);
  const ctrl = await deps.store.getControllerAuth(controllerId);
  const key = ctrl?.keys.find((k) => k.id === keyId);
  if (!ctrl || ctrl.userId !== userId || !key)
    throw new AppError('FORBIDDEN', 'This phone is not paired with your account.');
  await verifySignedRequest(event, raw, [key.publicKey], deps.clock.now());
  return issueControllerToken(deps.store, deps.tokens, userId, controllerId);
});
