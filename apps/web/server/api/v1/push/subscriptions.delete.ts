import { z } from 'zod';
import { useDeps } from '../../../utils/deps';
import { apiHandler, parseJson, rawBody, requireUser } from '../../../utils/http';

const Body = z.object({ endpoint: z.string().max(1024) });

/** A phone turns notifications off (or signs out). Only ever removes the caller's own row. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const userId = await requireUser(event, deps);
  const { endpoint } = parseJson(await rawBody(event), Body);
  return { removed: await deps.store.deletePushSubscription(userId, endpoint) };
});
