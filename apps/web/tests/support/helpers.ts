import postgres from 'postgres';
import { exportPublicKey, toBase64Url } from '@macpilot/protocol';
import { PgStore } from '../../server/infrastructure/pgStore';
import type { Clock } from '../../server/application/ports';

export function testStore() {
  const sql = postgres(process.env.TEST_DATABASE_URL!, {
    prepare: false,
    max: 2,
    onnotice: () => {},
  });
  return { sql, store: new PgStore(sql) };
}

export class TestClock implements Clock {
  constructor(public t = Date.parse('2026-12-03T12:00:00Z')) {}
  now() {
    return new Date(this.t);
  }
  advance(ms: number) {
    this.t += ms;
  }
}

export async function newUser(sql: postgres.Sql, email = `${crypto.randomUUID()}@example.test`) {
  const id = crypto.randomUUID();
  await sql`insert into auth.users (id, email) values (${id}, ${email})`;
  return id;
}

export async function newKeyPair() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
    'verify',
  ]);
  return { ...kp, publicKeyB64: await exportPublicKey(kp.publicKey) };
}

export async function signText(key: CryptoKey, text: string) {
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(text),
  );
  return toBase64Url(new Uint8Array(sig));
}
