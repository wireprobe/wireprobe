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
- **Events** — every event the page produced, in one place: server-dispatched
  Livewire events, DOM CustomEvents fired inside components, and (optionally)
  Livewire and Alpine lifecycle events.
- **Timeline** — commits, morphs, dispatched events, and Livewire v4 action
  spans. See [Timeline](timeline.md) for the differences between v3 and v4.
- **Requests** — Livewire HTTP requests, payload and response sizes, captured
  data, and per-request state changes.
- **Diagnostics** — connection state and the connection log: syncs, page
  navigations, and full page reloads (shown as "session replaced").

Wireprobe follows your DevTools theme. If your browser does not expose that
setting, the panel header shows a **Light / Dark** control instead.

Events that fired *before* you opened the panel are not lost: Wireprobe
buffers the most recent activity and replays it when the panel connects.

Reloading the page while the panel is open is fine — Wireprobe reconnects
and re-synchronizes automatically.

## Finding a component on the page

In the **Components** tree:

- **Hover** a row to outline that component on the actual page.
- **Locate** scrolls the component into view and flashes its outline.
- **Highlight** keeps one component outlined while you work elsewhere in the
  panel; **Highlight all** outlines every component at once.

The outline is drawn by Wireprobe on top of your page. It never receives
clicks, never changes your page's layout, and disappears completely when you
turn it off, navigate, or close the panel.

## Refreshing a component

- **Refresh** runs Livewire's `$refresh` on the selected component.
- **Auto-refresh** repeats that on an interval — 2 seconds by default, never
  faster than 1 second, and at most 3 components at a time. It is real traffic
  you asked for, so it stops on its own when the page navigates, the
  connection drops, the DevTools tab is hidden, a refresh fails, or you close
  the panel. It never resumes by itself.

## Re-firing an event

Select a row in **Events** and choose **Dispatch again**. Wireprobe re-fires
it through Livewire's own dispatch API, using the payload it captured.

The button is disabled — with the reason shown — when re-firing would be
dishonest: a payload that was truncated at capture time, an event aimed at a
specific element, or a lifecycle event that only Livewire and Alpine
themselves may fire.

Like every other command, the panel reports what it actually knows:
**dispatched**, **failed**, or **unconfirmed**. Whatever the server does in
response arrives as ordinary commit and request activity.

## Filtering and clearing

**Events** and **Timeline** both offer text search, per-component filtering,
a relative ↔ absolute timestamp switch, and **Clear**.

Clear hides everything currently listed; it does not delete anything.
Reconnecting or re-syncing will not bring the hidden rows back.

## Next steps

- Use **Components** to inspect or edit a component's current state.
- Use **Events** to see what fired, from where, and to re-fire it.
- Use **Timeline** to follow component lifecycle and action status.
- Use **Requests** when you need wire-level payloads, sizes, or state diffs.
