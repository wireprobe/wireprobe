# Components

![The Components tab: the component tree, and the selected component's state](images/components.webp)

The **Components** tab shows the page's Livewire components as a tree. Select
one to read its current state, edit it, call its methods, and read the Alpine
scopes inside it.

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

The values are re-read after a commit, after an interaction inside the
component, and, for the component you have selected, when a value itself
changes. **Re-read**, beside the State filter, reads the component again on
demand. It reads the page and sends nothing; it is not **Refresh**, which
re-renders on the server and sends your uncommitted values.

A property that has changed since the last commit is marked **uncommitted**
with a `~`, and the State header counts them. The mark means *changed here,
not sent anywhere*. It clears on the next successful commit and resets when
the page reloads. If you open the panel after changing something, those
earlier changes are not marked until the next commit.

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

## Alpine scopes

The selected component's detail has two tabs, **State** and **Alpine**, each
with a count. The scopes its markup declares with `x-data` are on the
**Alpine** tab, as a tree. They are **read-only**: Wireprobe shows Alpine
state, it does not change it. A component without any `x-data` keeps the tab,
dimmed.

Each scope shows:

- **Its name**, taken from the `x-data` expression. A scope registered with
  `Alpine.data('invoiceDetails', …)` is called `invoiceDetails`. An inline
  object literal has no name, so its expression is in the tooltip.
- **Its element selector**, with a copy button, and **Locate**, which
  outlines that element on the page.
- **Its size**, and how many keys it owns.

What to know when reading them:

- **A scope lists only the keys it adds.** The keys it inherits from its
  ancestors are counted, with a link that shows them inline.
- **A large value is captured as its type and size**, such as
  `[array capped — 121 items]`. **Inspect** fetches it in full.
- **Only the selected component's scopes are captured**: when you select it,
  when Livewire does something to it, and when you interact with it. State
  changed by a timer can be stale until you press **Re-read**.
- **Reading a value runs its getter.** An `x-data` getter runs at capture
  time, and again when you press Inspect.
- **The filter** matches a scope's name, its selector, or any key it owns. On
  a component with several scopes, all but the first start collapsed.

Alpine stores, Alpine warnings and pages with no Livewire on them are out of
scope. The Alpine devtools extension covers them.
