---
name: macpilot-ui
description: MacPilot's UI and motion rules for the phone PWA (apps/web) and the Mac menu bar app (apps/macos). Use before building or reviewing any MacPilot screen, control, animation or Settings view.
---

# MacPilot UI rules

Distilled for this project from these UI Skills registry entries (ui-skills.com; fetch the
full text with the `ui-skills` MCP `get_skill` tool when a topic needs more depth):
`emilkowalski/apple-design`, `emilkowalski/emil-design-eng`, `joe-bell/apple-web-app`,
`kemiljk/dxe-apple-native-ui`. Spec sections 8.2, 8.3 and 30 set the product requirements.

## Product feel
Apple Control Centre + Home + iOS Settings, purpose-built for controlling a Mac. Dark by default,
light supported. No admin-dashboard look: no heavy gradients, big shadows, decorative glass, tiny
targets, or animation without a purpose.

## Truthful states (spec 30.10)
Every control renders: idle, loading, pending, success, failure, disabled, unsupported,
permission required, offline. Never show optimistic success as confirmed: a slider can follow the
finger, but the confirmed value comes from the Mac's state. Errors say what to do next.

## Phone (apps/web)
- Tokens only (`app/assets/css/main.css` `@theme`): colors, radius, spacing, durations, easing,
  touch size (min 44px). No ad hoc hex values in components.
- System font. Large text gets negative tracking (-0.02em), body 0. Respect user text size.
- Respond on press: `:active { transform: scale(0.97) }`, 100-160ms ease-out. Haptic-like
  feedback only on meaningful commits.
- Easing: `--ease-out: cubic-bezier(0.23,1,0.32,1)` for enter/press, `--ease-in-out:
  cubic-bezier(0.77,0,0.175,1)` for on-screen moves, `--ease-drawer: cubic-bezier(0.32,0.72,0,1)`
  for sheets. Never ease-in. UI transitions under 300ms; sheets up to 500ms; exit faster than enter.
- Animate only transform and opacity. Use CSS transitions (interruptible), not keyframes, for
  anything that can be retriggered. Never animate from scale(0); start at scale(0.95) + opacity 0.
- Sheets/confirmations slide from the bottom and dismiss the same way (spatial consistency);
  popovers scale from their trigger. Sliders track the finger 1:1 with pointer capture.
- Hover effects only under `@media (hover: hover) and (pointer: fine)`.
- `prefers-reduced-motion`: replace movement with short cross-fades, keep feedback.
- Home Screen app: safe-area insets (zero is valid), `viewport-fit=cover`, theme-color per
  appearance, keep pinch zoom and text selection, installed app must always have a way back.
- Charts: bounded history, render with transform/opacity or a single canvas/SVG path; pause
  subscriptions when the page is hidden.

## Mac (apps/macos)
- Native controls first: `Button`, `Toggle`, `Slider`, `Picker`, `Form`, `Settings` scene,
  `MenuBarExtra(.window)`. Semantic colors and text styles; works in light and dark.
- Menu bar icon communicates disconnected / connected / paused / active session (SF Symbols).
- Keep state at the narrowest owner (`@Observable` model, `@State`, `@Binding`); no side effects in
  `body`; stable list identity.
- Every icon-only control gets an accessibility label; decorative images are hidden.
- Animations are value-driven and short; respect Reduce Motion. Nothing keyboard-triggered animates.
- Settings: macOS Settings window with toolbar tabs, grouped Forms, explanatory footers for
  permissions and battery cost (Remote Access Mode).
- Destructive or high-risk actions confirm with the specific consequence.
