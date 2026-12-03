import { z } from 'zod';
import { claimPairing } from '../../../application/pairing';
import { useDeps } from '../../../utils/deps';
import { apiHandler, parseJson, rawBody, requireUser, schemas } from '../../../utils/http';

const Body = z.object({
  code: z.string().min(1).max(32),
  controllerName: schemas.name,
  controllerPlatform: z
    .enum(['ios', 'android', 'macos', 'windows', 'linux', 'other'])
    .nullable()
    .optional(),
  publicKey: schemas.publicKey,
});

/** Signed-in phone claims a pairing code with its (non-extractable) public key. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const userId = await requireUser(event, deps);
  const body = parseJson(await rawBody(event), Body);
  return claimPairing(deps.store, deps.clock, {
    ...body,
    controllerPlatform: body.controllerPlatform ?? null,
    userId,
  });
});
