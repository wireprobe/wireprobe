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
- **Connection log** — the panel's own lifecycle: syncs, page navigations,
  and full page reloads (shown as "session replaced").
- **Event log** — normalized Livewire events as they happen. Events that
  fired *before* you opened the panel are not lost: Wireprobe buffers the
  most recent activity and replays it when the panel connects.

Reloading the page while the panel is open is fine — Wireprobe reconnects
and re-synchronizes automatically.

## What's next

Wireprobe is under active development. Component tree inspection, live state
viewing and editing, and a commit/request timeline are on the way — the
panel will grow as those land.
