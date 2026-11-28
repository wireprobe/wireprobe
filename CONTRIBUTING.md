# Contributing to Wireprobe

Thank you for looking. Bug reports, documentation fixes and code are all
welcome. This page says how to build and test the extension, and what a
change has to respect.

The server-side companion package has its own repository,
[wireprobe/companion](https://github.com/wireprobe/companion). Changes to the
package go there.

## Reporting a bug

Open an issue with the bug form. It asks for what
[Troubleshooting → Reporting bugs](docs/troubleshooting.md#reporting-bugs)
lists, most of it read from the panel's **Diagnostics** tab.

A security problem is not reported in an issue: see [SECURITY.md](SECURITY.md).

## Setting up

You need Node.js 20.19 or newer, pnpm 9, and Docker. The demo applications
and every PHP command run in containers.

```bash
scripts/bootstrap.sh   # .env files, pnpm install, demo image + composer install
pnpm dev               # WXT dev mode (Chrome), HMR for the panel
scripts/demo up        # the Livewire 3 demo on DEMO_PORT (v3 | v4 | all)
```

To load a production build into a real browser against a running demo:

```bash
pnpm build             # Chrome + Firefox, with the manifest and bundle checks
pnpm run:chrome        # Chrome + the Livewire 3 demo, throwaway profile
pnpm run:firefox:v4    # Firefox + the Livewire 4 demo
```

Ports resolve shell environment → `.env` → default (8080 and 8081), so
`DEMO_PORT=9000 pnpm run:chrome` works too. [AGENTS.md](AGENTS.md) lists every
command.

## Testing

```bash
pnpm typecheck                           # vue-tsc
pnpm test                                # Vitest unit tests
pnpm e2e                                 # Playwright, against the Livewire 3 demo
DEMO_PORT=8081 DEMO_LIVEWIRE=4 pnpm e2e  # ... against the Livewire 4 demo
```

Playwright runs on the host against the demo container, so bring the matching
demo up first. The extension needs a headed Chrome; it runs on a virtual
display (Xvfb), and `E2E_HEADED=1 pnpm e2e` puts it on your own display to
watch. Continuous integration runs the unit tests, the build and both e2e
lanes on every pull request.

`pnpm zip` and `pnpm zip:firefox` build the release archives and check them;
`pnpm verify:sources` proves that the sources archive builds the same
extension.

## What a change has to respect

[AGENTS.md](AGENTS.md) holds the project's hard constraints, for people and
for coding agents alike. Read it before a larger change. The ones that most
often decide whether a change can be merged:

- **The permissions stay empty.** The production manifest asks for no
  permission, and the build fails if it does. A feature that seems to need
  one is discussed in an issue first.
- **Nothing leaves the browser.** No request to any remote endpoint from any
  part of the extension, no telemetry, no analytics. The build checks the
  built extension for network APIs such as `fetch` and `WebSocket`, and fails
  if it finds one, including one a dependency brings in.
- **Documented Livewire APIs only.** Hooks, interceptors, `Livewire.all()` /
  `find()` and `$wire`. Livewire's internals change between minor releases.
- **Livewire 3 and 4 look the same to the panel.** Version knowledge lives in
  `src/adapters/`; the panel branches on what was observed, never on the
  version.
- **Every message is typed first.** `src/protocol/` describes every frame that
  crosses a boundary.

## Commits and pull requests

- Keep a commit to one logical step, with a short message that says what
  changed.
- `pnpm typecheck` and `pnpm test` pass on every commit.
- A change to what the panel shows comes with a test, and with the matching
  change in `docs/` when the docs describe it.
- For anything larger than a fix, open an issue before the pull request, so
  the approach can be agreed before the work is done.

## About the references in the code

Comments cite section numbers (`§6`), milestone numbers (`M5.4`) and decision
records (`ADR-0010`). They point into the maintainers' engineering notes,
which are kept privately. A comment should still make sense without them; if
one does not, that is worth an issue.

## Licence

Contributions are accepted under the project's [MIT licence](LICENSE).
