import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import {
  COMPANION_ACROSS_MAX,
  COMPANION_BINDING_MAX_CHARS,
  COMPANION_BINDINGS_MAX,
  COMPANION_RUNS_MAX,
  COMPANION_COMPONENTS_MAX,
  COMPANION_EFFECTS_MAX,
  COMPANION_MESSAGE_MAX_CHARS,
  COMPANION_MESSAGES_MAX,
  COMPANION_NAME_MAX_CHARS,
  COMPANION_NOTES_MAX,
  COMPANION_ORIGIN_FILE_MAX_CHARS,
  COMPANION_ORIGIN_FILE_PATTERN,
  COMPANION_QUERIES_MAX,
  COMPANION_SQL_MAX_CHARS,
  COMPANION_VALIDATION_MAX,
  COMPANION_VARIANTS_MAX,
  COMPANION_VERSION_MAX_CHARS,
  isCompanionPayload,
} from '../src/protocol';

const ROOT = resolve(__dirname, '..');
type Node = Record<string, unknown>;
const schema = JSON.parse(readFileSync(resolve(ROOT, 'src/protocol/companion.schema.json'), 'utf8')) as Node;
const defs = schema['definitions'] as Record<string, Node>;
const prop = (node: Node, ...path: string[]): Node =>
  path.reduce<Node>((at, key) => (at['properties'] as Record<string, Node>)[key]!, node);

/**
 * The generator reads caps from JSDoc tags on the types; the reader enforces
 * the exported constants. They are written twice, so they are checked here.
 */
describe('the generated schema carries the exported caps', () => {
  const cases: [string, unknown, number][] = [
    ['components', prop(schema, 'components')['maxItems'], COMPANION_COMPONENTS_MAX],
    ['request queries', prop(schema, 'queries')['maxItems'], COMPANION_QUERIES_MAX],
    ['notes', prop(schema, 'notes')['maxItems'], COMPANION_NOTES_MAX],
    ['id', prop(schema, 'id')['maxLength'], COMPANION_NAME_MAX_CHARS],
    ['companion version', prop(schema, 'companion')['maxLength'], COMPANION_VERSION_MAX_CHARS],
    ['app.livewire', prop(defs['CompanionApp']!, 'livewire')['maxLength'], COMPANION_VERSION_MAX_CHARS],
    ['app.env', prop(defs['CompanionApp']!, 'env')['maxLength'], COMPANION_NAME_MAX_CHARS],
    ['component queries', prop(defs['CompanionComponent']!, 'queries')['maxItems'], COMPANION_QUERIES_MAX],
    ['validation', prop(defs['CompanionComponent']!, 'validation')['maxItems'], COMPANION_VALIDATION_MAX],
    ['effects', prop(defs['CompanionComponent']!, 'effects')['maxItems'], COMPANION_EFFECTS_MAX],
    ['component id', prop(defs['CompanionComponent']!, 'id')['maxLength'], COMPANION_NAME_MAX_CHARS],
    ['variants', prop(defs['CompanionOpenQueryRow']!, 'variants')['maxItems'], COMPANION_VARIANTS_MAX],
    ['sql', prop(defs['CompanionOpenQueryRow']!, 'sql')['maxLength'], COMPANION_SQL_MAX_CHARS],
    ['withheld sql', prop(defs['CompanionWithheldQueryRow']!, 'sql')['maxLength'], COMPANION_SQL_MAX_CHARS],
    ['table', prop(defs['CompanionWithheldQueryRow']!, 'table')['maxLength'], COMPANION_NAME_MAX_CHARS],
    ['bindings', prop(defs['CompanionQueryVariant']!, 'bindings')['maxItems'], COMPANION_BINDINGS_MAX],
    ['runs', prop(defs['CompanionOpenQueryRow']!, 'runs')['maxItems'], COMPANION_RUNS_MAX],
    ['withheld runs', prop(defs['CompanionWithheldQueryRow']!, 'runs')['maxItems'], COMPANION_RUNS_MAX],
    ['sample', prop(defs['CompanionQueryVariant']!, 'sample')['maxLength'], COMPANION_SQL_MAX_CHARS],
    ['binding', defs['CompanionBindingString']!['maxLength'], COMPANION_BINDING_MAX_CHARS],
    ['origin file', prop(defs['CompanionOrigin']!, 'file')['maxLength'], COMPANION_ORIGIN_FILE_MAX_CHARS],
    ['across', prop(defs['CompanionRequestQueries']!, 'across')['maxItems'], COMPANION_ACROSS_MAX],
    ['messages', prop(defs['CompanionValidationEntry']!, 'messages')['maxItems'], COMPANION_MESSAGES_MAX],
    ['rules', prop(defs['CompanionValidationEntry']!, 'rules')['maxItems'], COMPANION_MESSAGES_MAX],
    ['message chars', defs['CompanionMessage']!['maxLength'], COMPANION_MESSAGE_MAX_CHARS],
    ['name chars', defs['CompanionName']!['maxLength'], COMPANION_NAME_MAX_CHARS],
    ['note reason', prop(defs['CompanionNote']!, 'reason')['maxLength'], COMPANION_MESSAGE_MAX_CHARS],
  ];
  for (const [label, actual, expected] of cases) {
    it(label, () => expect(actual).toBe(expected));
  }

  it('origin pattern', () => {
    expect(prop(defs['CompanionOrigin']!, 'file')['pattern']).toBe(COMPANION_ORIGIN_FILE_PATTERN);
  });

  it('contract version is a constant, not a range', () => {
    expect(prop(schema, 'v')['const']).toBe(1);
  });

  it('every integer is bounded to the safe range, as the validator requires', () => {
    const integers: Node[] = [];
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      if ((node as Node)['type'] === 'integer') integers.push(node as Node);
      for (const child of Object.values(node)) walk(child);
    };
    walk(schema);
    expect(integers.length).toBeGreaterThanOrEqual(12);
    for (const node of integers) {
      expect(node['maximum']).toBe(Number.MAX_SAFE_INTEGER);
      expect(node['minimum']).toBeGreaterThanOrEqual(-Number.MAX_SAFE_INTEGER);
    }
  });

  it('extra keys are allowed everywhere (back-compat)', () => {
    const text = JSON.stringify(schema);
    expect(text).not.toContain('"additionalProperties":false');
  });
});

describe('golden fixtures — the schema and the TypeScript validator agree', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  for (const [category, expected] of [['valid', true], ['invalid', false]] as const) {
    const dir = resolve(ROOT, 'tests/fixtures/companion', category);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      it(`${category}/${file}`, () => {
        const fixture: unknown = JSON.parse(readFileSync(join(dir, file), 'utf8'));
        expect(validate(fixture), ajv.errorsText(validate.errors)).toBe(expected);
        expect(isCompanionPayload(fixture)).toBe(expected);
      });
    }
  }
});
