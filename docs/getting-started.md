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
  components.
- **Events** — every event the page produced, in one place: server-dispatched
  Livewire events, DOM CustomEvents fired inside components, and (optionally)
  Livewire and Alpine lifecycle events.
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
  marks the moment with a `navigation` divider.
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

## Keyboard navigation

The master-detail lists — **Components**, **Events**, **Requests** and
**Server** — and the **Timeline**'s stream can be driven from the keyboard.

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
- **Events** — the payload and **Dispatch again**, under it, follow. Nothing
  is re-fired until you press that button.
- **Timeline** — the row's details open and follow, nested calls and
  dispatched events included. `Enter` or `Space` opens them for the row you
  are on, and `Esc` closes them.
- **Requests** — the newest request is already open before you select
  anything, so the cursor starts on the row you are looking at.
- **Server** — a query's details open under its row: the statement in full,
  then **Origin and execution details**, **Bindings and samples** and
  **Component timing**, each of which opens and closes and stays as you left
  it from row to row. The bindings start open on a row labelled *N+1
  suspected* or as a repeated query — they are what the label is about.
  `Enter` or `Space` closes the row you are on. The **Performance** list
  works the same way. When the panel is short and wide — DevTools docked to
  the bottom — the details sit beside the list instead, so each row's
  details are in view as you move.

### What the cursor walks

In **Components** the cursor walks the rows you can see: a collapsed subtree
is stepped over, and a name filter narrows what the cursor moves through to
what the filter left. Collapsing and expanding a row is a click on its
chevron — the arrow keys move between rows, they do not open them.

### Lists without a cursor

The Diagnostics connection log is a read-only stream. There is nothing to
select in it and no detail pane to follow, so it has no cursor; scroll it with
the wheel or the scrollbar.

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

### What keeps these values current

The ⓘ in the **State** tab's toolbar says this in the panel too. The values
are re-read:

- after a commit,
- after an interaction inside that component which its own markup declares —
  a `wire:model` input, a `wire:click` button, an Alpine binding, and
- **when the value itself changes**, for the one component you have selected.

That last one matters for third-party widgets. A select, a date picker or a
masked input usually lives behind `wire:ignore`, owns its own DOM, and writes
back with `$wire.set(name, value, false)` — deferred, so no request is made.
Many notify through jQuery rather than a real DOM event, so there is no
interaction to observe and no traffic to notice. Wireprobe subscribes to the
selected component's state through Alpine's own reactivity, so the write is
seen where it happens rather than through something it happened to cause.

That subscription exists only for the component you have selected, and it only
reads. If a page has no Alpine at all, it is simply absent and the two
triggers above are what you have.

**Re-read**, beside the State filter, reads the component again on demand —
useful when a page has no Alpine, when a change is deeper than the panel
renders, or when you just want to be sure. It reads the page and sends
nothing. It is not **Refresh**, in the component header, which re-renders on
the server and *sends* your uncommitted values.

Wireprobe does not show a "possibly stale" warning, and that is deliberate: a
trigger it never saw is one it cannot know it missed, so any such indicator
would be a guess. What it can tell you honestly is what freshness depends on,
which is what the ⓘ says.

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

## Alpine scopes

The selected component's detail has two views, **State** and **Alpine**, as
tabs under its heading; each shows a count. If the component's markup carries
`x-data`, those scopes are on the **Alpine** tab. They are **read-only**:
Wireprobe shows Alpine state, it does not change it.

A component without any `x-data` keeps the tab, dimmed and without a count,
so the detail has the same shape for every component. Opened, it says so in
one line: *No x-data scopes inside this component.*

The view is a tree, because the scopes are one. That matters more than it
sounds: a large Livewire form is often a single component built from several
Blade partials, each with its own `x-data`. Livewire sees one component —
`@include` is not a component boundary — so the scope tree is the only place
that structure is visible.

Each scope shows:

- **Its name**, taken from the `x-data` expression. A scope registered with
  `Alpine.data('invoiceDetails', …)` is called `invoiceDetails` here, which is
  what you called it. An inline object literal has no name, so the expression
  is in the tooltip and the element speaks instead.
- **Its element selector** — the full one, with a copy button, so you can
  paste it straight into a query.
- **Locate**, which outlines that scope's element on the page. "Which part of
  the form is this?" stops being a guess.
- **Its size**, and how many keys it owns.

A bare `x-data` with no values of its own — the wrapper you add just to hang
an `x-init` on — is drawn as a plain row rather than an empty card. It is
still part of the tree.

