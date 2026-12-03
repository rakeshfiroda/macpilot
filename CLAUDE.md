# MacPilot: rules for working in this repo

MacPilot lets a phone (Nuxt PWA on Vercel) control a Mac (native Swift menu bar agent) over the
internet through Ably, with Supabase for auth and durable data. The Chrome extension (WXT, MV3)
talks to the agent only through Chrome Native Messaging.

## Non-negotiables (summary of the product spec, section 3)
- No Electron, no long-running Node on the Mac, no inbound ports, no root agent.
- **No arbitrary shell execution, ever.** Every remote action is a typed command in `contracts/commands/`.
- The Mac validates every command locally (signature, trust store, expiry, replay, payload schema, capability).
  Cloud authorization alone never authorizes a command.
- No secrets in source or in clients. Ably/Supabase service keys live only in Vercel server env.
- PostgreSQL is not a message queue and never stores telemetry, input events, payloads or clipboard data.
- Never mark a feature done unless it was built and tested; record results in `IMPLEMENTATION_STATUS.md`.
- Never execute sleep/restart/shutdown or destructive actions on a development machine without explicit approval.
- Never describe the system as end-to-end encrypted (see docs/SECURITY.md).

## Protocol workflow
1. Edit or add JSON in `contracts/schemas/` or `contracts/commands/<type>.json` (all policy fields required).
2. `pnpm --filter @macpilot/protocol generate`, which regenerates TS types, CSP-safe validators and
   `apps/macos/Sources/ProtocolKit/Generated/CommandCatalog.generated.swift`.
3. If verification behaviour changes, update `packages/protocol/scripts/make-fixtures.mjs` and re-run it;
   both the TS (`packages/protocol/test`) and Swift (`apps/macos/Tests`) suites consume `contracts/fixtures/`.
4. CI runs `pnpm contracts:check` and fails on stale generated code.

## Commands
- `pnpm install`, then `pnpm test`, `pnpm typecheck`, `pnpm build`
- `scripts/test-db.sh`: applies migrations to a throwaway local Postgres and runs RLS tests
- Swift (macOS only): `cd apps/macos && swift build && swift test`; app bundle: `apps/macos/scripts/build-mac-app.sh`

## Layout
`contracts/` source of truth for the protocol · `packages/protocol` generated TS + signing/verification/state sync ·
`supabase/` migrations and RLS tests · `apps/web` Nuxt PWA + Nitro API · `apps/macos` Swift agent ·
`apps/extension` WXT extension · `docs/` architecture, security, ADRs.
