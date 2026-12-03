import { getPairingForDevice } from '../../../../application/pairing';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, requireDevice, schemas } from '../../../../utils/http';

/** Mac agent (signed): who claimed my code? Returns name, public key and fingerprint. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const deviceId = await requireDevice(event, deps, '');
  const id = schemas.uuid.parse(getRouterParam(event, 'id'));
  return getPairingForDevice(deps.store, deps.clock, deviceId, id);
});
