# ADR 0003: Chrome and YouTube Music integration

## Decision
- Media playback happens in YouTube Music in the user's Chrome on the Mac. The phone is a remote
  control only; nothing is streamed to it.
- A WXT MV3 extension talks to the Mac agent through Chrome Native Messaging and a small bundled
  helper (`MacPilotHost`), which relays to the agent over a private Unix socket. No local network ports.
- The extension drives YouTube Music through its own page: player bar buttons, the search box, the
  media element, and Media Session metadata. It does not read cookies or call undocumented YouTube
  endpoints, and it runs only in the content script's isolated world.
- The extension ID is pinned with a manifest `key` (a public key) so the host manifest can allow
  exactly one extension.

## Service worker lifetime
The background worker keeps one native messaging port open. Chrome keeps a worker with an open
native port alive (Chrome 105+), so state reaches the phone without polling while the MacPilot app runs.
This is the documented behaviour of native messaging, not a keep-alive hack: no offscreen documents,
no periodic pings. If the worker or helper stops anyway (Chrome restarts, MacPilot quits), a
one-minute alarm and an exponential backoff reconnect it. The helper exits when Chrome closes the port.

## Consequences
- Page changes on YouTube Music can break the adapter. Selectors are versioned in one file, the page
  is reported `incompatible` after 15 s, and the popup shows which selectors are missing.
- Chrome's autoplay policy can block a start that is not preceded by a click on the Mac. The adapter
  reports `AUTOPLAY_BLOCKED` rather than guessing.
- Shuffle and player volume are not supported; the phone controls the Mac's system volume instead.
- Until a Chrome Web Store listing exists, the user loads the bundled extension unpacked from
  MacPilot › Settings › Chrome.
