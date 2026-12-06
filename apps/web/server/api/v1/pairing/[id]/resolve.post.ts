import { z } from 'zod';
import { notifyOwner } from '../../../../application/notifications';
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
  const pending = await deps.store.getPairingForDevice(deviceId, id, deps.clock.now());
  const out = await resolvePairing(deps.store, deps.clock, deviceId, id, approve);
  // Security notification to the owner's phones. Best effort: pairing never fails because of it.
  try {
    const mac = await deps.store.getDeviceOwner(deviceId);
    const phone = pending?.controller?.name ?? 'A phone';
    if (mac)
      await notifyOwner(
        deps,
        { id: deviceId, ...mac },
        {
          type: out.status === 'approved' ? 'pairing.approved' : 'pairing.rejected',
          phone,
        },
      );
  } catch (err) {
    console.error(
      '[macpilot] pairing notification failed',
      err instanceof Error ? err.message : '',
    );
  }
  return out;
});
