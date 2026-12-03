import { getPairingForUser } from '../../../../application/pairing';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, requireUser, schemas } from '../../../../utils/http';

/** Phone: has the Mac approved my pairing request yet? */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const userId = await requireUser(event, deps);
  const id = schemas.uuid.parse(getRouterParam(event, 'id'));
  return getPairingForUser(deps.store, deps.clock, userId, id);
});
