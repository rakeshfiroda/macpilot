import { getRouterParam } from 'h3';
import { notifyOwner } from '../../../../application/notifications';
import { AppError } from '../../../../domain/errors';
import { MacEvent } from '../../../../domain/notifications';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, parseJson, rawBody, requireDevice, schemas } from '../../../../utils/http';

/**
 * The Mac reports a typed event (signed with its device key); the server words the notification
 * and sends it to the owner's phones that want that kind. Nothing is stored.
 */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const deviceId = schemas.uuid.parse(getRouterParam(event, 'id'));
  const raw = await rawBody(event);
  const signer = await requireDevice(event, deps, raw);
  if (signer !== deviceId) throw new AppError('FORBIDDEN', 'A Mac can only report its own events.');
  const ev = parseJson(raw, MacEvent);
  const mac = await deps.store.getDeviceOwner(deviceId);
  if (!mac) throw new AppError('DEVICE_REVOKED', 'This Mac was removed from your account.');
  return notifyOwner(deps, { id: deviceId, ...mac }, ev);
});
