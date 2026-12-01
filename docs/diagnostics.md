# Diagnostics

![The Diagnostics tab: the Session, Extension, Companion, Runtime coverage and Connection log sections](images/diagnostics.webp)

**Diagnostics** is where Wireprobe says what it knows about its own
situation: which page it is connected to, which Livewire and Alpine it
found, what this build of the extension can read, whether the optional
companion package has been heard from, and what happened to the connection.

It is also the page to copy from when you report a bug: **Copy for a bug
report**, under [Extension](#extension), puts it on the clipboard as text.

Wireprobe states only what it observed. Where it cannot know something, the
row says so instead of guessing, and that is why several rows below read
*not identified*, *not observed* or *nothing reported*.

## Session

| Row | What it is |
|---|---|
| **session id** | An identifier the page agent makes up when the document loads. A new one means a new document: a full reload replaces it, a `wire:navigate` visit does not. It has a copy button |
| **Livewire version** | The major version detected, `v3` or `v4`. On Livewire 2 or older it reads *v2 or older* and *unsupported — detection only* |
| **Livewire release** | The exact release, where it can be known. See below |
| **Alpine version** | The version Alpine itself reports |
| **components** | How many Livewire components the panel has registered |
| **page scan** | The `wire:id` roots on the page against the components registered, as *11 / 11*. A difference means a component was missed; see [A component I expected is missing](troubleshooting.md#a-component-i-expected-is-missing) |
| **buffered events** and **buffered size** | How much activity the panel is holding. The history keeps the most recent 500 events, or about 4 MB of them, whichever comes first, and drops the oldest first |
| **panel preferences** | *saved in this browser*, or *in memory only* when the browser does not let the panel keep them; then split positions, filters and the theme reset each time the panel opens |

### The Livewire release

Livewire publishes no version number to the browser, so the release is
worked out. The row says how:

- *identified from the bundle it loaded*: from the byte length of the
  Livewire bundle and the `?id=` value on its script URL, both of which the
  browser recorded when it fetched the page. Wireprobe makes no request for
  this.
- *reported by the companion*: the [companion package](companion.md) knows
  the installed version and sent it. When it is present, it wins.
- a range, such as `3.7.5–3.7.9`, with *these releases ship an identical
  bundle — nothing here can tell them apart*.
- *not identified*, with the reason. [Troubleshooting](troubleshooting.md#diagnostics-says-the-livewire-release-is-not-identified)
  explains each one.

[Installation](installation.md#the-release-diagnostics-shows) has the full
account.

## Extension

| Row | What it is |
|---|---|
| **version** | This build of Wireprobe |
| **build target** | `chrome` or `firefox` |
| **companion contract** | The payload versions this build reads. An older companion always keeps working; see [Versions](companion.md#versions) |
| **theme** | The one row you set: **Auto**, **Light** or **Dark**. Auto, the default, *follows DevTools*. Light or Dark is *chosen here* and wins over DevTools at once; it is saved with the other panel preferences, and Auto gives it up again |

Under the rows are three links: **Documentation**, **Report an issue** and
**Privacy**. They open in a browser tab when you click them. The panel
itself requests nothing.

Beside them, **Copy for a bug report** copies this tab as text, ready to
paste into an issue. The session id, the site's name and the paths of visited
pages are left out of the copy.

## Companion

What has arrived from the [companion package](companion.md) in this
document. The first row is the one that matters:

- **status · observed on this page**: at least one response carried data.
- **status · not observed on this page**: none has. The section then lists
  the possible causes and the command that tells them apart,
  `php artisan wireprobe:status`. It is the same list the empty Server tab
  shows. [Troubleshooting](troubleshooting.md#installed-but-the-server-tab-stays-empty)
  goes through them.

The wording is deliberate. The extension can say what arrived here; it
cannot say whether a package is installed.

Once data has been observed, the section adds:

| Row | What it is |
|---|---|
| **contract** | The payload's version, with *accepted*. If this build cannot read it, the row says *payload version 2 is not supported by this extension — update the extension* |
| **last payload** | When the newest one arrived |
| **package version** | The package's version, as the server reported it. Displayed only; nothing is decided from it |
| **environment** | The application's environment, and whether `app.debug` is on. Outside `local` a warning line sits above the section |
| **Laravel version**, **PHP version** | As the server reported them |
| **phases seen** | `boot` is a page load, `update` is a Livewire request |
| **last payload size** | The size of the newest payload |
| **truncation** | *none*, or *cut to fit* when a list in the last payload was cut to its cap |
| **caps hit** | Which of the package's limits fired, when any did |
| **not read** | How many payloads were larger than this extension reads (128 KB) and were left unread |

Under the rows are the package's **notes** from the last payload, each
with its code and its sentence: what it cut, skipped or could not measure.

## Runtime coverage

Wireprobe works with every Livewire 3.x and 4.x release, but not every
release provides everything it reads. Where one does not, the feature is
absent instead of broken, and this section names it:

- **morph durations** — *this runtime does not report when a morph
  completes*;
- **live state watching** — *without Alpine, state that moves with no
  request and no event is not observed*;
- **request capture** — *no documented capture path is installed on this
  runtime*.

*nothing reported* means nothing has been observed to be missing. It is not
a promise that everything works, only that nothing has shown otherwise.

The section never tells you to upgrade. It reports what was observed in the
page, not what a version number implies: the release under Session is
identified where it can be, and nothing is decided from it.

## Connection log

A read-only list of what happened to the panel's connection:

- **synced** — the panel caught up with the page. A run of syncs is counted
  on one line, as `synced (throughSeq 7) · 3 times since 14:44:41`,
  because on an idle page the browser stops the idle extension and the
  panel syncs again each time it reconnects.
- **page navigated** — a `wire:navigate` visit, with the path.
- **session replaced — page fully reloaded** — a full page load, with the
  path when the browser gives it. Everything the panel held belonged to the
  old document and is cleared.
- **page inaccessible or not connected** — nothing of Wireprobe is
  listening in the tab; see [Troubleshooting](troubleshooting.md#the-panel-says-page-inaccessible-or-not-connected).

When the tab loads a different site the log starts over, and its first line
names the site. That is the one place the panel names a site's origin.

## For a bug report

Press **Copy for a bug report**, under [Extension](#extension), and paste the
result into the report. It carries what makes most reports answerable:

- the **extension's version**, its **build target** and your browser;
- the **Livewire release**, with the line that says how it was identified;
- the companion's **package version** and **contract**, if the package is
  installed;
- **runtime coverage** and the **connection log**.

See [Reporting bugs](troubleshooting.md#reporting-bugs).
