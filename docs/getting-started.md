# Getting started

## Detection

Wireprobe watches every page for Livewire — no configuration needed:

- **Toolbar icon** — turns colored on Livewire apps, with a badge showing
  the detected major version (`3` or `4`). It stays gray on pages without
  Livewire.
- **Clicking the icon** opens a small popup that says what was detected on the
  page and how to reach the panel. A browser extension cannot open DevTools
  for you, so the popup names the key instead.
- Detection is passive: Wireprobe only listens for Livewire's own
  `livewire:init` signal and never modifies your page.

## The Wireprobe panel

Open your browser DevTools (`F12`) on a Livewire app and select the
**Wireprobe** tab:

![The Wireprobe panel on its Components tab: the component tree, and the selected component's state](images/components.webp)

- **Header** — **Back** and **Forward**, connection state and the detected
  Livewire version, and **Mask values**, which hides captured values in what
  the panel displays. It is not a security boundary: the values are still in
  the Network tab and the console.
- **Side rail** — the six sections below, each with its count, and at its
  foot whether this page has carried companion data.
- **Components** — component hierarchy, live state (with uncommitted values
  marked), editing controls, and Alpine state captured inside Livewire
  components. See [Components](components.md).
- **Events** — every event the page produced, in one place: server-dispatched
  Livewire events, DOM CustomEvents fired inside components, and (optionally)
  Livewire and Alpine lifecycle events. See [Events](events.md).
- **Timeline** — commits, morphs, dispatched events, and Livewire v4 action
  spans in one stream; pick a row to read it in full. See
  [Timeline](timeline.md) for the differences between v3 and v4.
- **Requests** — Livewire HTTP requests, payload and response sizes, captured
  data, and per-request state changes. See [Requests](requests.md).
- **Server** — empty until a response on the page carries data from the
  optional [Wireprobe companion package](companion.md), which is free and
  open source; the tab itself says what it would show, where to get the
  package and what to check. See [Server](server.md).
- **Diagnostics** — the session, the extension, runtime coverage and the
  connection log: syncs, `wire:navigate` visits ("page navigated", with the
  path), and full page reloads ("session replaced", with the path when the
  browser gives it). The panel syncs each time it reconnects to the extension,
  which on an idle page happens whenever the browser stops the idle
  extension; a run of syncs is counted on one line —
  `synced (throughSeq 7) · 3 times since 14:44:41` — instead of filling the
  log. The number is the latest: it can move within a run, because the
  panel's own re-read of the selected component after a sync counts too.
  When the tab loads a different site, the log starts over, as every other
  tab does, and its first line names the site. See
  [Diagnostics](diagnostics.md) for every row.

Each section in the rail carries an icon and a count. When the panel is
narrow — DevTools docked to the side, say — the rail becomes a column of
icons (the name and count move into the tooltip), and the header gives up
text: **Mask values** becomes its eye, and the status text and the name move
into tooltips. No section is ever hidden. When the panel is short — DevTools
docked to the bottom — the view's heading and the status footer step aside,
and each detail folds its heading onto one line.

Wireprobe follows your DevTools theme. Firefox applies a change at once; in
Chrome and Edge it takes effect the next time you open DevTools. To choose a
theme yourself, use **theme** under
[Diagnostics → Extension](diagnostics.md#extension).

Events that fired *before* you opened the panel are not lost: Wireprobe
buffers the most recent activity ([how much](diagnostics.md#session)) and replays it when the
panel connects.

Reloading the page while the panel is open is fine — Wireprobe reconnects
and re-synchronizes automatically.

## What survives a navigation

Livewire apps move between pages in two different ways, and Wireprobe treats
them differently on purpose.

**A `wire:navigate` transition** (a link with `wire:navigate`, or a redirect
sent with `navigate: true`) never reloads the document, so Wireprobe's session
survives it:

- **Events**, **Timeline** and **Requests** keep their history. The Timeline
  marks the moment with a `navigation` divider.
- **Components** is rebuilt for the page you arrived on. The previous page's
  components are gone from the tree because they are gone from the page.
- History therefore accumulates as you move around the app. That is the
  point — it is what lets you look at what happened *before* the navigation.
  Press **Clear** when you want a fresh slate; the buffer is [bounded](diagnostics.md#session) in any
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

## Moving between tabs

Much of the panel is one thing seen from several tabs, so the tabs link to
each other. A link always says where it leads and ends in an arrow:

- an event in **Events** offers **Open request →**, **Show in Timeline →**
  and **Open in Components →**;
- a commit in the **Timeline** offers **Open request →**, and a row's details
  offer **Open in Events →** and **Open in Components →**.

A link appears only where Wireprobe actually knows the target. **Open
request** needs Livewire to say which request carried a commit, which
Livewire v4 does and v3 does not; without it the panel says *no request link*
rather than guessing from timing. A target that has since left the history is
named as gone instead of being linked.

**Back** and **Forward**, in the header, walk the views you visited. A step is
a change of tab — by its button or by one of these links — so after following
*Show in Timeline* from an event, **Back** returns you to that event, still
selected. A link inside the **Server** tab is a step too: open a query from a
component's details under **Performance** and **Back** returns to that
component; the same holds for the component named under a query's
**Component timing**. Selecting another row, or another sub-tab, by hand is
not a step: you come back to what you last had open there. Each button's
tooltip names where it leads.

## Next steps

- Use [**Components**](components.md) to inspect or edit a component's current state, and to
  read the Alpine scopes inside it.
- Use [**Events**](events.md) to see what fired, from where, and to re-fire it.
- Use [**Timeline**](timeline.md) to follow component lifecycle and action status, and pick
  a row when its params or payload are cut short.
- Use [**Requests**](requests.md) when you need wire-level payloads, sizes, or state diffs.
- Use [**Server**](server.md), with the [companion package](companion.md), for queries, lifecycle timings and
  effects.
- Use [**Diagnostics**](diagnostics.md) when the panel itself is the question, and for a bug
  report.
- The lists can be driven from the keyboard: see [Keyboard navigation](keyboard.md).
