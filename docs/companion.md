# The companion package

Wireprobe is a browser extension and needs nothing installed in your
application. The **Wireprobe companion** is a separate, optional Laravel
package that adds the one thing a browser cannot see: what the server did to
produce each response.

It is free and open source, under the MIT licence. Its source, its README
and its guides are at
[github.com/wireprobe/companion](https://github.com/wireprobe/companion).

## What it adds to the panel

- **Server** — a tab of its own: every response's database queries, with
  *N+1 suspected* and *Repeated query* labels, each component's lifecycle
  timings and net memory change, and the jobs, mail and notifications the
  request dispatched. See [Server](server.md).
- **Requests** — each request gains a **Server** sub-tab and a Server line
  in its Overview, its head gains **Server** and **Queries** figures, and
  its row in the list shows its query count. See [Requests](requests.md).
- **Components** — validation errors, on the property they belong to: the
  key, Laravel's message and the rule that failed. The State heading counts
  them.
- **Diagnostics** — the exact Livewire release, *reported by the companion*
  instead of worked out from the bundle, with the Laravel and PHP versions,
  the environment's name and the package's version. See
  [Diagnostics](diagnostics.md).

The foot of the side rail says which state the page is in: **Companion ·
Data seen**, with the environment's name, or **Not seen on this page**.

## Without it

Nothing else changes. Components, Events, Timeline, Requests and Diagnostics
work exactly as they do with it.

- The **Server** tab stays empty. In the rail it is dimmed and has no count.
  Opened, it says what it would show, where the package is, and what may be
  keeping data from arriving. Under that is a picture of a filled tab,
  labelled as an illustration: it is the public demo app's page load, not
  your application.
- A request has three sub-tabs, **Overview**, **Changes** and **Response**,
  and its head shows no Server or Queries figure.
- **Diagnostics** says *not observed on this page* under Companion.

The panel says *not observed*, never *not installed*. It can only say what
arrived in this page: a companion that is installed but switched off, or one
that does not admit you, looks exactly like none at all.

## Installing it

```bash
composer require --dev wireprobe/companion
```

In the `local` environment that is all: reload your Livewire app with the
panel open and the Server tab fills in. Anywhere else the package stays off
until you enable it and define who may see its data. The package's
documentation covers both:

- [Install](https://github.com/wireprobe/companion#install)
- [Enabling it](https://github.com/wireprobe/companion#enabling-it)
- [The gate](https://github.com/wireprobe/companion/blob/main/docs/gate.md)
- [Troubleshooting](https://github.com/wireprobe/companion/blob/main/docs/troubleshooting.md)

If the tab stays empty after installing, see
[Installed, but the Server tab stays empty](troubleshooting.md#installed-but-the-server-tab-stays-empty).

## What it sends, and to whom

The companion is the only part of Wireprobe that transmits data. It sends
what it measured from your server back to the browser, inside the full-page
response or the Livewire update response your application was already sending,
and the extension reads it from there. [Privacy](privacy.md#the-companion)
says what that means for this extension's promises, and the package's
documentation says
[what is sent and what is not](https://github.com/wireprobe/companion/blob/main/docs/what-is-sent.md).

When the data comes from an environment that is not `local`, the panel says
so on every view that shows it: a line across the top with the environment's
name, as the server reported it, and *the server reports a non-local
environment*.

## What the extension does with it

- **It reads; it never asks.** The data arrives inside the page and inside
  the Livewire responses the panel already observes. The extension makes no
  request to get it.
- **It does not trust it.** Anything in a page can write a block that looks
  like the companion's. The extension checks the data against the payload
  contract and ignores what does not match it. It reads nothing larger than
  128 KB: such a payload is counted in Diagnostics, as *not read*.
- **It shows it as received.** Nothing in a payload can change what the
  extension captures, hides or measures.
- **Mask values** hides the values the companion sent, as it hides every
  other captured value. It changes what is drawn. It is not a security
  boundary: the values are still in the Network tab and available to the
  page's console.

## Versions

Every payload carries the version of the contract it was written to.
Diagnostics shows the one this extension reads, under **Extension ·
companion contract**, and the one the page sent, under **Companion ·
contract**, with *accepted* beside it.

- **An older companion keeps working.** The extension reads every contract
  version it has ever shipped. Updating the extension never requires
  updating the package.
- **A newer companion may be ahead of the extension.** If a payload's
  version is one this extension does not read, none of it is shown, and
  Diagnostics says so: *payload version 2 is not supported by this
  extension — update the extension*. Inside a version it does read, a field
  it does not know is ignored.
- **The package's own version decides nothing.** It is displayed, *as the
  companion reported it*, and compatibility is judged from the contract
  version alone.

Which Laravel, PHP and Livewire versions each release of the package was
tested against is in its README, under
[Releases and compatibility](https://github.com/wireprobe/companion#releases-and-compatibility).
