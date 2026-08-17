# Wireprobe

Browser DevTools extension for Laravel Livewire (v3 + v4): component tree, live state editing, commit/request timeline, payload inspector. The server-side companion package (`Wireprobe\Companion`) lives in its own repo and is out of scope here — `src/companion/` only reads its `__wireprobe` payload passively.

Architecture is authoritative in the engineering spec (`architecture.md`), which lives **outside this repository** together with the rest of the engineering docs; the untracked `AGENTS.local.md` beside this file holds the local paths. Read the spec sections relevant to what you're touching **before** writing code:
- §0 naming, §1 runtime contexts & bridge — required for any extension work
- §2 version adapter — required before touching Livewire integration
- §3 feature/data map + companion payload contract
- §4 manifest & permissions
- §6 message protocol

Milestone briefs live beside the spec (see `AGENTS.local.md`). Work on exactly one milestone per session; do not scaffold ahead.

## Stack (locked — do not substitute)

- **Extension**: WXT (pin ^0.20, `publicDir: "public"` set explicitly), TypeScript (strict), Vue 3 + Pinia + Tailwind for the devtools panel. Both targets are MV3 — **configure the Firefox MV3 target explicitly in `wxt.config.ts`** (WXT defaults Firefox to MV2; an MV2 Firefox artifact is a build failure). Firefox ≥128 is enforced via `browser_specific_settings.gecko.strict_min_version: "128.0"`; there is no older-Firefox fallback. Firefox's MV3 background is an **event page** (`background.scripts`, no service worker) — background code must not rely on service-worker-specific globals
- **Repo structure (FROZEN — see spec §5.2)**: extension at repo root (`src/` is the WXT root); `e2e/` is the only second pnpm workspace; `demo/` (Laravel, runs in Docker only) is PHP, not a workspace. The companion package lives in a **separate repo** — never add companion package code here; `src/companion/` is only the passive `__wireprobe` payload reader. Do not reorganize directories — propose an ADR (kept beside the spec) instead
- **Tests**: Vitest (unit), Playwright (e2e, loads unpacked extension against the demo app)
- **PHP side (demo app)**: Laravel 13 (`laravel/framework: ^13.8`) with Livewire 3/4; the companion package (`Wireprobe\Companion`) is out of scope for this repo

## Hard constraints

