import { readFileSync, readdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { SignJWT, importJWK } from 'jose';
import { signedRequestMessage } from '../../server/domain/signedRequest';
import { newKeyPair, newUser, signText } from '../support/helpers';

const sql = () => postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });

async function jwt(userId: string) {
  const key = await importJWK(
    JSON.parse(readFileSync(process.env.TEST_JWT_KEY_FILE!, 'utf8')),
    'ES256',
  );
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject(userId)
    .setAudience('authenticated')
    .setIssuer(process.env.TEST_JWT_ISSUER!)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key);
}

/** Stand-in for Supabase Auth's email-code endpoints (only these are mocked). */
async function mockSupabaseAuth(page: Page, userId: string, email: string) {
  const base = process.env.TEST_SUPABASE_URL!;
  await page.route(`${base}/auth/v1/otp`, (r) => r.fulfill({ json: {} }));
  await page.route(`${base}/auth/v1/verify`, async (r) => {
    const body = r.request().postDataJSON();
    if (body.token !== '123456' && body.token !== '12345678')
      return r.fulfill({ status: 403, json: { msg: 'Token has expired or is invalid' } });
    r.fulfill({
      json: {
        access_token: await jwt(userId),
        refresh_token: 'test-refresh',
        expires_in: 600,
        user: { id: userId, email },
      },
    });
  });
}

async function signIn(page: Page, userId: string, email: string) {
  await mockSupabaseAuth(page, userId, email);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  // Digit boxes over one real input: filling it (like a paste or autofill) signs in by itself.
  await page.getByLabel('Email code').fill('123456');
  await expect(page.getByRole('heading', { name: 'My Macs' })).toBeVisible();
}

/** Acts as the Mac agent through the real API. */
async function macCall(
  method: string,
  path: string,
  key: CryptoKey,
  body?: unknown,
  deviceId?: string,
) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const ts = Date.now();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-macpilot-timestamp': String(ts),
    'x-macpilot-signature': await signText(key, await signedRequestMessage(method, path, ts, raw)),
  };
  if (deviceId) headers['x-macpilot-device-id'] = deviceId;
  const res = await fetch(`http://127.0.0.1:${process.env.TEST_SERVER_PORT}${path}`, {
    method,
    headers,
    body: method === 'GET' ? undefined : raw,
  });
  return res.json() as Promise<any>;
}

test('sign-in page: validation and wrong code', async ({ page }) => {
  const db = sql();
  const userId = await newUser(db);
  await db.end();
  await mockSupabaseAuth(page, userId, 'a@example.test');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'valid email' })).toBeVisible();
  await page.getByLabel('Email').fill('a@example.test');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Resend in 0:\d\d/ })).toBeDisabled();
  await page.getByLabel('Email code').fill('000000');
  await expect(page.getByText('Token has expired or is invalid')).toBeVisible();

  // Projects can send 8-digit codes: typing doesn't stop or submit at 6, boxes are added.
  await page.getByLabel('Email code').pressSequentially('12345678');
  await expect(page.getByLabel('Email code')).toHaveValue('12345678');
  await page.screenshot({ path: 'test-results/login-8-digits.png' });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'My Macs' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('mp:otp-len'))).toBe('8');
});

