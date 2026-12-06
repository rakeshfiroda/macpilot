import postgres from 'postgres';
import type {
  ClaimInput,
  ClaimOutcome,
  CommandAuditRow,
  ControllerAuth,
  DeviceAuth,
  DeviceSummary,
  EnrollmentForPoll,
  NewEnrollment,
  NewPushSubscription,
  PendingPairing,
  PushResult,
  PushTarget,
  SecurityEvent,
  Store,
} from '../application/ports';
import type { ActivityItem } from '../application/activity';

type Sql = postgres.Sql;

const buf = (b: Uint8Array) => Buffer.from(b);

/**
 * PostgreSQL adapter. Connects with the server-only DATABASE_URL (Supabase pooler in
 * transaction mode on Vercel, so prepared statements are disabled). All multi-step
 * state changes run in a single transaction with row locks.
 */
export class PgStore implements Store {
  constructor(private readonly sql: Sql) {}

  static connect(url: string): PgStore {
    return new PgStore(
      postgres(url, { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 10 }),
    );
  }

  async createEnrollment(e: NewEnrollment) {
    const [row] = await this.sql<{ id: string }[]>`
      insert into public.device_enrollments
        (user_code_hash, poll_secret_hash, public_key, name, os_version, architecture, model, agent_version, expires_at)
      values (${buf(e.userCodeHash)}, ${buf(e.pollSecretHash)}, ${e.publicKey}, ${e.name}, ${e.osVersion},
              ${e.architecture}, ${e.model}, ${e.agentVersion}, ${e.expiresAt})
      returning id`;
    return { id: row!.id };
  }

  async approveEnrollment(userCodeHash: Uint8Array, userId: string, now: Date) {
    return this.sql.begin(async (tx) => {
      const [e] = await tx<
        {
          id: string;
          public_key: string;
          name: string;
          os_version: string | null;
          architecture: string | null;
          model: string | null;
          agent_version: string | null;
          expires_at: Date;
        }[]
      >`select id, public_key, name, os_version, architecture, model, agent_version, expires_at
          from public.device_enrollments
         where user_code_hash = ${buf(userCodeHash)} and status = 'pending'
         for update`;
      if (!e) return { kind: 'invalid' as const };
      if (e.expires_at <= now) {
        await tx`update public.device_enrollments set status = 'expired' where id = ${e.id}`;
        return { kind: 'expired' as const };
      }
      const [d] = await tx<{ id: string }[]>`
        insert into public.devices (user_id, name, os_version, architecture, model, agent_version)
        values (${userId}, ${e.name}, ${e.os_version}, ${e.architecture}, ${e.model}, ${e.agent_version})
        returning id`;
      await tx`insert into public.device_keys (device_id, public_key) values (${d!.id}, ${e.public_key})`;
      await tx`update public.device_enrollments
                  set status = 'approved', user_id = ${userId}, device_id = ${d!.id}
                where id = ${e.id}`;
      return { kind: 'approved' as const, deviceId: d!.id, deviceName: e.name };
    });
  }

  async getEnrollmentForPoll(id: string): Promise<EnrollmentForPoll | null> {
    const [e] = await this.sql<
      {
        poll_secret_hash: Buffer;
        public_key: string;
        status: EnrollmentForPoll['status'];
        device_id: string | null;
        expires_at: Date;
      }[]
    >`select poll_secret_hash, public_key, status, device_id, expires_at
        from public.device_enrollments where id = ${id}`;
    if (!e) return null;
    return {
      pollSecretHash: new Uint8Array(e.poll_secret_hash),
      publicKey: e.public_key,
      status: e.status,
      deviceId: e.device_id,
      expiresAt: e.expires_at,
    };
  }

  async completeEnrollment(id: string) {
    await this
      .sql`update public.device_enrollments set status = 'completed' where id = ${id} and status = 'approved'`;
  }

