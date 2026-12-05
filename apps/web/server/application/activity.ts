import { COMMAND_CATALOG, type CommandType } from '@macpilot/protocol';
import { AppError } from '../domain/errors';
import type { Clock, Store } from './ports';

/** Final statuses a phone can report (mirrors the command result statuses plus local ones). */
export const ACTIVITY_STATUSES = [
  'succeeded',
  'failed',
  'rejected',
  'expired',
  'unsupported',
  'permission_denied',
  'cancelled',
  'timed_out',
  'result_unknown',
  'send_failed',
] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export interface ActivityReport {
  commandId: string;
  type: string;
  status: ActivityStatus;
  sentAt: number;
  errorCode?: string | null;
}

export interface ActivityItem {
  commandId: string;
  type: string;
  status: string;
  risk: string;
  createdAt: string;
  completedAt: string | null;
  errorCode: string | null;
  controllerName: string | null;
}

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SKEW_MS = 5 * 60 * 1000;

/**
 * Records a finished command reported by one of the user's paired phones, for commands whose
 * policy asks for an audit trail (`audit: "metadata"`). Metadata only: type, status, times and
 * an error code. Never the payload or result. Other commands are acknowledged and not stored.
 * The caller has already checked the user, the controller's signature and the pairing.
 */
export async function recordActivity(
  store: Store,
  clock: Clock,
  who: { userId: string; deviceId: string; controllerId: string },
  r: ActivityReport,
): Promise<{ recorded: boolean }> {
  const policy = (COMMAND_CATALOG as Record<string, (typeof COMMAND_CATALOG)[CommandType]>)[r.type];
  if (!policy) throw new AppError('INVALID_REQUEST', 'Unknown command type.');
  const now = clock.now();
  if (r.sentAt < now.getTime() - MAX_AGE_MS || r.sentAt > now.getTime() + MAX_SKEW_MS)
    throw new AppError('INVALID_REQUEST', 'The command time is not plausible.');
  if (policy.audit !== 'metadata') return { recorded: false };
  if (!(await store.consumeRateLimit(`activity:${who.controllerId}`, 300, 60 * 60 * 1000, now)))
    throw new AppError('RATE_LIMITED', 'Too many activity reports. Try again later.', true);
  await store.recordCommandAudit({
    commandId: r.commandId,
    deviceId: who.deviceId,
    controllerId: who.controllerId,
    type: r.type,
    risk: policy.risk,
    status: r.status,
    createdAt: new Date(r.sentAt),
    completedAt: now,
    errorCode: r.errorCode ?? null,
  });
  return { recorded: true };
}

/** The latest audited commands for a Mac the user owns. */
export async function listActivity(
  store: Store,
  userId: string,
  deviceId: string,
  limit: number,
): Promise<ActivityItem[]> {
  const device = await store.getDeviceAuth(deviceId);
  if (!device || device.userId !== userId || device.revoked)
    throw new AppError('NOT_FOUND', 'Mac not found.');
  return store.listCommandAudit(deviceId, Math.min(Math.max(limit, 1), 100));
}
