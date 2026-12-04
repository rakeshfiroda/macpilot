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
| @ably/pubsub-device | 3.3.0 | browser client (modular), token auth only |
| @ably/pubsub-server | 3.3.0 | server: signs TokenRequests locally |
| @supabase/supabase-js | 2.120.0 | |
| WXT | 0.21.5 | Phase 3 |
| Prettier / Turbo | 3.10.2 / 2.11.13 | |
| PostgreSQL (tests) | 16 | Supabase runs 15/17; the schema uses only portable features |

Swift side: ably-pubsub-cocoa 2.0.0 (exact), product `AblyPubSubDevice`, clients created with `PubSubDevice.createClient`. Ably rejects SDKs that do not declare a device or server side (ably-cocoa 1.x, ably-js 2.x) on accounts billed by monthly active users, with error 40168; ably-cocoa 1.x is now in maintenance mode. 2.0 needs swift-tools 6.2, i.e. Xcode 26, which needs macOS 15.6+. CI builds with Xcode 26 on macos-15 and uploads the app bundle for Macs that cannot. Sparkle is not used yet.

Mac toolchain: Xcode 26 / Swift 6.2 (required by ably-pubsub-cocoa 2.x), verified on CI's macos-15
runner with Xcode 26.3. The app still targets macOS 14. The user's Mac (macOS 14.4, Xcode 15.4) cannot
build it any more and runs the CI-built app instead. (The Xcode 15 `ablyHeaderFix` for ably-cocoa 1.x
was removed with the move to 2.0.)
