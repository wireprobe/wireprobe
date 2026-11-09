# Companion payload fixtures

Hand-written golden payloads for the companion contract
(`src/protocol/companion.ts`). They are JSON because they are data: the test
suite injects them into real demo responses at the network level, and no code
in this repository emits them.

`pnpm build` checks every file here against **both** the generated JSON Schema
(`src/protocol/companion.schema.json`) and the TypeScript validator
`isCompanionPayload`, and fails unless both say `valid/` is valid and
`invalid/` is invalid.

`CHECKSUMS` lists the SHA-256 of the schema and of every fixture in `valid/`
and `invalid/`, in `sha256sum -c` format from the repository root. The
companion vendors those files together with the manifest and checks them
against it; `pnpm build` fails when the manifest is stale. After changing the
schema or a fixture, regenerate it with `pnpm companion:checksums`.

## `valid/`

| File | What it describes |
|---|---|
| `v3-boot.json`, `v4-boot.json` | The document block for the demo's `/harbor` page: every component on it, the cross-component rollup (`across`) for the per-child lookups, and the session lookup/insert withheld as framework credentials. |
| `v3-update.json`, `v4-update.json` | The update for **count cargo** on the Ship log: an N+1 in the action (`count 6, distinct 6`). The v4 one also carries Livewire 4's checksum rate-limiter read of the `cache` table, withheld, before any component is restored. |
| `v3-update-rename.json` | **rename** on the Ship editor with a too-short name: the restoration query of the model-bound property (phase `hydrate`, no application frame so no `origin`) and a validation entry with its rule. |
| `v3-update-provision.json`, `v4-update-provision.json` | **dispatch a job** on the Harbor master: the `jobs` insert withheld as a framework credential, and the job effect. |
| `v3-update-notify.json`, `v4-update-notify.json` | **send a mail** on the Harbor master: the mail effect (its class only — no recipient). The fixture lane answers `provision` and `notify` with these two instead of the default update (`byCall`). |
| `state-*.json` | States the demos never reach, each a real emission from a small synthetic Livewire app (component names `states.*`), copied unchanged except `companion`, set to a release string, and, on a mounted component, `dehydrate_ms` run to the mount finisher as the companion now measures it, so the phases add up to `total_ms`. `state-withheld`: a table withheld by application rule, two credential columns read and written, and the note for an entry that is not a table name. `state-staging-variants`: a non-local environment and an N+1 whose variants list is capped. `state-rows`, `state-many`, `state-across-capped`: the query, component and cross-component caps, each with its note. `state-clipped`: values shortened to fit. `state-form-update`: the validation cap on an update. `state-fault`: the queries collector disabled itself. |
| `contract-edges.json` | Not a demo request: every contract edge in one payload — a raw query grouped with `sample`s, capped variants, a withheld row without `sql`, a credential column, an application rule, an unknown withheld reason, unknown effect and note codes, truncation markers, a negative net memory change, run numbers (`runs`) on a repeated row and a capped list on another. |
| `unknown-keys.json` | A newer companion's extra fields at every level. Valid; the reader drops them. |
| `prototype-keys.json` | `__proto__`, `constructor` and `prototype` as keys and as values. Valid; the reader copies known fields only, and nothing is polluted. |

## `invalid/`

What the reader does with each:

| File | Reader |
|---|---|
| `malformed-*.json` | dropped silently — `malformed-unsafe-integer.json` spells a count above 2^53, which JSON parsing would silently round |
| `foreign-object.json`, `foreign-string.json` | dropped silently — a stranger's value under the key |
| `unknown-v.json` | dropped; Diagnostics says the payload version is not supported |
| `v-object.json` | dropped silently — not a version at all |
| `origin-absolute.json`, `origin-climbing.json` | the `origin` is dropped, the payload kept |
| `over-cap-*.json` | truncated to the cap and marked, the payload kept — `over-cap-runs.json` is `valid/v3-update.json` with 51 run numbers on its N+1 row |

`runs` is an optional field added after the `v: 1` freeze; the `state-*` emissions predate it and
carry none, which is how a payload from an older companion looks.

The demo payloads (`v3-*`, `v4-*`) match what the companion emits on the demos field for
field, ids and measured numbers aside: they leave out what it leaves out — a `false`
truncation flag, an empty `notes` or `across` — and an update carries no session write,
because the update payload is built before the session middleware saves.

The oversized case (over 128 KB) is built in the tests from `valid/v3-update.json`
rather than committed: a file that size is noise in review.
