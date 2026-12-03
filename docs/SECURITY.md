# Security overview

Trust boundaries: (1) phone browser, (2) Vercel/Nitro, (3) Supabase, (4) Ably, (5) Mac agent,
(6) Chrome extension + native host. Only (5) can act on the Mac, and it trusts only keys it approved locally.

| Threat | Mitigation |
|---|---|
| Stolen session token | Token alone can't sign commands; needs the non-extractable controller key on that browser |
| Stolen phone (unlocked) | Revoke the controller on the Mac (works offline) or on the web; high-risk commands need confirmation |
| Compromised Ably/Supabase account | Can't forge signatures or add trusted controllers; can drop/delay messages (DoS) and read payloads |
| Replay | commandId + nonce store, ≤60 s TTL, expiry checks, persisted across restarts |
| Malicious payload | JSON Schema per command, size caps, closed allowlist, no shell |
| Cross-account data access | RLS + automated tests (`scripts/test-db.sh`) |
| Channel abuse | Ably tokens scoped per device and role (`capabilityFor`) and short-lived |
| XSS on dashboard | Strict CSP (precompiled validators, no eval), no third-party scripts |
| Local IPC impersonation | Native messaging host checks the extension origin; host ↔ agent authenticated (Phase 3) |

**Not end-to-end encrypted.** Command integrity is end to end (signatures); confidentiality relies on TLS.
See ADR 0002 for details and the open items.
