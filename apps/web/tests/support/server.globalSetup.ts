// Boots the BUILT Nitro server (.output) against a throwaway PostgreSQL and a local
// JWKS endpoint that stands in for Supabase Auth, for HTTP-level API tests.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
import { exportJWK, generateKeyPair } from 'jose';
import { generateVAPIDKeys } from 'web-push';
import startPostgres from './postgres.globalSetup';

export default async function setup() {
  const stopPg = startPostgres();
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' };
  const jwks = createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ keys: [jwk] }));
    } else res.writeHead(404).end();
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
  const jwksPort = (jwks.address() as { port: number }).port;

  const keyFile = join(tmpdir(), `macpilot-test-jwt-${process.pid}.json`);
  writeFileSync(keyFile, JSON.stringify(await exportJWK(privateKey)));

  const entry = resolve(here, '../../.output/server/index.mjs');
  if (!existsSync(entry)) throw new Error('Build the app first: pnpm build');
  const port = process.env.TEST_SERVER_PORT ?? String(40000 + Math.floor(Math.random() * 10000));
  // Throwaway VAPID keys so the push routes are enabled (nothing is sent in these tests).
  const vapid = generateVAPIDKeys();
  const server = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      PORT: port,
      HOST: '127.0.0.1',
      NUXT_DATABASE_URL: process.env.TEST_DATABASE_URL,
      // A syntactically valid Ably key; TokenRequests are signed locally, never sent.
      NUXT_ABLY_API_KEY: 'testapp.testkey:dGVzdC1zZWNyZXQtbm90LXJlYWw',
      NUXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${jwksPort}`,
      NUXT_PUBLIC_APP_URL: 'https://app.example.test',
      NUXT_PUBLIC_VAPID_PUBLIC_KEY: vapid.publicKey,
      NUXT_VAPID_PRIVATE_KEY: vapid.privateKey,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/api/v1/health`)).ok) break;
    } catch {}
    if (i > 100) throw new Error(`server did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  process.env.TEST_API_BASE = base;
  process.env.TEST_JWT_KEY_FILE = keyFile;
  process.env.TEST_JWT_ISSUER = `http://127.0.0.1:${jwksPort}/auth/v1`;
  process.env.TEST_SUPABASE_URL = `http://127.0.0.1:${jwksPort}`;
  return () => {
    server.kill();
    jwks.close();
    stopPg();
  };
}
