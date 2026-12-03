import { createPairingChallenge } from '../../../application/pairing';
import { useDeps } from '../../../utils/deps';
import { apiHandler, rawBody, requireDevice } from '../../../utils/http';

/** Mac agent (signed): create a pairing code to show as text and QR. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const deviceId = await requireDevice(event, deps, await rawBody(event));
  await deps.store.touchDevice(deviceId, deps.clock.now());
  return createPairingChallenge(deps.store, deps.clock, deviceId, deps.appUrl);
});
