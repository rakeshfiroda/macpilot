import { z } from 'zod';
import { PUSH_CATEGORIES, PushSubscriptionInput } from '../../../domain/notifications';
import { requirePush } from '../../../application/notifications';
import { useDeps } from '../../../utils/deps';
import {
  apiHandler,
  parseJson,
  rawBody,
  requireSignedController,
  schemas,
} from '../../../utils/http';

const Body = z.object({
  controllerId: schemas.uuid,
  keyId: schemas.uuid,
  subscription: PushSubscriptionInput,
  categories: z.array(z.enum(PUSH_CATEGORIES)).max(PUSH_CATEGORIES.length),
});

/** A phone turns notifications on, or changes which kinds it wants (same call). */
export default apiHandler(async (event) => {
  const deps = useDeps(event);
  requirePush(deps);
  const raw = await rawBody(event);
  const body = parseJson(raw, Body);
  const userId = await requireSignedController(event, deps, raw, body);
  await deps.store.upsertPushSubscription(
    {
      userId,
      controllerId: body.controllerId,
      endpoint: body.subscription.endpoint,
      p256dh: body.subscription.keys.p256dh,
      auth: body.subscription.keys.auth,
      categories: [...new Set(body.categories)],
    },
    deps.clock.now(),
  );
  return { ok: true, categories: [...new Set(body.categories)] };
});
