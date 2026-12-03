import { z } from 'zod';
import { approveEnrollment } from '../../../../application/enrollment';
import { useDeps } from '../../../../utils/deps';
import { apiHandler, parseJson, rawBody, requireUser } from '../../../../utils/http';

const Body = z.object({ code: z.string().min(1).max(32) });

/** Signed-in user enters the code shown on the Mac. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const userId = await requireUser(event, deps);
  const { code } = parseJson(await rawBody(event), Body);
  return approveEnrollment(deps.store, deps.clock, userId, code);
});
