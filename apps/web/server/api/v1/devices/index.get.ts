import { apiHandler, requireUser } from '../../../utils/http';
import { useDeps } from '../../../utils/deps';

export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const userId = await requireUser(event, deps);
  return { devices: await deps.store.listDevices(userId) };
});