1. `manifest.json` **`permissions` array stays empty in production build output** (`pnpm build`, verified in CI). No `storage`, `webRequest`, `tabs`, `scripting`. WXT's dev server injects `tabs`/`scripting` into development builds for HMR — expected and allowed; never add permissions in the source config. Content script matches `<all_urls>` with `world: "MAIN"` for the page agent — that is the only footprint. If a feature seems to need a permission, stop and flag it instead of adding it.
2. `src/protocol/` is the **single source of truth** for every frame and event crossing any boundary (page agent ↔ bridge ↔ background ↔ panel). Never send an ad-hoc message; add/modify the type first. Application envelope is `{ pv, kind, data }` — **no tabId inside any frame, including `hello`**; tab routing is transport metadata resolved in the background (`port.sender.tab.id` for content ports; the panel encodes its inspected tabId in its Port name, `wireprobe-panel:<tabId>`). The page agent owns batching and sequencing — `agent:announce`/`sync:full` carry its random `sessionId`, `evt` batches carry `(sessionId, seq)`, and `sync:full` carries the `throughSeq` watermark; the bridge only validates and relays, and `hello` is panel-originated and never carries session data (spec §6). Replayable data always travels as normalized event types inside `evt` — including `pro:data` and `page:navigated` — never as standalone frames; transport-control messages (`ctl:*`) are typed in `src/protocol/` but are transport-layer only (spec §6).
3. Livewire integration uses **documented public APIs only**: `Livewire.hook()` (v3), interceptors (v4), `Livewire.all()/find()`, `$wire`. Never reach into undocumented internals — they change between minor releases.
4. Never read `wire:snapshot` DOM attributes for live **values** (stale after hydration) — live state comes from the component object / `$wire`. Exception: a one-time parse at component init for **type-badge metadata only**; thereafter metadata refreshes from commit response payloads observed via documented hooks (spec §2.2).
5. All data stays local. No fetch/XHR to any remote endpoint from any extension context. No telemetry, no analytics, no license checks in the extension.
6. Naming: brand "Wireprobe" in prose/UI, `wireprobe` in identifiers, `Wireprobe\` PHP namespace, `__wireprobe` payload key. Never "WireProbe". "Livewire" only descriptively, never in product/package/domain names.
7. Serialization discipline (spec §2.2): depth limit 6, 10 KB per-property cap, stubs + lazy fetch for oversized values, cycle-safe.
8. `__wireprobe` data (response key or `data-wireprobe` script tag) is **untrusted page-origin input**: schema-validate and size-cap it in the page agent before it enters the protocol; drop malformed/oversized payloads silently (spec §3.1).
9. **This repo is public-bound.** Every file in it must be publishable: no secrets, tokens, license logic, companion internals, roadmap or business detail, or customer data — never, not even transiently. `docs/` contains **user-level documentation only** (livewire/livewire-style guides: install, use, troubleshoot, privacy); engineering specs, milestone briefs, ADRs, and decision records live outside this repository (`AGENTS.local.md` has the paths). The working git history is private and is replaced by a fresh public history at release — the publication procedure lives beside the spec; never add a public remote without following it.

## Local layout note

This repo may be checked out as one of several git worktrees under an umbrella directory (see spec §5.3). Never hardcode absolute paths; ports come from `.env` (`WXT_PORT`, `DEMO_PORT` — defaults in `.env.example`); `scripts/bootstrap.sh` prepares a fresh worktree.

## Commands

```bash
pnpm install
pnpm dev            # WXT dev mode (Chrome), HMR for panel
pnpm build          # production build: chrome + firefox outputs
pnpm test           # Vitest unit tests
pnpm e2e            # Playwright, native on host, against the demo container (requires scripts/demo up)
# demo app:
# demo app — the host has NO PHP; everything PHP goes through Docker:
scripts/bootstrap.sh        # once per worktree: .env files, pnpm install, demo image + composer install
scripts/demo up             # serve demo (Livewire v3 fixtures) on DEMO_PORT
scripts/php artisan …       # any artisan command, in the container
scripts/composer …          # composer, in the container
```

## Working style

- After each meaningful change: `pnpm test` and typecheck must pass before moving on. Then commit.
- Do not make oversized commits.
- Commit at each meaningful or logical step.
- Bridge/agent messages are security-relevant: the origin token is anti-collision, not security (spec §1.2 threat model) — the real rules: schema-validate every inbound frame, and never accept `cmd:*` frames from the page side (panel Port only).
- Ports do **not** auto-reconnect and an open Port does not keep the background alive (Chrome SW idle-kill; Firefox event-page unload) — treat `port.onDisconnect` as routine, but never reconnect unconditionally: the bridge connects **on demand**, treats panel-attachment as Port-scoped (reset on every disconnect; a finite reconnect burst only if the dying Port was attached or frames are pending — never replenished by merely connecting — then dormant until `ctl:wake` or the next frame), and swallows expected `tabs.sendMessage` "no receiving end" rejections — an idle tab that wakes the background in a loop is a bug (spec §6). The panel always reconnects with backoff and re-syncs via `sync:request` — and it owns the wake-exhaustion latch: background restarts never re-arm wake retries (spec §6). Port creation is not liveness: the background acks every fresh Port (`ctl:ack`); queues flush only after the ack, and a Port that stays silent past the liveness window is recycled — a wedged worker (stuck STARTING) yields connectable-but-dead Ports (spec §6).
- v3 and v4 adapters emit the same normalized events; the panel must never branch on Livewire version — only on event availability.
- When a milestone's acceptance criteria (in its milestone brief) are met, stop and summarize; do not start the next milestone unprompted.
