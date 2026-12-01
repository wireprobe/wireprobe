# Timeline

![The Timeline tab: commits newest first, one selected with its phases and details](images/timeline.webp)

The **Timeline** tab shows recent Livewire activity for the inspected page,
newest first. It groups related events by identifiers supplied by Livewire and
Wireprobe; it never guesses relationships from timing.

Use the Timeline to answer questions such as:

- Did this interaction produce a Livewire commit?
- Did the commit finish, fail, or get skipped?
- Which Livewire v4 actions ran inside the commit?
- How long did the commit, action, or morph phase take?
- Which events did the server dispatch?

The Timeline is a lifecycle view. For HTTP payloads, headers, response sizes,
and state diffs, use the **Requests** tab instead.

## Rows shared by Livewire v3 and v4

### Commits

A commit is one component synchronization with Livewire. Its row shows the
component, a short commit identifier, status, and duration when available.

| Status | Meaning |
|---|---|
| `pending` | Wireprobe observed the commit starting but has not received its terminal event. |
| `success` | Livewire completed the commit and synchronized component state. |
| `error` | The commit or its transport failed. Wireprobe shows a short error summary. |
| `skipped` (v4 only) | Livewire v4 decided that the message required no processing. |

Server-dispatched Livewire events appear beneath the commit that produced
them: the event's name, its source (*server*), then its serialized
parameters, separately from the commit status.

### Morphs

A `morph` row shows the component and how long the morph took. Livewire
reports which component was morphed but not which commit caused it, so a morph
is its own row and is not attached to a commit.

### Navigation

A `navigation` divider marks a `wire:navigate` transition and says where the
visit landed: the path and query string, as in `navigation · /members?page=2`.
The Server tab names the same path on the payload that visit produced. With
**Mask values** on, the path stays and the query string is hidden. Timeline
history continues across this soft navigation. A full browser reload starts a
new Wireprobe session and replaces the previous page's timeline.

