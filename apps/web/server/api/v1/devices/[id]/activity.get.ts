import { getQuery, getRouterParam } from 'h3';
import { listActivity } from '../../../../application/activity';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, requireUser, schemas } from '../../../../utils/http';

/** Audited commands for one of the user's Macs, newest first. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const deviceId = schemas.uuid.parse(getRouterParam(event, 'id'));
  const userId = await requireUser(event, deps);
  const limit = Number(getQuery(event).limit ?? 50);
  return {
    items: await listActivity(deps.store, userId, deviceId, Number.isFinite(limit) ? limit : 50),
  };
});
