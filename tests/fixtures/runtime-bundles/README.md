# Bundle excerpts

Verbatim line excerpts of `livewire/livewire`'s `dist/livewire.js` at four
releases — the two majors' first releases and the two the demos pin. Nothing is
rewritten; these are the lines the runtime-pin extractors match, lifted out of
the real bundle, plus the whole `var aliases = {…}` block.

They exist so the extractors have a test that needs neither the network nor a
megabyte of vendor JS in the repository.

`tests/runtime-pins.test.ts` asserts each excerpt extracts to exactly what
`scripts/runtime-pins/corpus.json` records for that release — built from the
FULL file. That is what keeps a trimmed fixture honest: if it ever stopped
representing the bundle it came from, that test fails.

## Regenerating

```
pnpm corpus                                  # caches full bundles under .runtime-pins-cache/
node scripts/runtime-pins/build-fixtures.mjs
```

Add a pattern to `build-fixtures.mjs` whenever you add an extractor, or the new
extractor will read an excerpt that never contained its input.
