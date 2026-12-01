# Server

![The Server tab: a response's database queries, with one query open](images/server.webp)

The **Server** tab shows the server's side of each response: its database
queries, each component's lifecycle timings and memory, and the jobs, mail
and notifications it dispatched.

**This tab needs the [companion package](companion.md) installed in your Laravel application.**
The package collects this data on the server and sends it with each response.
Without it the tab stays empty, and every other tab works the same.

This page says what is on the tab. The package's two guides help you
understand what you see there and, most importantly, use it to debug your
application:

- [Reading the Queries view](https://github.com/wireprobe/companion/blob/main/docs/guides/queries.md):
  finding repeated and N+1 queries, reading where a query came from, and
  confirming the fix in the next request.
- [Reading the Performance view](https://github.com/wireprobe/companion/blob/main/docs/guides/performance.md):
  finding the slow phase of a component, reading it as a pointer to your
  code, and what each number does and does not mean.

## While it is empty

Until a response on the page carries companion data, the tab is dimmed in
the rail and has no count. Opened, it reads *No companion response observed
on this page* and lists what may be the reason. The extension cannot tell
these apart, so they are possibilities, not a diagnosis:

- the package may be missing from the application;
- it may be installed but disabled;
- a `viewWireprobe` gate may deny you, or none may be defined outside the
  `local` environment;
- the response could be stored by a shared cache, which the package skips;
- the response may not have reached the extension.

The application can tell you which. The tab gives the command, with a copy
button:

```bash
php artisan wireprobe:status
```

Below that, **What it looks like** is a picture of a filled tab. It is
labelled as an illustration and it is the public demo app's page load, not
data from your page. [Troubleshooting](troubleshooting.md#installed-but-the-server-tab-stays-empty)
goes through the causes one by one.

## The list

The left side has one row per response that carried data on this page:
the **page load**, each Livewire **update**, and each `wire:navigate` visit,
as a **navigation**. Newest is at the top. A row shows:

- what it carried: an update's component (with *+5* when it touched more),
  or the number of components on a page load or a navigation;
- the request's time on the server;
- its kind;
- its query count, as *8 q*, with ⚠ before it when a query in it is
  labelled *N+1 suspected*.

The list is *following newest* until you pick a row. A pick is **Pinned**,
and **Jump to newest** follows again. A full page reload clears the list;
a `wire:navigate` visit adds to it.

## A payload

The right side opens with the payload's kind and time, the environment the
server reported, and five figures: **Request** (the request's time on the
server), **Queries**, **Query time**, **Duplicates** and **Peak memory**.
The copy button copies the payload as JSON, masked when **Mask values** is
on.

Under them are three tabs, each with its count. On a narrow panel they
become one drop-down.

### Queries

One list in three sections:

- **Across components** — statements that ran in more than one component,
  added up for the whole request.
- **By component** — one group per component, with the queries it ran.
- **Outside components** — queries that ran while no component was running:
  middleware, the controller, the layout, the session.

A row is a statement with its values replaced by `?`, and one line of facts
under it: how many times it ran, how many of those runs differed, its time,
the lifecycle phase it first ran in, and the file and line of your code that
first issued it. A row may carry one label, *N+1 suspected* or *Repeated
query*, which says why it fired. A lock marks a row whose values the
package withheld.

**Time**, **Count** and **Order** sort the rows. Under **Order** each row
shows its position in the request, as *#5*.

Select a row and its details open under it:

- **Statement** — the statement, whole.
- **Origin and execution details** — the component, the runs, the times,
  where it was first seen, every run's position and the connection.
- **Bindings and samples** — each distinct set of values the statement ran
  with, its count and its time.
- **Component timing** — the phases of the component that ran it.

The last three open and close, and each stays as you left it from row to
row. Bindings and samples starts open on a labelled row, because the values
are what the label is about. When the panel is short and wide, with
DevTools docked to the bottom, the details sit in a pane beside the list
and start open.

### Performance

One row per component: its name, a bar of its phases, its total in
milliseconds and its net memory change. A parent's row counts its children
and includes their time. **Total** and **Order** sort the rows.

Select a row for its details: whether it was mounted or restored in this
request, its parent, its phases one per line with their share of the total,
its children, and its own queries. A child or a query in those details is a
link to its own row.

### Effects

The jobs queued and the mail and notifications sent during the request:
the kind, the class name, the queue for a job, and the component that was
running. Names only. A job's payload and a mail's body are never sent.

## Between Server and Requests

An update's payload and its request are the same event seen from two tabs,
and each links to the other.

- From here, an update's row ends with an arrow and its head has **Open
  request**. Both open the **Requests** tab on that request. A page load or
  a navigation rode no Livewire request, so it has no link.
- From a request, the **Server** sub-tab ends with **Open in Server**,
  which opens this tab on that request's payload.

Each tab keeps its own history and lets old entries go at its own pace. When
the other end is gone, the link is replaced by the reason: *request no
longer in the list* here, *payload no longer in the Server list* there.

**Back**, in the panel's header, returns from either jump to where you were.

## When the server is not your machine

If the server reported an environment other than `local`, a line across the
top of the payload says so, with the environment's name: *the server
reports a non-local environment*. It is there because the package sends
data outside `local` only to the people an application chooses, and you
should always know when you are looking at such data.

## What the package says about its own data

The package cuts long lists to fixed sizes and says when it did. A list that
was cut is marked *truncated* and its count reads *80 rows listed*; the
package's own note is quoted above the list it concerns. Counts and times
are never cut: they stay exact when the list under them is shortened.

If the package could not measure something, the tab says that in the
package's words instead of showing a zero.
