// Ports implemented by infrastructure adapters. Use cases depend only on these.
import type { ActivityItem } from './activity';
import type { PushCategory } from '../domain/notifications';

export type Architecture = 'arm64' | 'x86_64';

export interface NewEnrollment {
  userCodeHash: Uint8Array;
  pollSecretHash: Uint8Array;
  publicKey: string;
  name: string;
  osVersion: string | null;
  architecture: Architecture | null;
  model: string | null;
  agentVersion: string | null;
  expiresAt: Date;
}

export interface EnrollmentForPoll {
  pollSecretHash: Uint8Array;
  publicKey: string;
  status: 'pending' | 'approved' | 'completed' | 'expired';
  deviceId: string | null;
  expiresAt: Date;
}

export interface DeviceAuth {
  userId: string;
  revoked: boolean;
  publicKeys: string[];
}

export interface ControllerAuth {
  userId: string;
  revoked: boolean;
  keys: Array<{ id: string; publicKey: string }>;
  pairedDeviceIds: string[];
}

export interface ClaimInput {
  codeHash: Uint8Array;
  userId: string;
  controllerName: string;
  controllerPlatform: string | null;
  publicKey: string;
  now: Date;
}

export type ClaimOutcome =
  | {
      kind: 'claimed';
      challengeId: string;
      deviceId: string;
      deviceName: string;
      controllerId: string;
      keyId: string;
    }
  | { kind: 'invalid' }
  | { kind: 'expired' };

export interface PendingPairing {
  challengeId: string;
  status: 'pending' | 'claimed' | 'approved' | 'rejected' | 'expired';
  expiresAt: Date;
  controller: {
    id: string;
    name: string;
    platform: string | null;
    keyId: string;
    publicKey: string;
  } | null;
}

export interface DeviceSummary {
  id: string;
  name: string;
  model: string | null;
  osVersion: string | null;
  architecture: Architecture | null;
  agentVersion: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface CommandAuditRow {
  commandId: string;
  deviceId: string;
  controllerId: string;
  type: string;
  risk: 'low' | 'moderate' | 'high' | 'sensitive';
  status: string;
  createdAt: Date;
  completedAt: Date | null;
  errorCode: string | null;
}

export interface SecurityEvent {
  userId: string | null;
  deviceId: string | null;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, string | number | boolean>;
}

export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface NewPushSubscription {
  userId: string;
  controllerId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  categories: PushCategory[];
}

export interface Store {
  createEnrollment(e: NewEnrollment): Promise<{ id: string }>;
  /** Atomically turn a pending, unexpired enrollment into a device owned by userId. */
  approveEnrollment(
    userCodeHash: Uint8Array,
    userId: string,
    now: Date,
  ): Promise<
    | { kind: 'approved'; deviceId: string; deviceName: string }
    | { kind: 'invalid' }
    | { kind: 'expired' }
  >;
  getEnrollmentForPoll(id: string): Promise<EnrollmentForPoll | null>;
  completeEnrollment(id: string): Promise<void>;

  getDeviceAuth(deviceId: string): Promise<DeviceAuth | null>;
  touchDevice(deviceId: string, now: Date): Promise<void>;
  listDevices(userId: string): Promise<DeviceSummary[]>;

  createPairingChallenge(
    deviceId: string,
    codeHash: Uint8Array,
    expiresAt: Date,
  ): Promise<{ id: string }>;
  /** Atomically claim a pending challenge for a device owned by the same user. */
  claimPairing(input: ClaimInput): Promise<ClaimOutcome>;
  getPairingForDevice(
    deviceId: string,
    challengeId: string,
    now: Date,
  ): Promise<PendingPairing | null>;
  getPairingForUser(userId: string, challengeId: string, now: Date): Promise<PendingPairing | null>;
  /** Atomically approve/reject a claimed challenge; approval creates the device_pairings row. */
  resolvePairing(
    deviceId: string,
    challengeId: string,
    approve: boolean,
    now: Date,
  ): Promise<'approved' | 'rejected' | 'invalid'>;

  getControllerAuth(controllerId: string): Promise<ControllerAuth | null>;
  /** Owner and display name of a Mac that is not revoked. */
  getDeviceOwner(deviceId: string): Promise<{ userId: string; name: string } | null>;

  /** Insert or update by endpoint. An endpoint moving to another account is re-owned. */
  upsertPushSubscription(s: NewPushSubscription, now: Date): Promise<void>;
  deletePushSubscription(userId: string, endpoint: string): Promise<boolean>;
  /** Subscriptions of a user that want `category` ('test': only those of `controllerId`). */
  listPushTargets(
    userId: string,
    category: PushCategory | 'test',
    controllerId?: string,
  ): Promise<PushTarget[]>;
  /** Success resets the failure count; 'gone' deletes; failures delete after 10 in a row. */
  recordPushResult(id: string, result: PushResult, now: Date): Promise<void>;

  /** Fixed-window counter. Returns false when the limit for `key` is exceeded. */
  consumeRateLimit(key: string, limit: number, windowMs: number, now: Date): Promise<boolean>;
  recordSecurityEvent(e: SecurityEvent): Promise<void>;

  /** Idempotent on commandId: a repeated report of the same command is ignored. */
  recordCommandAudit(row: CommandAuditRow): Promise<void>;
  listCommandAudit(deviceId: string, limit: number): Promise<ActivityItem[]>;
}

export interface RealtimeTokenIssuer {
  issue(clientId: string, capability: Record<string, string[]>, ttlMs: number): Promise<unknown>;
}

export type PushResult = 'sent' | 'gone' | 'failed';

export interface PushSender {
  send(
    target: PushTarget,
    payload: string,
    opts: { ttlSeconds: number; urgency: 'normal' | 'high'; topic: string },
  ): Promise<PushResult>;
}

export interface Clock {
  now(): Date;
}
