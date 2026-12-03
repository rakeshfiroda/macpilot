import { z } from 'zod';
import { resolvePairing } from '../../../../application/pairing';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, parseJson, rawBody, requireDevice, schemas } from '../../../../utils/http';

const Body = z.object({ approve: z.boolean() });

/** Mac agent (signed): record the user's local approve/reject decision. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const raw = await rawBody(event);
  const deviceId = await requireDevice(event, deps, raw);
  const id = schemas.uuid.parse(getRouterParam(event, 'id'));
  const { approve } = parseJson(raw, Body);
  return resolvePairing(deps.store, deps.clock, deviceId, id, approve);
});
