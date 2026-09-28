/**
 * The companion payload's JSON Schema, GENERATED from the TypeScript types in
 * `src/protocol/companion.ts` — the types are the contract, the schema is the
 * artifact the companion's own repository vendors and checks its emission
 * against.
 *
 * Generator: `ts-json-schema-generator`, pinned at 2.4.0 — the last release
 * that runs on Node 20 (2.5+ requires Node 22, and the development host runs
 * 20.19) and that accepts the TypeScript already in the tree. It reads the
 * caps from JSDoc tags (`@maxLength`, `@maxItems`, `@minimum`, `@pattern`,
 * `@asType integer`) on the types themselves, so the schema and the types
 * cannot say two different things about a field; a unit test holds those
 * tags to the exported cap constants.
 *
 * What the schema does NOT express is listed in KNOWN_SCHEMA_GAPS below and
 * written into the schema's own `$comment`, so a reader of either file finds
 * it.
 */

import { createGenerator } from 'ts-json-schema-generator';

export const SCHEMA_PATH = 'src/protocol/companion.schema.json';
export const TYPES_PATH = 'src/protocol/companion.ts';

export const KNOWN_SCHEMA_GAPS = [
  'Byte size: a payload over COMPANION_PAYLOAD_MAX_BYTES (128 KB, UTF-8) is dropped whole by the reader; JSON Schema cannot measure serialized size.',
  'Cross-field rules are not expressed: mount_ms and hydrate_ms are exclusive; view_ms lies inside render_ms; distinct <= count; the variants\' counts sum to the row count unless variants_truncated; parent appears only on a component this request mounted.',
  'A phase that did not happen is omitted, never 0 — a zero timing is valid here and means a phase that took no measurable time.',
  'String caps count code points, as JSON Schema does; the reader truncates an over-cap string with a trailing ellipsis rather than dropping the payload.',
  'List caps (maxItems) are the extension\'s backstop: over them, the reader keeps the first items (largest count first for variants and across) and sets the level\'s truncated marker.',
  'An origin that fails the pattern is dropped by the reader; its row is kept.',
];

export function generateSchema() {
  const schema = createGenerator({
    path: TYPES_PATH,
    tsconfig: 'tsconfig.json',
    type: 'CompanionPayload',
    // Back-compat: a newer companion may add fields; they validate and the
    // reader drops them.
    additionalProperties: true,
    skipTypeCheck: true,
    topRef: false,
    expose: 'export',
    jsDoc: 'extended',
    sortProps: true,
  }).createSchema('CompanionPayload');

  const { $schema, ...rest } = schema;
  return {
    $schema,
    title: 'Wireprobe companion payload, contract v1',
    $comment: [
      `GENERATED from ${TYPES_PATH} by scripts/companion-fixtures/generate-schema.mjs — do not edit by hand.`,
      'Known schema gaps:',
      ...KNOWN_SCHEMA_GAPS.map((gap) => `- ${gap}`),
    ].join('\n'),
    ...rest,
  };
}

export const serializeSchema = (schema) => `${JSON.stringify(schema, null, 2)}\n`;
