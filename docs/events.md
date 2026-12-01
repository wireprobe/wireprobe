# Events

![The Events tab: the page's events newest first, one selected with its origin and payload](images/events.webp)

The **Events** tab lists every event the page produced, in one place:
server-dispatched Livewire events, DOM CustomEvents fired inside components,
and (optionally) Livewire and Alpine lifecycle events.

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

Under the heading are the links described in [Moving between tabs](getting-started.md#moving-between-tabs),
then the payload. The listeners that reacted to an event are not shown:
Livewire does not record which listeners ran for a dispatch, and matching
them by name would be a guess.

## Re-firing an event

Select a row in **Events** and choose **Dispatch again**, under the payload.
Wireprobe re-fires it through Livewire's own dispatch API, using the payload
it captured.

The button is disabled, with the reason shown, when the event cannot be
re-fired as it was: its payload was cut when it was captured, it was aimed at
a specific element, or it is a lifecycle event, which only Livewire and Alpine
fire.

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
