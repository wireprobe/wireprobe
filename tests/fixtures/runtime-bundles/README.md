# Bundle excerpts

Verbatim line excerpts of `livewire/livewire`'s `dist/livewire.js` at four
releases — the two majors' first releases and the two the demos pin. Nothing
is rewritten; these are the lines the runtime-pin extractors match, lifted out
of the real bundle, plus the whole `var aliases = {…}` block.

They exist so the extractors have a test that does not need the network and
does not commit a megabyte of vendor JS. `tests/runtime-pins.test.ts` asserts
each one extracts exactly what `scripts/runtime-pins/corpus.json` records for
that release, which is what keeps the excerpt honest: if it ever stopped
representing the full bundle, that test fails.

To regenerate after adding a release, run `pnpm corpus` first (the builder
caches full bundles under `.runtime-pins-cache/`), then keep the lines matching
the extractor patterns in `scripts/runtime-pins/extract.mjs`.