### Inherited values

`Alpine.$data` returns the *merged* scope, so a nested scope technically
carries every key of every ancestor. Repeating them at each level would show
the same data three or four times, so each scope lists only what it **adds**,
and says how many keys it inherits and from where. Press that link to see
them inline.

### Values that were too large to capture

Alpine state rides along with the component's own, under a shared budget, so
a large collection is captured as its type and size — `[array capped — 121
items]`. Press **Inspect** on one to fetch it in full, on demand.

If the scope has left the page since it was captured — its element was
replaced, or the page moved on — Wireprobe says so rather than showing you
some other scope's values.

### Filtering, collapsing, re-reading

- The filter matches a scope's name, its selector, or any key it owns, and
  keeps the ancestors of a match so you can still see where it sits.
- On a component with several scopes, all but the first start collapsed.
  Opening one is a click, and a re-read never closes it again.
- **Re-read** re-captures the scopes now. Wireprobe normally re-captures when
  you select the component, when Livewire does something to it, and when you
  interact with it — so state changed by a timer with no interaction at all
  can be stale until you ask.
- Scopes are re-captured for the component you have **selected**, and only
  that one. Selecting a component captures it fresh, so what you see when you
  open it is what it is; a component you are not looking at is left alone,
  which is also what keeps Wireprobe from running its `x-data` getters.

### What is captured, and what is not

Values are read by ordinary property access, which means an `x-data` getter
runs while it is being read — at capture time, and again along the path when
you press Inspect. The panel says this under the **ⓘ** in the Alpine tab's
toolbar.

Wireprobe's Alpine surface is deliberately the part that touches Livewire:
scopes inside a component, and the events they dispatch. Alpine stores,
Alpine warnings, and pages with no Livewire on them are out of scope, and
that is not a gap waiting to be filled — the Alpine devtools extension covers
that ground already and covers it well.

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

## Calling a method

**Call a method** sits under the selected component's state, so you can call
and watch the state change in one place. Open it to show the form, and it
stays open as you move between components. Give the method name and its
params as a JSON array, one entry per argument. A call sends the component's
uncommitted changes with it, as any Livewire request does. What happened to
the call is reported under the form, whether it is open or not.

## Where an event came from

Every event reads the same way in every tab: its name in the event colour,
then its **source** as a small glyph and a word — *server* for an event a
Livewire response dispatched, *DOM* for a CustomEvent, *lifecycle* for
Livewire's and Alpine's own document events. The three are kept apart, and
nothing in the panel suggests that one caused another.

Select an event and its detail opens on the component it belongs to:

- for a server event, the component that **dispatched this event**, with the
  commit whose response carried it and, on Livewire v4, the method call;
- for a DOM event, the component **the event fired inside** — the element it
  fired on is inside that component. Wireprobe does not say the component
  dispatched it, because any script on the page can fire a CustomEvent.

Under the heading are the links described in
[Moving between tabs](#moving-between-tabs), then the payload. The listeners
that reacted to an event are not shown: Livewire keeps no record that would
let Wireprobe pair them honestly.

## Re-firing an event

Select a row in **Events** and choose **Dispatch again**, under the payload.
Wireprobe re-fires it through Livewire's own dispatch API, using the payload
it captured.

The button is disabled — with the reason shown — when re-firing would be
dishonest: a payload that was truncated at capture time, an event aimed at a
specific element, or a lifecycle event that only Livewire and Alpine
themselves may fire.

Like every other command, the panel reports what it actually knows:
**dispatched**, **failed**, or **unconfirmed**. Whatever the server does in
response arrives as ordinary commit and request activity.

## Filtering and clearing

**Events** and **Timeline** both offer text search, per-component filtering,
a relative ↔ absolute timestamp switch, and **Clear**. The Timeline adds a
chip per kind of row; each chip carries that row's glyph, so the filter bar
doubles as the stream's legend.

Clear hides everything currently listed; it does not delete anything.
Reconnecting or re-syncing will not bring the hidden rows back.

## Next steps

- Use **Components** to inspect or edit a component's current state, and to
  read the Alpine scopes inside it.
- Use **Events** to see what fired, from where, and to re-fire it.
- Use **Timeline** to follow component lifecycle and action status, and pick
  a row when its params or payload are cut short.
- Use **Requests** when you need wire-level payloads, sizes, or state diffs.
- Use **Server**, with the [companion package](companion.md), for queries,
  lifecycle timings and effects.
- Use **Diagnostics** when the panel itself is the question, and for a bug
  report.
