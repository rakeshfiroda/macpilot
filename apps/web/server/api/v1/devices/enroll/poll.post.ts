import { z } from 'zod';
import { pollEnrollment } from '../../../../application/enrollment';
import { useDeps } from '../../../../utils/deps';
import {
  apiHandler,
  parseJson,
  rawBody,
  schemas,
  verifySignedRequest,
} from '../../../../utils/http';

const Body = z.object({ enrollmentId: schemas.uuid, pollSecret: z.string().min(16).max(128) });

/** Mac agent polls (signed with the key it enrolled) until the user approves. */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  const raw = await rawBody(event);
  const body = parseJson(raw, Body);
  return pollEnrollment(deps.store, deps.clock, body, async (publicKey) => {
    await verifySignedRequest(event, raw, [publicKey], deps.clock.now());
    return true;
  });
});
