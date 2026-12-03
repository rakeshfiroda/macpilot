# ADR 0002: Command authentication and pairing

## Decision
- Each controller (phone/browser) owns an ECDSA P-256 key pair generated with WebCrypto as
  **non-extractable** and stored in IndexedDB. Each Mac owns a P-256 key in the Secure Enclave
  (falling back to a Keychain key on Macs without one).
- Every command is a `CommandEnvelope` serialized once to JSON; the controller signs **those exact bytes**
  (ES256, raw r||s). The wire message is `{alg, envelope: <string>, signature}`. The receiver verifies
  before parsing, which removes any need for cross-language JSON canonicalization.
- The Mac runs the ordered checks in `packages/protocol/src/verify.ts` (mirrored in Swift): schema → trusted
  key lookup (local trust store) → signature → device id → protocol version → known command → payload size →
  payload schema → TTL bounds → not-before → expiry → replay (commandId and nonce, persisted in SQLite until
  expiry). The replay record is written last so rejected messages can't burn nonces.
- **The Mac's local trust store is authoritative.** A controller is trusted only after the user approves it in
  the Mac app during pairing, after comparing a key fingerprint shown on both screens. A compromised cloud
  account or database can't add a trusted controller on its own.

## Device enrollment (linking a Mac to an account)
Device-code flow: the Mac generates its key and calls `POST /api/v1/devices/enroll` with its public key. It
gets a short user code and a poll secret. The signed-in user enters the code (or scans the QR) on the web;
the Mac polls with a request signed by its key and receives its `deviceId`. No long-lived bearer secret is
ever stored on the Mac; later API calls (e.g. realtime token) are authenticated by signing
`METHOD\nPATH\nTIMESTAMP\nSHA256(body)` with the device key (±60 s window).

## Controller pairing
1. Mac (signed request) → `POST /api/v1/pairing/challenge` → server stores SHA-256(challenge), 2 min TTL.
2. Mac shows a QR code with `{deviceId, challenge}`. It holds no long-lived secret.
3. The phone (signed-in, same account) → `POST /api/v1/pairing/claim` with the challenge, its name and its
   public key. Bad attempts are counted and rate-limited, and the challenge becomes single-use.
4. Both screens show the same fingerprint (first 6 bytes of SHA-256(public key), grouped). The user approves on the Mac.
5. Mac stores the controller key locally, then (signed) → `POST /api/v1/pairing/approve`; server writes
   `controllers`, `device_keys`, `device_pairings`.

## Consequences
- Revocation must happen on the Mac (immediate, offline-capable) and in the cloud (stops token issuance).
- Payloads are visible to Ably and to anyone with access to the realtime account: **not E2E encrypted**.
  Encrypting payloads to the device key is a possible later step and would need its own review.
- A compromised web deployment could ship JS that uses the non-extractable key to sign commands. Signing
  protects against cloud/transport tampering and replay, not against a malicious first-party web app.
