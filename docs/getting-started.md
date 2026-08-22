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

## What survives a navigation

Livewire apps move between pages in two different ways, and Wireprobe treats
them differently on purpose.

**A `wire:navigate` transition** (a link with `wire:navigate`, or a redirect
sent with `navigate: true`) never reloads the document, so Wireprobe's session
survives it:

- **Events**, **Timeline** and **Requests** keep their history. The Timeline
  marks the moment with a `page navigated` divider.
- **Components** is rebuilt for the page you arrived on. The previous page's
  components are gone from the tree because they are gone from the page.
- History therefore accumulates as you move around the app. That is the
  point — it is what lets you look at what happened *before* the navigation.
  Press **Clear** when you want a fresh slate; the buffer is bounded in any
  case, and drops the oldest activity first.

**A full page load** — a plain link, a form post, or a redirect without
`navigate` — replaces the document. Wireprobe starts a new session, and the
previous page's history goes with the old one. Diagnostics logs it as
"session replaced — page fully reloaded".

**A Livewire action that does not redirect** — saving a form, deleting a
record, closing a modal — is neither of these. Nothing navigated, so nothing
is reset.

If one app's history clears after every action and another's never does, this
is almost always why: the first navigates for real, the second stays on one
document.

## Keyboard navigation

The three master-detail lists — **Components**, **Events** and **Requests** —
can be driven from the keyboard.

### Getting into a list

`Tab` moves into the list and lands on the row that is currently open: the
selected row, or the first one when nothing is selected yet. That is one
press, not one per row, and the next `Tab` leaves the list again. Clicking a
row puts the cursor there too.

### Moving

| Key | Moves the cursor |
|---|---|
| `↑` / `↓` | One row |
| `Page Up` / `Page Down` | As many rows as the pane shows, less one for context |
| `Home` / `End` | First / last row |

A page is measured against the pane you actually have, so it follows the
split divider when you drag it.

Movement stops at the ends of the list rather than wrapping around — the last
row does not lead back to the first.

Wireprobe claims only the bare keystroke. Hold `Ctrl`, `Alt`, `Shift` or `⌘`
and the arrow goes to the browser, and while you are typing in a filter field
the arrows belong to that field.

### The detail pane follows the cursor

Moving the cursor selects the row, exactly as clicking it would, so arrowing
down a list reads each row's detail in turn:

- **Components** — the state pane follows, and Wireprobe re-reads the live
  state of whichever component the cursor is on. That read is local, over the
  same `$wire` API your own code uses: walking the tree sends nothing to your
  server. **Refresh** and **Auto-refresh** are the ones that commit — see
  [Refreshing a component](#refreshing-a-component).
- **Events** — the payload and the **Dispatch again** panel follow. Nothing
  is re-fired until you press that button.
- **Requests** — the newest request is already open before you select
  anything, so the cursor starts on the row you are looking at.

### What the cursor walks

In **Components** the cursor walks the rows you can see: a collapsed subtree
is stepped over, and a name filter narrows what the cursor moves through to
what the filter left. Collapsing and expanding a row is a click on its
chevron — the arrow keys move between rows, they do not open them.

### Lists without a cursor

**Timeline** and the Diagnostics connection log are read-only streams. There
is nothing to select in them and no detail pane to follow, so they have no
cursor; scroll them with the wheel or the scrollbar.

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
