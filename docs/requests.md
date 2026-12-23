# Requests

![The Requests tab: the list of Livewire requests, one open on its Overview](images/requests.webp)

The **Requests** tab lists every Livewire request the page made and shows
each one from four sides: what it was, what changed, what the server did,
and what came back.

Everything here comes from the page itself, through Livewire's own
JavaScript API. The one exception is the **Server** sub-tab and the figures
that go with it, which need the optional
[companion package](companion.md) and are simply absent without it.

## The list

Newest first. A row names the request by what it did:

- a method call, as `rename()`;
- a property update, as `update port`;
- an event a component answered, as `on roll-call`.

A request that did several things names the first and counts the rest.
Under the name is the component (with *+5* when the request carried more),
and on the right the total time and the HTTP status. The filter above the
list matches the component, the method or event the request called, the
address and the status.

Two marks can appear on a row: a layers icon for a **large payload**, and a
time drawn as slow when it passed the threshold the panel uses, which the
tooltip names. With the companion, the row also shows its query count, as
*8 q*, with ⚠ before it when a query in it is labelled *N+1 suspected*.

The newest request is open before you select anything.

## A request

The head says what kind of request it was and when (*Method call ·
11:46:08.921*), then its name, its status, its component, and the request
line, `POST /livewire/update`, with a button that copies the address. On
Livewire 4 it also names the commit.

Under that are the figures: **Total time**, as the browser saw it, **Sent**
and **Received**. With the companion there are two more, **Server** (the
time the request took on the server) and **Queries**, and the head says how
much of the response was the companion's, as *+1.1 KB companion data*.

Notices sit under the head, one line each:

- *Large payload — one direction met the 100 KB threshold. Sizes reflect
  the full body even where detail capture degraded.*
- *Captured content exceeded the retention cap; only sizes and component
  identities were kept.* The request is still listed and measured; its
  content was too large to keep.
- the error, when the request failed.

Then the sub-tabs, each with a count of what it holds.

### Overview

One section per component in the request, headed *request at a glance* and
the bytes it sent. Three lines summarize it, and each ends in a link to the
sub-tab that has the detail:

| Line | Says |
|---|---|
| **Changed** | the properties whose value came back different, or *nothing — the state returned equals the state sent* |
| **Server** | the component's total time, its largest phase, its queries and its net memory change (companion only) |
| **Response** | the size of the HTML that came back and its share of the response |

Under them, two columns:

- **Sent** — **Updates**, the property changes the browser sent, as `name =
  ""`, and **Calls**, the methods it asked for, with their parameters.
  A lazy component arrives as `__lazyLoad(…)`: its argument is an encoded
  snapshot, so the panel reads it and lists what the component is mounted
  with under **Mount parameters**.
- **Returned** — **Dispatched events**, the events the response told the
  browser to fire, and **Livewire effects**, what else the response carried
  for this component, such as its return values and its HTML, which links
  to the Response sub-tab.

**Livewire effects are not server effects.** The first are part of
Livewire's response and are read by the extension from the browser. Server
effects are the jobs, mail and notifications the request caused on the
server; only the companion can report those, and they are on the Server
sub-tab.

### Changes

The component's state as the browser sent it, against the state that came
back. The heading counts them: *1 changed · 2 unchanged*.

Changed properties come first, each with its kind (`~` changed, `+` added,
`−` removed) and both values, *Sent → Returned*. Unchanged ones are listed
under them. Select a property and **Details** shows both values in full,
each with **Copy value**. For an array or an object the details list which
of its values changed, were added or were removed.

A value can be longer than the panel shows, and it says so, with its full
length: *shortened here*. Copy still copies all of it. A value the
extension measured but did not keep says *too large to capture whole — only
its size was kept, so there is nothing to copy*.

If there is nothing to compare, the tab says *No state to compare — the
capture kept no snapshot for this request.*

This is a comparison of two snapshots in one request. It does not say what
the server holds now, and it is not the same as the **uncommitted** marks
in Components, which compare the page with the last commit.

### Server

Shown when the request carried companion data. One section per component,
headed *timing as the companion measured it*:

- its **net memory change**;
- its lifecycle phases, one per line, each with its time and its share of
  the total, and beside a phase the queries that first ran in it;
- its **server effects**: jobs, mail and notifications, by class name.

The tab ends with **Queries**, a summary of the request's queries: how
many, how long, which labels fired and how many rows the package withheld.
The full list is in the [Server](server.md) tab, and **Open in Server**
takes you to this request's payload there. When that payload has left the
Server tab's list, the link is replaced by *payload no longer in the Server
list*.

A request the package did not annotate says *no companion data for this
request*.

### Response

**Request headers** first: the headers the browser sent. The values of
`Cookie`, `Set-Cookie`, `Authorization`, `X-CSRF-TOKEN` and `X-XSRF-TOKEN`
are never captured; the header is listed and its value is replaced.

Then, per component, *what came back*:

- the HTML, with its size. It is complete when it fits, and otherwise the
  panel says how much it shows: *showing the first 4 KB of 31 KB*. The size
  is always the whole.
- *A redirect was returned*, with its address, and *via navigate* when it
  is a `wire:navigate` redirect.
- *A file download was returned*, with the file's name and content type.
  The file itself is never captured.

A failed request says *the request failed — no response body*.

## Mask values

With **Mask values** on, the head says *Values masked · names, paths and
sizes still shown*, and every captured value in the four sub-tabs is drawn
as a mask, the response HTML included. It changes what is drawn. It is not a
security boundary: the values are still in the Network tab and available to
the page's console.

## Linking to a request

Other tabs link here wherever Wireprobe knows which request carried
something: an event in **Events**, a commit in the **Timeline**, an update
in the **Server** tab. See
[Moving between tabs](getting-started.md#moving-between-tabs) for when such
a link exists and when it cannot.
