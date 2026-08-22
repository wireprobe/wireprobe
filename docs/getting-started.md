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
- **Components** — component hierarchy, live state (with uncommitted values
  marked), editing controls, and Alpine state captured inside Livewire
  components.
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

## Keyboard navigation

The **Components**, **Events**, **Timeline** and **Requests** lists are
keyboard-navigable:

- `Tab` moves into the list and lands on the row that is currently open —
  one press, not one per row. The next `Tab` leaves the list.
- `↑` / `↓` move one row; `Home` / `End` jump to the first / last row. The
  list stops at its ends rather than wrapping around.
- In **Components**, **Events** and **Requests** the detail pane follows the
  cursor, so arrowing down the list reads each row in turn — exactly as
  clicking each row would. The **Timeline** has no detail pane, so there the
  keys move focus and nothing else.

## Finding a component on the page

In the **Components** tree:

- **Hover** a row to outline that component on the actual page.
- **Locate** scrolls the component into view and flashes its outline.
- **Highlight** keeps one component outlined while you work elsewhere in the
  panel; **Highlight all** outlines every component at once.

The outline is drawn by Wireprobe on top of your page. It never receives
clicks, never changes your page's layout, and disappears completely when you
turn it off, navigate, or close the panel.

## Live state and uncommitted values

The state shown for the selected component is its **current client state**.
Type into a `wire:model` input — including a deferred one, which sends
nothing to the server until something else commits — and the value updates in
the panel. No request is made to read it: Wireprobe reads the value locally,
from the same `$wire` API your own code uses.

Only the component you have selected is read this way, and only just after
you interact with it.

A property that has changed since the last commit is marked **uncommitted**
with a `~`, and the State header counts them:

- Uncommitted means *changed here, not sent anywhere*. Wireprobe never claims
  the server has these values — comparing against what the server holds is
  not something a browser extension can honestly do.
- The marks clear by themselves on the next successful commit.
- A collapsed object or array shows the mark too, so a change never hides
  inside a folded row.
- The marks survive a reconnect. Browsers stop an extension's background
  worker when it has been idle, and the panel reconnects and re-synchronizes
  on its own; none of that is a commit, so none of it changes what is
  uncommitted.
- They reset when the **page reloads**, where your typed values are gone from
  the page as well. Diagnostics says so in the connection log rather than
  showing you a pane that merely looks clean.
- If you open the panel *after* changing something, Wireprobe cannot know
  what the server was last told, so those earlier changes go unmarked until
  the next commit. It errs toward saying too little rather than claiming a
  value is unsent when it may not be.

## Refreshing a component

- **Refresh** runs Livewire's `$refresh` on the selected component. Note that
  this **sends any uncommitted values** with it: `$refresh` is a real commit,
  so refreshing to "have a look" also submits what you have typed.
- **Auto-refresh** repeats that on an interval — 2 seconds by default, never
  faster than 1 second, and at most 3 components at a time. Every tick sends
  uncommitted values, for the same reason. It is real traffic you asked for,
  so it stops on its own when the page navigates, the connection drops, the
  DevTools tab is hidden, a refresh fails, or you close the panel. It never
  resumes by itself.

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
