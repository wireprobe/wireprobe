# Getting started

## Detection

Wireprobe watches every page for Livewire — no configuration needed:

- **Toolbar icon** — turns colored on Livewire pages, with a badge showing
  the detected major version (`3` or `4`). It stays gray on pages without
  Livewire.
- Detection is passive: Wireprobe only listens for Livewire's own
  `livewire:init` signal and never modifies your page.

## The Wireprobe panel

Open your browser DevTools (`F12`) on a Livewire page and select the
**Wireprobe** tab:

- **Status bar** — connection state and the detected Livewire version.
- **Components** — component hierarchy, live state, editing controls, and
  Alpine state captured inside Livewire components.
- **Timeline** — commits, morphs, dispatched events, and Livewire v4 action
  spans. See [Timeline](timeline.md) for the differences between v3 and v4.
- **Requests** — Livewire HTTP requests, payload and response sizes, captured
  data, and per-request state changes.
- **Diagnostics** — connection state and the connection log: syncs, page
  navigations, and full page reloads (shown as "session replaced").

Events that fired *before* you opened the panel are not lost: Wireprobe
buffers the most recent activity and replays it when the panel connects.

Reloading the page while the panel is open is fine — Wireprobe reconnects
and re-synchronizes automatically.

## Next steps

- Use **Components** to inspect or edit a component's current state.
- Use **Timeline** to follow component lifecycle and action status.
- Use **Requests** when you need wire-level payloads, sizes, or state diffs.
