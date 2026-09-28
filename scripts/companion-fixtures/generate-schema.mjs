#!/usr/bin/env node
/**
 * Regenerates `src/protocol/companion.schema.json` from the payload types.
 * Run it after changing `src/protocol/companion.ts`; `pnpm build` fails until
 * the committed schema matches a fresh generation.
 *
 *   node scripts/companion-fixtures/generate-schema.mjs
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateSchema, SCHEMA_PATH, serializeSchema } from './schema.mjs';

writeFileSync(resolve(process.cwd(), SCHEMA_PATH), serializeSchema(generateSchema()));
console.log(`wrote ${SCHEMA_PATH}`);