  async getDeviceAuth(deviceId: string): Promise<DeviceAuth | null> {
    const rows = await this.sql<
      { user_id: string; revoked_at: Date | null; public_key: string | null }[]
    >`
      select d.user_id, d.revoked_at, k.public_key
        from public.devices d
        left join public.device_keys k on k.device_id = d.id and k.revoked_at is null
       where d.id = ${deviceId}`;
    if (rows.length === 0) return null;
    return {
      userId: rows[0]!.user_id,
      revoked: rows[0]!.revoked_at !== null,
      publicKeys: rows.map((r) => r.public_key).filter((k): k is string => k !== null),
    };
  }

  async touchDevice(deviceId: string, now: Date) {
    await this.sql`update public.devices set last_seen_at = ${now} where id = ${deviceId}`;
  }

  async listDevices(userId: string): Promise<DeviceSummary[]> {
    const rows = await this.sql<
      {
        id: string;
        name: string;
        model: string | null;
        os_version: string | null;
        architecture: DeviceSummary['architecture'];
        agent_version: string | null;
        last_seen_at: Date | null;
        created_at: Date;
      }[]
    >`select id, name, model, os_version, architecture, agent_version, last_seen_at, created_at
        from public.devices where user_id = ${userId} and revoked_at is null order by created_at`;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      model: r.model,
      osVersion: r.os_version,
      architecture: r.architecture,
      agentVersion: r.agent_version,
      lastSeenAt: r.last_seen_at?.toISOString() ?? null,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async createPairingChallenge(deviceId: string, codeHash: Uint8Array, expiresAt: Date) {
    const [row] = await this.sql<{ id: string }[]>`
      insert into public.pairing_challenges (device_id, challenge_hash, expires_at)
      values (${deviceId}, ${buf(codeHash)}, ${expiresAt}) returning id`;
    return { id: row!.id };
  }

  async claimPairing(input: ClaimInput): Promise<ClaimOutcome> {
    return this.sql.begin(async (tx) => {
      const [c] = await tx<
        {
          id: string;
          device_id: string;
          expires_at: Date;
          user_id: string;
          revoked_at: Date | null;
          name: string;
        }[]
      >`
        select pc.id, pc.device_id, pc.expires_at, d.user_id, d.revoked_at, d.name
          from public.pairing_challenges pc
          join public.devices d on d.id = pc.device_id
         where pc.challenge_hash = ${buf(input.codeHash)} and pc.status = 'pending'
         for update of pc`;
      // A code for someone else's Mac is indistinguishable from a wrong code.
      if (!c || c.user_id !== input.userId || c.revoked_at !== null)
        return { kind: 'invalid' as const };
      if (c.expires_at <= input.now) {
        await tx`update public.pairing_challenges set status = 'expired', resolved_at = ${input.now} where id = ${c.id}`;
        return { kind: 'expired' as const };
      }
      const [ctrl] = await tx<{ id: string }[]>`
        insert into public.controllers (user_id, name, platform)
        values (${input.userId}, ${input.controllerName}, ${input.controllerPlatform}) returning id`;
      const [key] = await tx<{ id: string }[]>`
        insert into public.device_keys (controller_id, public_key) values (${ctrl!.id}, ${input.publicKey}) returning id`;
      await tx`update public.pairing_challenges
                  set status = 'claimed', controller_id = ${ctrl!.id}, claimed_by = ${input.userId}
                where id = ${c.id}`;
      return {
        kind: 'claimed' as const,
        challengeId: c.id,
        deviceId: c.device_id,
        deviceName: c.name,
        controllerId: ctrl!.id,
        keyId: key!.id,
      };
    });
  }

  private async pairing(
    where: postgres.PendingQuery<postgres.Row[]>,
    now: Date,
  ): Promise<PendingPairing | null> {
    const [r] = await where;
    if (!r) return null;
    const expired =
      r.status === 'pending' || r.status === 'claimed' ? (r.expires_at as Date) <= now : false;
    return {
      challengeId: r.id,
      status: expired ? 'expired' : r.status,
      expiresAt: r.expires_at,
      controller: r.controller_id
        ? {
            id: r.controller_id,
            name: r.controller_name,
            platform: r.controller_platform,
            keyId: r.key_id,
            publicKey: r.public_key,
          }
        : null,
    };
  }

  private pairingQuery(cond: postgres.Fragment) {
    return this.sql`
      select pc.id, pc.status, pc.expires_at, pc.controller_id,
             c.name as controller_name, c.platform as controller_platform, k.id as key_id, k.public_key
        from public.pairing_challenges pc
        left join public.controllers c on c.id = pc.controller_id
        left join public.device_keys k on k.controller_id = c.id and k.revoked_at is null
       where ${cond}
       limit 1`;
  }

  getPairingForDevice(deviceId: string, challengeId: string, now: Date) {
    return this.pairing(
      this.pairingQuery(this.sql`pc.id = ${challengeId} and pc.device_id = ${deviceId}`),
      now,
    );
  }

  getPairingForUser(userId: string, challengeId: string, now: Date) {
    return this.pairing(
      this.pairingQuery(this.sql`pc.id = ${challengeId} and pc.claimed_by = ${userId}`),
      now,
    );
  }

  async resolvePairing(deviceId: string, challengeId: string, approve: boolean, now: Date) {
    return this.sql.begin(async (tx) => {
      // Claimed challenges may be approved for a short grace period after the code
      // itself expired, because the user is comparing fingerprints on two screens.
      const [c] = await tx<{ id: string; controller_id: string; expires_at: Date }[]>`
        select id, controller_id, expires_at from public.pairing_challenges
         where id = ${challengeId} and device_id = ${deviceId} and status = 'claimed'
         for update`;
      if (!c || c.expires_at.getTime() + 5 * 60_000 <= now.getTime()) return 'invalid' as const;
      if (approve) {
        await tx`insert into public.device_pairings (device_id, controller_id) values (${deviceId}, ${c.controller_id})`;
        await tx`update public.pairing_challenges set status = 'approved', resolved_at = ${now} where id = ${c.id}`;
        return 'approved' as const;
      }
      await tx`update public.pairing_challenges set status = 'rejected', resolved_at = ${now} where id = ${c.id}`;
      await tx`update public.controllers set revoked_at = ${now} where id = ${c.controller_id}`;
      await tx`update public.device_keys set revoked_at = ${now} where controller_id = ${c.controller_id}`;
      return 'rejected' as const;
    });
  }

  async getControllerAuth(controllerId: string): Promise<ControllerAuth | null> {
    const [c] = await this.sql<{ user_id: string; revoked_at: Date | null }[]>`
      select user_id, revoked_at from public.controllers where id = ${controllerId}`;
    if (!c) return null;
    const keys = await this.sql<{ id: string; public_key: string }[]>`
      select id, public_key from public.device_keys where controller_id = ${controllerId} and revoked_at is null`;
    const devices = await this.sql<{ device_id: string }[]>`
      select p.device_id from public.device_pairings p
        join public.devices d on d.id = p.device_id
       where p.controller_id = ${controllerId} and p.revoked_at is null and d.revoked_at is null
         and (p.expires_at is null or p.expires_at > now())`;
    return {
      userId: c.user_id,
      revoked: c.revoked_at !== null,
      keys: keys.map((k) => ({ id: k.id, publicKey: k.public_key })),
      pairedDeviceIds: devices.map((d) => d.device_id),
    };
  }

  async getDeviceOwner(deviceId: string) {
    const [d] = await this.sql<{ user_id: string; name: string }[]>`
      select user_id, name from public.devices where id = ${deviceId} and revoked_at is null`;
    return d ? { userId: d.user_id, name: d.name } : null;
  }

  async upsertPushSubscription(s: NewPushSubscription, now: Date) {
    await this.sql`
      insert into public.push_subscriptions (user_id, controller_id, endpoint, p256dh, auth, categories, updated_at)
      values (${s.userId}, ${s.controllerId}, ${s.endpoint}, ${s.p256dh}, ${s.auth}, ${s.categories}, ${now})
      on conflict (endpoint) do update
        set user_id = excluded.user_id, controller_id = excluded.controller_id,
            p256dh = excluded.p256dh, auth = excluded.auth, categories = excluded.categories,
            updated_at = excluded.updated_at, failure_count = 0`;
  }

  async deletePushSubscription(userId: string, endpoint: string) {
    const rows = await this.sql`
      delete from public.push_subscriptions where user_id = ${userId} and endpoint = ${endpoint}`;
    return rows.count > 0;
  }

  async listPushTargets(
    userId: string,
    category: string,
    controllerId?: string,
  ): Promise<PushTarget[]> {
    const rows =
      category === 'test'
        ? await this.sql<PushTarget[]>`
            select id, endpoint, p256dh, auth from public.push_subscriptions
             where user_id = ${userId} and controller_id = ${controllerId ?? null}`
        : await this.sql<PushTarget[]>`
            select id, endpoint, p256dh, auth from public.push_subscriptions
             where user_id = ${userId} and ${category} = any(categories)
             limit 20`;
    return rows.map((r) => ({ id: r.id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }));
  }

  async recordPushResult(id: string, result: PushResult, now: Date) {
    if (result === 'sent') {
      await this
        .sql`update public.push_subscriptions set last_success_at = ${now}, failure_count = 0 where id = ${id}`;
    } else if (result === 'gone') {
      await this.sql`delete from public.push_subscriptions where id = ${id}`;
    } else {
      await this.sql`
        with u as (update public.push_subscriptions set failure_count = failure_count + 1
                    where id = ${id} returning id, failure_count)
        delete from public.push_subscriptions p using u where p.id = u.id and u.failure_count >= 10`;
    }
  }

  async consumeRateLimit(key: string, limit: number, windowMs: number, now: Date) {
    const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
    const [row] = await this.sql<{ count: number }[]>`
      insert into public.rate_limits as r (key, window_start, count) values (${key}, ${windowStart}, 1)
      on conflict (key) do update
        set count = case when r.window_start = excluded.window_start then r.count + 1 else 1 end,
            window_start = excluded.window_start
      returning count`;
    return row!.count <= limit;
  }

  async recordSecurityEvent(e: SecurityEvent) {
    await this.sql`
      insert into public.security_events (user_id, device_id, event_type, severity, sanitized_metadata)
      values (${e.userId}, ${e.deviceId}, ${e.eventType}, ${e.severity}, ${this.sql.json(e.metadata ?? {})})`;
  }

  async recordCommandAudit(r: CommandAuditRow) {
    const meta = r.errorCode ? { errorCode: r.errorCode.slice(0, 64) } : {};
    await this.sql`
      insert into public.command_audit
        (command_id, device_id, controller_id, command_type, risk_level, status, created_at, completed_at, sanitized_metadata)
      values (${r.commandId}, ${r.deviceId}, ${r.controllerId}, ${r.type}, ${r.risk}, ${r.status},
              ${r.createdAt}, ${r.completedAt}, ${this.sql.json(meta)})
      on conflict (command_id) do nothing`;
  }

  async listCommandAudit(deviceId: string, limit: number): Promise<ActivityItem[]> {
    const rows = await this.sql<
      {
        command_id: string;
        command_type: string;
        status: string;
        risk_level: string;
        created_at: Date;
        completed_at: Date | null;
        sanitized_metadata: { errorCode?: string };
        controller_name: string | null;
      }[]
    >`
      select a.command_id, a.command_type, a.status, a.risk_level, a.created_at, a.completed_at,
             a.sanitized_metadata, c.name as controller_name
        from public.command_audit a
        left join public.controllers c on c.id = a.controller_id
       where a.device_id = ${deviceId}
       order by a.created_at desc
       limit ${limit}`;
    return rows.map((r) => ({
      commandId: r.command_id,
      type: r.command_type,
      status: r.status,
      risk: r.risk_level,
      createdAt: r.created_at.toISOString(),
      completedAt: r.completed_at?.toISOString() ?? null,
      errorCode: r.sanitized_metadata?.errorCode ?? null,
      controllerName: r.controller_name,
    }));
  }

  async end() {
    await this.sql.end({ timeout: 5 });
  }
}
