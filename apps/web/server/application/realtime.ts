import { capabilityFor } from '@macpilot/protocol';
import { AppError } from '../domain/errors';
import type { RealtimeTokenIssuer, Store } from './ports';

export const REALTIME_TOKEN_TTL_MS = 60 * 60_000;

/** Device (already signature-verified): token scoped to its own channels only. */
export async function issueDeviceToken(issuer: RealtimeTokenIssuer, deviceId: string) {
  return issuer.issue(
    `device:${deviceId}`,
    capabilityFor('device', [deviceId]),
    REALTIME_TOKEN_TTL_MS,
  );
}

/**
 * Controller (user session + controller-key signature, both verified by the caller):
 * token scoped to the devices this controller is actively paired with.
 */
export async function issueControllerToken(
  store: Store,
  issuer: RealtimeTokenIssuer,
  userId: string,
  controllerId: string,
) {
  const c = await store.getControllerAuth(controllerId);
  if (!c || c.userId !== userId)
    throw new AppError('FORBIDDEN', 'This controller does not belong to you.');
  if (c.revoked) throw new AppError('CONTROLLER_REVOKED', 'This phone was removed. Pair it again.');
  if (c.pairedDeviceIds.length === 0)
    throw new AppError('NOT_PAIRED', 'This phone is not paired with any Mac.');
  return {
    deviceIds: c.pairedDeviceIds,
    tokenRequest: await issuer.issue(
      `controller:${controllerId}`,
      capabilityFor('controller', c.pairedDeviceIds),
      REALTIME_TOKEN_TTL_MS,
    ),
  };
}
