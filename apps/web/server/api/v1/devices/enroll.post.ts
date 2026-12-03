import { z } from 'zod';
import { startEnrollment } from '../../../application/enrollment';
import { useDeps } from '../../../utils/deps';
import { apiHandler, clientIp, parseJson, rawBody, schemas } from '../../../utils/http';

const Body = z.object({
  publicKey: schemas.publicKey,
  name: z.string().trim().min(1).max(128),
  osVersion: z.string().max(32).optional(),
  architecture: z.enum(['arm64', 'x86_64']).optional(),
  model: z.string().max(64).optional(),
  agentVersion: z.string().max(32).optional(),
});

/** Mac agent, step 1 of linking. Unauthenticated, rate-limited per IP. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const body = parseJson(await rawBody(event), Body);
  return startEnrollment(
    deps.store,
    deps.clock,
    { ...body, clientIp: clientIp(event) },
    deps.appUrl,
  );
});