The same rule governs the Events and Requests tabs — see
[What survives a navigation](getting-started.md#what-survives-a-navigation).

## Livewire v3 behavior

Livewire v3 exposes commit-level lifecycle hooks, so its Timeline contains
commit, morph, navigation, and dispatched-event information.

On Livewire v3 the Timeline shows the commit, but not the method calls inside
it. Calling `increment()` produces a commit row; there is no separate row that
names or times `increment()`. Livewire v3's public hooks report the commit as
a whole. The method and its parameters are in the **Requests** tab, under
**Calls**.

```text
success  Counter  commit a1b2c3  42.0 ms
```

## Livewire v4 behavior

Livewire v4 exposes individual actions as well as their containing messages.
Wireprobe therefore adds action rows with the method, serialized parameters,
status, and duration.

An action is one method invocation. A commit can contain more than one action,
and an HTTP request can contain more than one commit:

```text
HTTP request
└── commit for a component
    ├── action mark("one")
    └── action mark("two")
```

### Actions linked to a commit

When Livewire associates an action with a message, Wireprobe nests that action
beneath the corresponding commit. Linked actions can have these statuses:

| Status | Meaning |
|---|---|
| `pending` | The action started but no terminal event is currently available. |
| `success` | The action completed successfully. |
| `error` | The action or its transport failed. |
| `cancelled` | Livewire cancelled the action before it completed. |

Multiple action rows beneath one commit are normal. They mean Livewire bundled
several method calls into the same component message; Wireprobe still gives
each action its own identifier and duration.

### Unlinked cancelled actions

An action can be cancelled before Livewire adds it to any message. Such an
action has no commit to nest beneath, so Wireprobe renders it as a standalone
row labelled `unlinked`.

Wireprobe does not attach an unlinked action to whichever commit happens to be
nearby. Doing so would imply a relationship that Livewire never reported.

### Skipped commits

Livewire v4 can start a message and later decide that it has nothing to
process — for example, an unchanged reactive child. The corresponding commit
finishes with the distinct `skipped` status rather than `success` or `error`.

## DOM CustomEvent rows

The Timeline can also show `DOM CustomEvent` rows observed inside Livewire
component subtrees. These commonly come from Alpine's `$dispatch`, but any
page code can create them.

Wireprobe observes only CustomEvent names declared by `x-on:`, `@`, or `wire:`
attributes in the component subtree. Native browser events such as `click`,
`input`, and `scroll` are omitted from the Timeline.

A DOM CustomEvent just before a commit can be a useful clue, but it does not
prove the event caused the commit: Wireprobe sees both happen, not what links
them. An event the server dispatched is different. It arrives in a commit's
response, so it is shown under that commit, and it is never merged with a DOM
CustomEvent of the same name.

## Replay and incomplete rows

Wireprobe keeps a bounded in-memory history, so recent activity can be replayed
when you open the panel after interacting with the page. Older events are
removed as the history reaches [its limits](diagnostics.md#session).

A commit or an action is recorded as two events, its start and its end, and
the history can lose one without the other:

- A start without its terminal remains `pending`; Wireprobe does not invent an
  outcome.
- A terminal without its older start still renders with the known status and
  identifiers; its start time may be unavailable.

This truthful partial rendering can also appear briefly during navigation or
connection recovery.

## Why action rows do not appear

Check the detected Livewire version in the panel header:

- On Livewire v3, action-level rows are unavailable by design; use the commit
  and Requests views.
- On Livewire v4, a state-only update may create a commit with no method action.
- Very old activity may have left the replay history, which has [limits](diagnostics.md#session).
- A cancellation that occurred before Wireprobe could observe the action is
  not reconstructed or guessed.

## Filtering the stream

The filter bar hides rows; it never rewrites or reinterprets them.

- **Kind chips** — commits, actions, morphs, events, DOM, lifecycle. Turning
  off `actions` or `events` also hides those lines nested under a commit.
  Lifecycle rows start hidden: a page load fires several of them before
  anything you did.
- **Component** and **text search** narrow the stream further.
- **relative / absolute** switches every timestamp at once, and is shared with
  the Events tab.
- **Clear** hides everything currently listed. Nothing is deleted — the
  hidden rows stay hidden through reconnects and re-syncs.

Navigation markers are never filtered out: they are the boundary that tells
you the stream restarted.

## The details of a row

A row keeps to one line, so a call's params or an event's payload is cut where
the line ends. Pick a row and its **Details** open with the rest:

- **Any row can be picked** — a commit, a call or a dispatched event nested
  under it, a morph, a DOM CustomEvent, a lifecycle event. Click it, or move
  through the stream with `↑` / `↓`; `Esc` or the ✕ closes the details.
- **The value, whole.** A call's params and an event's payload are shown as a
  tree you can open level by level. **Mask values** masks them here exactly as
  it does in the row.
- **The facts** the row had no room for: the component, the full commit or
  action identifier, a DOM event's target, an error in full.
- **A commit lists what it carried** — its calls and the events its response
  dispatched — and each of those opens its own details; a call or an event
  leads back to its commit.
- **Links out**: **Open request →** where Livewire linked the commit to a
  request, **Open in Events →** for an event that is still listed there (the
  place to dispatch it again), and **Open in Components →** while the
  component is on the page.

Nothing is open until you pick a row, so the stream has the whole width by
default. The details sit beside the stream in a wide panel and under it in a
narrow one; in a panel that is both narrow and short they take the stream's
place, with a back button.

Another tab can open them for you: **Show in Timeline →** on an event selects
the commit that dispatched it.

## Opening the request behind a commit

Where Livewire itself tells Wireprobe which request carried a commit, that
commit row offers **Open request →**, which jumps to the row in **Requests**.

Livewire v4 provides that link; Livewire v3 does not. On v3 a finished commit
says *no request link* where the link would be — Wireprobe will not pair a
commit with a request because their timings happen to line up.

## Lifecycle rows

With the `lifecycle` chip on, the stream also shows the documented Livewire
and Alpine document events: `livewire:init`, `livewire:initializing`,
`livewire:initialized`, `livewire:navigate`, `livewire:navigating`,
`livewire:navigated`, and the four matching `alpine:` events.

That list is fixed. Wireprobe listens for exactly those names and no others,
so turning the chip on cannot flood the stream with unknown traffic.
