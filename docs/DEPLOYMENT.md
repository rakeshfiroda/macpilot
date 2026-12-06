# Deployment (web app + API)

Everything here is free-tier compatible for personal use. You need three accounts:
Supabase (auth + Postgres), Ably (realtime relay) and Vercel (web app + API).
No secrets ever go into the repository, the Mac app, or the browser.

## 1. Supabase
1. Create a project. Note the **Project URL** and the **anon (publishable) key**.
2. **Auth → Sign In / Providers → Email**: enable email sign-in and turn on "Confirm email".
   Supabase only allows editing email templates with **custom SMTP** (Auth → Emails → SMTP
   Settings); its built-in sender is also limited to a few emails per hour. For personal use a
   Gmail app password works: host `smtp.gmail.com`, port `465`, username = your Gmail address,
   password = an app password (needs 2-Step Verification). Then add the one-time code to **both**
   templates, **Confirm signup** (used for the first sign-in, which creates the account) and
   **Magic Link** (later sign-ins), e.g. `<p>Your MacPilot code: <strong>{{ .Token }}</strong></p>`.
   MacPilot signs in with the code, not the link, because a link would open Safari instead of
   the installed app.
3. **Settings → JWT Keys**: use **asymmetric JWT signing keys** (ES256/RS256). The API
   verifies sessions against `<project-url>/auth/v1/.well-known/jwks.json`, so it needs no
   Supabase secret. Legacy HS256-only projects are not supported.
4. Apply the migrations in `supabase/migrations/` in order (SQL editor, or `supabase db push`).
5. **Connect → Transaction pooler**: copy the connection string (port 6543). This is
   `NUXT_DATABASE_URL`. It is a privileged credential, so keep it server-side only.
6. Optional: schedule `select public.purge_expired();` daily (Database → Cron).

## 2. Ably
1. Create an app. Create an API key restricted to the resource `device:*` with the
   capabilities **publish, subscribe, presence, history**. The server issues
   TokenRequests that are a subset of this, scoped to one device per channel set.
2. The key (`appId.keyId:secret`) is `NUXT_ABLY_API_KEY` and stays server-only.

## 3. Vercel
1. Import the GitHub repository. Set **Root Directory** to `apps/web`; Vercel detects Nuxt.
   Install command: `pnpm install`; build command: `pnpm build` (defaults).
   The framework and the build command (`NITRO_PRESET=vercel pnpm build`, so every build,
   including a manual Redeploy, writes `.vercel/output`) are pinned in `apps/web/vercel.json`. Keep the Root Directory at `apps/web`
   and leave the Output Directory override off, or Vercel looks for a `dist` folder and fails
   with `STATIC_BUILD_NO_OUT_DIR`.
2. Environment variables (Production and Preview):

| Name | Example | Exposure |
|---|---|---|
| `NUXT_PUBLIC_SUPABASE_URL` | `https://abcd.supabase.co` | public |
| `NUXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJ…` / `sb_publishable_…` | public |
| `NUXT_PUBLIC_APP_URL` | `https://macpilot.vercel.app` | public |
| `NUXT_DATABASE_URL` | pooler URL from step 1.5 | **server only** |
| `NUXT_ABLY_API_KEY` | key from step 2 | **server only** |
| `NUXT_PUBLIC_VAPID_PUBLIC_KEY` | public key from `npx web-push generate-vapid-keys` | public |
| `NUXT_VAPID_PRIVATE_KEY` | private key from the same command | **server only** |

   Notifications (optional): generate the VAPID pair once on your own computer with
   `npx web-push generate-vapid-keys` and paste the two values into Vercel. The public key goes
   to phones when they subscribe; the private key signs every push and must never leave the
   server environment. Changing the pair later makes every phone turn notifications on again.
   Without them, the Notifications screen says "Not set up on the server" and nothing else changes.
   Also apply `supabase/migrations/20261206000000_push_subscriptions.sql` in the SQL editor.

3. Deploy, then check `https://<your-app>/api/v1/health` returns `{"status":"ok"}`.
   If a variable is missing, API routes answer `503 SERVICE_UNAVAILABLE` and the server log
   names the missing variable.

## 4. Phone
Open the site in Safari → Share → **Add to Home Screen**, then sign in from the home-screen
app. iOS keeps home-screen app storage separate from Safari, so pairing done in Safari does not
carry over to the installed app.

## Limits to keep in mind
Free-tier quotas (Ably messages/connections, Supabase database size and inactivity pausing,
Vercel function invocations) change over time. Check the current values on each provider's
pricing page. MacPilot sends no telemetry through Ably and writes nothing to Postgres per command
except audit rows for moderate/high-risk commands.