test.describe('a screen that cannot load', () => {
  // Requests from a service worker skip page.route; block the worker so the test sees them.
  test.use({ serviceWorkers: 'block' });
  test('shows the error with Reload instead of loading forever', async ({ page }) => {
    const db = sql();
    const email = `${crypto.randomUUID()}@example.test`;
    const userId = await newUser(db, email);
    await db.end();
    await signIn(page, userId, email);
    // The device screen's code file can no longer be downloaded (as when a cached copy of the
    // app asks for a file the server no longer has).
    const chunk = readdirSync('.output/public/_nuxt').find(
      (f) =>
        f.endsWith('.js') &&
        readFileSync(`.output/public/_nuxt/${f}`, 'utf8').includes(
          'This phone is not paired with this Mac yet',
        ),
    );
    expect(chunk).toBeTruthy();
    await page.route(`**/_nuxt/${chunk}`, (r) => r.abort());
    const target = '/devices/00000000-0000-4000-8000-000000000000';
    await page.goto(target);
    const notice = page.getByRole('alertdialog');
    await expect(notice).toBeVisible({ timeout: 15_000 });
    await expect(notice.getByRole('heading')).toHaveText(/didn't load|taking too long/);
    await expect(notice.getByRole('button', { name: 'Reload' })).toBeVisible();
    // The step log can be shown and copied from the notice; it records the screen itself.
    await notice.getByRole('button', { name: 'Show step log' }).click();
    await expect(notice.getByTestId('step-log')).toContainText(/notice:|error screen:/);
    await page.screenshot({ path: 'test-results/load-error.png' });
    await notice.getByRole('button', { name: 'Hide step log' }).click();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await notice.getByRole('button', { name: 'Reload' }).click();
    await expect(page).toHaveURL(new RegExp(target));
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
});

test('link a Mac, pair this phone, open controls (offline realtime)', async ({ page }) => {
  test.setTimeout(90_000); // the longest flow: pairing plus every screen
  const db = sql();
  const email = `${crypto.randomUUID()}@example.test`;
  const userId = await newUser(db, email);
  await db.end();
  await signIn(page, userId, email);
  await expect(page.getByText('No Mac linked yet')).toBeVisible();
  await page.screenshot({ path: 'test-results/01-empty.png' });

  // The Mac starts enrollment and shows a code; the user enters it on the phone.
  const mac = await newKeyPair();
  const start = await macCall('POST', '/api/v1/devices/enroll', mac.privateKey, {
    publicKey: mac.publicKeyB64,
    name: 'Studio MacBook Air',
    architecture: 'arm64',
  });
  await page.getByRole('link', { name: 'Link another Mac' }).click();
  await page.getByLabel('Code from your Mac').fill(start.userCode.toLowerCase());
  await page.getByRole('button', { name: 'Link Mac' }).click();
  await expect(page.getByText('is linked to your account')).toBeVisible();
  const poll = await macCall('POST', '/api/v1/devices/enroll/poll', mac.privateKey, {
    enrollmentId: start.enrollmentId,
    pollSecret: start.pollSecret,
  });
  expect(poll.status).toBe('approved');
  const deviceId = poll.deviceId as string;

  // The Mac shows a pairing code; the phone claims it and shows the fingerprint.
  const ch = await macCall(
    'POST',
    '/api/v1/pairing/challenge',
    mac.privateKey,
    undefined,
    deviceId,
  );
  await page.getByRole('button', { name: 'Pair this phone' }).click();
  await page.getByLabel('Pairing code').fill(ch.code);
  await page.getByRole('button', { name: 'Continue' }).click();
  const fp = page.getByTestId('fingerprint');
  await expect(fp).toHaveText(/^\w{4}-\w{4}-\w{4}$/);
  await page.screenshot({ path: 'test-results/02-fingerprint.png' });

  // The Mac sees the same fingerprint, then approves.
  const seen = await macCall(
    'GET',
    `/api/v1/pairing/${ch.challengeId}/device`,
    mac.privateKey,
    undefined,
    deviceId,
  );
  expect(seen.controller.fingerprint).toBe(await fp.textContent());
  expect(seen.controller.name).toBe('iPhone');
  await macCall(
    'POST',
    `/api/v1/pairing/${ch.challengeId}/resolve`,
    mac.privateKey,
    { approve: true },
    deviceId,
  );
  await expect(page.getByText('Paired with')).toBeVisible({ timeout: 10_000 });

  // The private key in IndexedDB is a non-extractable CryptoKey.
  const extractable = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('macpilot');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all: any[] = await new Promise((res) => {
      const r = db.transaction('identity').objectStore('identity').getAll();
      r.onsuccess = () => res(r.result);
    });
    return all.map((x) => ({ extractable: x.privateKey.extractable, type: x.privateKey.type }));
  });
  expect(extractable).toEqual([{ extractable: false, type: 'private' }]);

  // Controls: realtime cannot reach Ably in this test environment, so the UI must
  // show that it is not connected and keep controls disabled (no fake success).
  await page.route('**://*.ably.io/**', (r) => r.abort());
  await page.route('**://*.ably-realtime.com/**', (r) => r.abort());
  await page.route('**://*.ably.net/**', (r) => r.abort());
  await page.getByRole('button', { name: 'Open controls' }).click();
  await expect(page.getByRole('heading', { name: 'Studio MacBook Air' })).toBeVisible();
  await expect(page.getByTestId('volume-slider')).toBeDisabled();
  await expect(page.getByRole('button', { name: /Mute Mac|Unmute Mac/ })).toBeDisabled();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Connecting|No connection|Cannot connect/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByTestId('volume-label')).toHaveText('–');
  // Mic mute: a tile in the Mac section (and the card's button), disabled until the Mac answers.
  const micButtons = page.getByRole('button', { name: 'Mute microphone' });
  await expect(micButtons).toHaveCount(2);
  for (const b of await micButtons.all()) await expect(b).toBeDisabled();
  // Dark Mode tile: present and disabled until the Mac reports its appearance.
  await expect(page.getByTestId('tile-appearance')).toBeVisible();
  await expect(page.getByTestId('tile-appearance')).toBeDisabled();
  // Display Off and Screen On (the Mac hasn't said whether its screen is off: both tiles).
  await expect(page.getByTestId('tile-screen')).toContainText('Display Off');
  await expect(page.getByTestId('tile-screen-on')).toContainText('Screen On');
  await expect(page.getByTestId('tile-screen-on')).toBeDisabled();
  await page.screenshot({ path: 'test-results/03-controls-offline.png' });

  // Dashboard: widgets can be hidden and the layout is kept after a reload.
  await expect(page.getByRole('heading', { name: 'Favorites' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sound' })).toBeVisible();
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('switch', { name: 'Show Sound' }).click();
  // Reorder with the grip from the keyboard (the same handle drags on touch).
  await page.getByRole('button', { name: /^Reorder Mac Actions/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('button', { name: /^Reorder Mac Actions/ })).toBeFocused();
  await page.screenshot({ path: 'test-results/05-customize.png' });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Sound' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Favorites' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sound' })).toHaveCount(0);

  // Settings: appearance applies at once and survives a reload.
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('This Mac')).toBeVisible();
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveClass(/light/);
  await page.screenshot({ path: 'test-results/06-settings-light.png' });
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/light/);
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  // Command history is reachable from Settings.
  await page.getByRole('link', { name: /^Activity/ }).click();
  await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
  await expect(page.getByText('Actions you send to this Mac')).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).first().click();

  // Connection details open from Settings, with no invented numbers before any answer.
  await page.getByRole('link', { name: /^Status/ }).click();
  await expect(page.getByRole('heading', { name: 'How fast your Mac answers' })).toBeVisible();
  await expect(page.getByText('Send a few commands to measure it')).toBeVisible();
  await page.screenshot({ path: 'test-results/07-connection.png' });

  // Apps: Open / All apps switch.
  await page.getByRole('link', { name: 'Apps' }).click();
  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
  await page.getByRole('radio', { name: 'All apps' }).click();
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.getByRole('radio', { name: 'Open' }).click();

  // Monitor › CPU detail and Power.
  await page.getByRole('link', { name: 'Monitor' }).click();
  await page.getByRole('link', { name: 'CPU details' }).click();
  await expect(page.getByRole('img', { name: /CPU and memory usage/ })).toBeVisible();
  await page.getByRole('link', { name: 'Monitor' }).first().click();
  await page.getByRole('link', { name: 'Battery and power' }).click();
  await expect(page.getByRole('heading', { name: 'Remote Access Mode' })).toBeVisible();

  // Scenes and clipboard widgets render (disabled while the Mac is offline), and the
  // automation pages open: scene editor with the step picker, schedule editor.
  await page.goto(`/devices/${deviceId}`);
  await expect(page.getByRole('heading', { name: 'Scenes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Clipboard' })).toBeVisible();
  // Scenes are pinned first on Control, as a row of one-tap buttons with "Create a scene".
  const firstWidget = page.locator('main [aria-labelledby]').first();
  await expect(firstWidget).toHaveAttribute('aria-labelledby', 'scenes-title');
  await expect(page.getByRole('link', { name: /Create a scene/ })).toBeVisible();
  // Game Mode is offered as a one-tap setup, unusable until the Mac is online.
  await expect(page.getByTestId('add-game-mode')).toBeVisible();
  await expect(page.getByTestId('add-game-mode')).toBeDisabled();
  // Clipboard: both "From your Mac" buttons are there and say why they can't be used now.
  await expect(page.getByTestId('clip-get')).toContainText('Mac offline');
  await expect(page.getByTestId('clip-history')).toContainText('History');
  await page.getByRole('heading', { name: 'Clipboard' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/09-clipboard-offline.png' });
  // Customize shows Scenes pinned above the reorderable list.
  await page.getByRole('button', { name: 'Customize' }).click();
  await expect(page.getByTestId('customize-scenes')).toContainText('Always at the top');
  await expect(page.getByRole('button', { name: /^Reorder Scenes/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto(`/devices/${deviceId}/settings`);
  await page.getByRole('link', { name: /Scenes and schedules/ }).click();
  await expect(page.getByRole('heading', { name: 'Automations' })).toBeVisible();
  await page.getByRole('radio', { name: 'Schedules' }).click();
  await expect(page.getByText('No schedules yet')).toBeVisible();
  await page.goto(`/devices/${deviceId}/scene`);
  await page.getByRole('button', { name: 'Good Night' }).click();
  await expect(page.getByText('Pause music')).toBeVisible();
  await expect(page.getByText(/puts the Mac to sleep/)).toBeVisible();
  await page.getByRole('button', { name: /Add step/ }).click();
  await expect(page.getByRole('dialog', { name: 'Add step' })).toBeVisible();
  await page.keyboard.press('Escape');
  // The Game Mode template lists the user's apps by name.
  await page.goto(`/devices/${deviceId}/scene`);
  await page.getByRole('button', { name: 'Game Mode', exact: true }).click();
  await expect(page.getByText('Quit Google Chrome')).toBeVisible();
  await expect(page.getByText('Open Steam')).toBeVisible();

  await page.goto(`/devices/${deviceId}/schedule`);
  await expect(page.getByRole('heading', { name: 'New Schedule' })).toBeVisible();

  // Damaged scenes data saved on this phone never stops the Mac screen from opening.
  await page.evaluate(
    ([u, d]) =>
      localStorage.setItem(
        `mp:u:${u}:${d}:automation`,
        JSON.stringify({ revision: 'x', scenes: 5 }),
      ),
    [userId, deviceId],
  );
  await page.goto(`/devices/${deviceId}`);
  await expect(page.getByRole('heading', { name: 'Scenes' })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // A favorite app while the Mac is offline: its icon waits instead of freezing the page.
  await page.evaluate(
    ([u, d]) => {
      const k = `mp:u:${u}:${d}:prefs`;
      const p = JSON.parse(localStorage.getItem(k) ?? '{}');
      p.favoriteApps = [{ bundleId: 'com.apple.Safari', name: 'Safari' }];
      localStorage.setItem(k, JSON.stringify(p));
    },
    [userId, deviceId],
  );
  await page.goto(`/devices/${deviceId}`);
  await expect(page.getByRole('button', { name: 'Open Safari' })).toBeVisible();

  // Music from the last known state (Mac offline): the player opens, the moon button opens the
  // sleep timer, and every choice waits for the Mac.
  await page.evaluate(
    ([u, d]) =>
      localStorage.setItem(
        `mp:u:${u}:${d}:state`,
        JSON.stringify({
          savedAt: Date.now(),
          state: {
            browser: { chromeRunning: true, extensionConnected: true },
            media: {
              session: {
                status: 'ready',
                title: 'Yellow',
                artist: 'Coldplay',
                playing: false,
                positionSeconds: 10,
                durationSeconds: 266,
              },
            },
          },
        }),
      ),
    [userId, deviceId],
  );
  await page.goto(`/devices/${deviceId}/media`);
  await page.getByRole('button', { name: /Now playing: Yellow/ }).click();
  await page.getByTestId('sleep-button').click();
  await expect(page.getByRole('heading', { name: 'Sleep timer' })).toBeVisible();
  await expect(page.getByRole('button', { name: '15 minutes' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'End of this song' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('mp:diag') ?? ''), { timeout: 5000 })
    .toContain('device: +600 ms');

  // The on-phone step log records the Mac screen's steps, without ids, and /diag shows it.
  await page.goto('/diag');
  await expect(page.getByTestId('step-log')).toContainText('worker log');
  await expect(page.getByTestId('step-log')).toContainText('activated');
  const diag = await page.getByTestId('step-log').textContent();
  expect(diag).toContain('device: shown');
  expect(diag).toContain('/devices/:id');
  expect(diag).not.toContain(deviceId);

  // If the Mac screen froze the page last time, the next start opens the step log instead.
  await page.evaluate(
    (d) => localStorage.setItem('mp:diag:guard', JSON.stringify({ path: `/devices/${d}`, t: 1 })),
    deviceId,
  );
  await page.goto(`/devices/${deviceId}`);
  await expect(page).toHaveURL(/\/diag\?stopped=/);
  await expect(page.getByTestId('stopped-notice')).toBeVisible();
  await expect(page.getByTestId('step-log')).toContainText('/devices/:id stopped the page');
  // Try again builds the screen one card at a time and notes each, then starts live.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(new RegExp(`/devices/${deviceId}\\?steps=1$`));
  await expect(page.getByRole('heading', { name: 'Clipboard' })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('mp:diag') ?? ''))
    .toContain('steps: live start');
  const steps = await page.evaluate(() => localStorage.getItem('mp:diag') ?? '');
  for (const t of ['steps: on', 'steps: header ok', 'steps: adding Scenes', 'steps: Scenes ok'])
    expect(steps).toContain(t);

  // No screen scrolls sideways on a phone.
  for (const tab of [
    '',
    '/media',
    '/apps',
    '/monitor',
    '/cpu',
    '/power',
    '/settings',
    '/connection',
    '/notifications',
    '/activity',
    '/automations',
    '/scene',
    '/schedule',
  ]) {
    await page.goto(`/devices/${deviceId}${tab}`);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow on ${tab || '/'}`).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `test-results/tab${tab.replace('/', '-') || '-control'}.png`,
      fullPage: true,
    });
  }

  // Schedules: "In 5 min" fills a one-off date and time (rounded up to the minute).
  await page.goto(`/devices/${deviceId}/schedule`);
  await page.getByRole('button', { name: 'In 5 min' }).click();
  await expect(page.getByRole('button', { name: 'In 5 min' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#sch-date')).not.toHaveValue('');
  const at = await page.locator('#sch-time').inputValue();
  const mins = (h: number, m: number) => h * 60 + m;
  const nowD = new Date();
  const [hh, mm] = at.split(':').map(Number) as [number, number];
  const diff = (mins(hh, mm) - mins(nowD.getHours(), nowD.getMinutes()) + 1440) % 1440;
  expect(diff).toBeGreaterThanOrEqual(5);
  expect(diff).toBeLessThanOrEqual(6);

  // Notifications: Safari on an iPhone (not from the Home Screen) is told to add it first, and
  // the switch is off limits until then.
  await page.goto(`/devices/${deviceId}/settings`);
  await page.getByRole('link', { name: /Notifications/ }).click();
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByText('Open MacPilot from your Home Screen')).toBeVisible();
  await expect(page.getByRole('switch', { name: /Notifications/ })).toBeDisabled();

  // From the Home Screen it turns on: permission, a subscription (faked here: headless Chromium
  // can't reach a real push service), then a request signed with this phone's key.
  await page.context().grantPermissions(['notifications']);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    let sub: any = null;
    const make = () => ({
      endpoint: 'https://web.push.apple.com/QH-e2e-test',
      toJSON: () => ({
        endpoint: 'https://web.push.apple.com/QH-e2e-test',
        keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) },
      }),
      unsubscribe: async () => ((sub = null), true),
    });
    PushManager.prototype.getSubscription = async () => sub;
    PushManager.prototype.subscribe = async () => (sub = make());
  });
  const registered: any[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/push/subscriptions'))
      registered.push({
        method: r.method(),
        body: r.postDataJSON(),
        signed: Boolean(r.headers()['x-macpilot-signature']),
      });
  });
  await page.reload();
  const pushSwitch = page.getByRole('switch', { name: /Notifications/ });
  await pushSwitch.click();
  await expect(pushSwitch).toHaveAttribute('aria-checked', 'true');
  expect(registered[0]).toMatchObject({
    method: 'POST',
    signed: true,
    body: { categories: ['automations', 'battery', 'security'] },
  });
  await page.getByRole('switch', { name: /Battery & Mac health/ }).click();
  await expect(page.getByRole('switch', { name: /Battery & Mac health/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  expect(registered.at(-1).body.categories).toEqual(['automations', 'security']);
  await page.screenshot({ path: 'test-results/notifications-on.png', fullPage: true });
  await pushSwitch.click();
  await expect(pushSwitch).toHaveAttribute('aria-checked', 'false');
  expect(registered.at(-1)).toMatchObject({
    method: 'DELETE',
    body: { endpoint: 'https://web.push.apple.com/QH-e2e-test' },
  });

  // Losing the network shows an app-wide notice.
  await page.context().setOffline(true);
  await expect(page.getByText('No internet connection')).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText('No internet connection')).toHaveCount(0);
  await page.goto(`/devices/${deviceId}`);

  // Home shows the paired Mac.
  await page.getByRole('link', { name: /My Macs/ }).click();
  await expect(page.getByText('Studio MacBook Air')).toBeVisible();
  await page.screenshot({ path: 'test-results/04-home.png' });
});

test('security headers on the app shell', async ({ request }) => {
  const r = await request.get('/');
  const csp = r.headers()['content-security-policy']!;
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain(process.env.TEST_SUPABASE_URL!);
  expect(csp).not.toContain('unsafe-eval');
  // Inline scripts are allowed only by their hash, never wholesale.
  const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src'))!;
  expect(scriptSrc).not.toContain('unsafe-inline');
  expect(scriptSrc).toMatch(/'sha256-[A-Za-z0-9+/=]+'/);
  expect(r.headers()['x-frame-options']).toBe('DENY');
  // Never reused from a browser cache: an old copy points at build files that no longer exist.
  expect(r.headers()['cache-control']).toContain('no-store');
  const deep = await request.get('/devices/00000000-0000-4000-8000-000000000000');
  expect(deep.headers()['cache-control']).toContain('no-store');
});

test('no script is blocked by the security policy, and the theme applies before paint', async ({
  page,
}) => {
  const blocked: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
  });
  page.on('pageerror', (e) => blocked.push(e.message));
  await page.addInitScript(() => localStorage.setItem('mp:appearance', 'light'));
  for (const path of ['/login', '/', '/diag']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  await expect(page.getByRole('heading').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.className)).toContain('light');
  expect(blocked).toEqual([]);
});

test('repair page removes the service worker and its caches, then opens the app', async ({
  page,
}) => {
  await page.goto('/login');
  await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  const before = await page.evaluate(async () => (await caches.keys()).length);
  expect(before).toBeGreaterThan(0);
  const r = await page.request.get('/reset');
  expect(r.headers()['cache-control']).toContain('no-store');
  expect(await r.text()).toContain('unregister()');
  expect(r.headers()['set-cookie']).toMatch(/__vdpl=;.*Max-Age=0/);
  await page.goto('/reset');
  await expect(page.getByRole('heading', { name: 'Repairing MacPilot…' })).toBeVisible();
  await page.waitForURL(/\/login/);
});

test('service worker: served fresh, registers, and never caches the API', async ({
  page,
  request,
}) => {
  const r = await request.get('/sw.js');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('javascript');
  expect(r.headers()['cache-control']).toContain('no-cache');
  const src = await r.text();
  expect(src).toContain("url.pathname.startsWith('/api/')");
  // Pages always come from the network, and a missing build file reloads the stale page.
  expect(src).toContain("cache: 'no-store'");
  expect(src).toContain('res.status === 404');
  expect(src).toContain('MP_PING');
  // Web Push: shows the server's notification and opens only same-origin paths.
  expect(src).toContain("addEventListener('push'");
  expect(src).toContain("addEventListener('notificationclick'");
  expect(src).toContain('sameOriginPath');

  await page.goto('/login');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toMatch(/\/$/);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const k of await caches.keys())
      for (const req of await (await caches.open(k)).keys()) urls.push(new URL(req.url).pathname);
    return urls;
  });
  expect(cached).toContain('/');
  expect(cached.some((u) => u.startsWith('/_nuxt/'))).toBe(true);
  expect(cached.some((u) => u.startsWith('/api/'))).toBe(false);
});

test('pull-to-refresh is not switched off', async ({ page }) => {
  await page.goto('/login');
  const y = await page.evaluate(
    () => getComputedStyle(document.documentElement).overscrollBehaviorY,
  );
  expect(y).toBe('auto');
});

test('app version: shows the running build, offers an update when a newer one is live', async ({
  page,
  request,
}) => {
  const live = await (await request.get('/api/v1/version')).json();
  expect(live.sha).toMatch(/\S/);
  expect(Date.parse(live.time)).not.toBeNaN();

  const db = sql();
  const email = `${crypto.randomUUID()}@example.test`;
  const userId = await newUser(db, email);
  await db.end();
  await signIn(page, userId, email);
  await page.goto('/');
  const card = page.getByTestId('app-version');
  const header = page.getByTestId('update-button');
  await expect(card).toContainText(`Version ${live.sha}`);
  await expect(card).toContainText('Up to date');
  // The buttons are always there, even when up to date (no banner to wait for).
  await expect(header).toBeVisible();
  await expect(card.getByRole('button', { name: 'Reload app' })).toBeVisible();
  await expect(page.getByTestId('update-dot')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/app-version-current.png' });

  // A newer build goes live: the card says so, its button reads Update, the header gets a dot.
  await page.route('**/api/v1/version*', (r) =>
    r.fulfill({ json: { sha: 'abc1234', time: '2026-12-31T10:00:00.000Z' } }),
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.reload();
  await expect(card).toContainText('Version abc1234 is ready');
  await expect(card.getByRole('button', { name: 'Update' })).toBeVisible();
  await expect(page.getByTestId('update-dot')).toBeVisible();
  await expect(page.getByText('A new version of MacPilot is ready.')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/app-version-update.png' });

  // The header button removes the saved app and reloads; the address is tidied afterwards.
  await header.click();
  await page.waitForURL((u) => u.searchParams.has('_mpv'));
  await page.waitForURL((u) => !u.searchParams.has('_mpv'));
  await expect(page.getByTestId('app-version')).toBeVisible();
});
