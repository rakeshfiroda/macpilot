# ADR 0001: Dependency matrix (checked 2026-12-03 against the npm registry)

| Package | Version pinned | Notes |
|---|---|---|
| Node.js | 22 LTS | container has 22.23.5 |
| pnpm | 10.28.0 | `packageManager` field |
| TypeScript | **5.9.3** | 7.0.2 (native Go compiler) is `latest`, but Vue/Nuxt type checking (vue-tsc) depends on the TS JS API, so we stay on 5.9 until vue-tsc supports TS 7. 6.0.3 is a possible later step. |
| Nuxt | 4.7.1 | |
| Vitest | 5.1.2 | |
| Ajv | 8.20.0 | standalone (precompiled) validators, no `new Function` at runtime, so strict CSP is possible |
| json-schema-to-typescript | 16.0.0 | build-time only |
| ably (JS) | 2.30.0 | browser client, token auth only |
| @supabase/supabase-js | 2.120.0 | |
| WXT | 0.21.5 | Phase 3 |
| Prettier / Turbo | 3.10.2 / 2.11.13 | |
| PostgreSQL (tests) | 16 | Supabase runs 15/17; the schema uses only portable features |

Swift-side versions (ably-cocoa, Sparkle) will be verified on the Mac build host before use.
