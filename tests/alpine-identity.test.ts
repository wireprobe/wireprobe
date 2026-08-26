// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import { isAlpineScopeForest } from '../src/protocol';
import {
  alpineScopeName,
  captureAlpineScopes,
  isScopeIdentifier,
  peekScopeKey,
  readScopePath,
  resetScopeKeys,
  resolveScopeElement,
  scopeKeyFor,
  SCOPE_GONE,
  type AlpineRuntime,
} from '../src/shared/alpine';
import { elementLabel, scopeSelector } from '../src/shared/dom/element-label';
import { isSerializedStub } from '../src/shared/serialization';

const mergedProxy = (values: Record<string, unknown>): Record<string, unknown> =>
  new Proxy({}, {
    ownKeys: () => Reflect.ownKeys(values),
    getOwnPropertyDescriptor: () => undefined,
    get: (_target, property) => Reflect.get(values, property),
  });

/** Alpine's merged read: a child sees its own keys and its ancestors'. */
function runtime(pairs: [Element, Record<string, unknown>][]): AlpineRuntime {
  const proxies = new Map(pairs.map(([element, values]) => [element, mergedProxy(values)]));
  return { $data: (element) => proxies.get(element) };
}

beforeEach(() => {
  resetScopeKeys();
  document.body.innerHTML = `
    <div wire:id="c1">
      <div id="wrapper" x-data>
        <div id="details" class="card mb-3 invoice-details" x-data="invoiceDetails">
          <fieldset id="taxes" x-data="invoiceTaxes"></fieldset>
        </div>
      </div>
    </div>
  `;
});

describe('scope identity', () => {
  it('mints one key per element and returns the same key on every later sight', () => {
    const details = document.querySelector('#details')!;
    const taxes = document.querySelector('#taxes')!;

    expect(peekScopeKey(details)).toBeUndefined(); // a peek never mints
    const first = scopeKeyFor(details);
    expect(scopeKeyFor(details)).toBe(first);
    expect(peekScopeKey(details)).toBe(first);
    expect(scopeKeyFor(taxes)).not.toBe(first);
  });

  it('keeps a scope key across captures, and gives a replaced element a new one', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const details = document.querySelector('#details')!;
    const alpine = runtime([
      [document.querySelector('#wrapper')!, {}],
      [details, { busy: false }],
      [document.querySelector('#taxes')!, { vat: 24 }],
    ]);

    const first = captureAlpineScopes(root, 'c1', alpine)!;
    const second = captureAlpineScopes(root, 'c1', alpine)!;
    expect(second.scopes.map((s) => s.key)).toEqual(first.scopes.map((s) => s.key));

    // A morph that REPLACES the element is a different scope, and says so.
    const replacement = details.cloneNode(true) as Element;
    details.replaceWith(replacement);
    const third = captureAlpineScopes(
      root,
      'c1',
      runtime([
        [document.querySelector('#wrapper')!, {}],
        [replacement, { busy: false }],
        [document.querySelector('#taxes')!, { vat: 24 }],
      ]),
    )!;
    expect(third.scopes[1]!.key).not.toBe(first.scopes[1]!.key);
    expect(third.scopes[0]!.key).toBe(first.scopes[0]!.key); // untouched ancestor keeps its own
  });

  it('emits a forest whose keys are unique, and the validator rejects one where they are not', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const forest = captureAlpineScopes(
      root,
      'c1',
      runtime([
        [document.querySelector('#wrapper')!, {}],
        [document.querySelector('#details')!, { busy: false }],
        [document.querySelector('#taxes')!, { vat: 24 }],
      ]),
    )!;
    expect(new Set(forest.scopes.map((s) => s.key)).size).toBe(forest.scopes.length);
    expect(isAlpineScopeForest(forest)).toBe(true);

    const collided = {
      ...forest,
      scopes: forest.scopes.map((scope) => ({ ...scope, key: 'same' })),
    };
    expect(isAlpineScopeForest(collided)).toBe(false);

    const keyless = {
      ...forest,
      scopes: forest.scopes.map(({ key: _key, ...rest }) => rest),
    };
    expect(isAlpineScopeForest(keyless)).toBe(false);
  });
});

describe('scope naming', () => {
  it('reads the x-data expression, and leaves a bare x-data unnamed', () => {
    expect(alpineScopeName(document.querySelector('#details')!)).toBe('invoiceDetails');
    expect(alpineScopeName(document.querySelector('#taxes')!)).toBe('invoiceTaxes');
    expect(alpineScopeName(document.querySelector('#wrapper')!)).toBeUndefined();
  });

  it('collapses whitespace, bounds length, and distinguishes an identifier from an expression', () => {
    const element = document.createElement('div');
    element.setAttribute('x-data', '{\n  label: "initial",\n  open: false\n}');
    expect(alpineScopeName(element)).toBe('{ label: "initial", open: false }');
    expect(isScopeIdentifier(alpineScopeName(element)!)).toBe(false);

    element.setAttribute('x-data', `{ blob: '${'x'.repeat(400)}' }`);
    const bounded = alpineScopeName(element)!;
    expect(bounded.length).toBeLessThanOrEqual(121);
    expect(bounded.endsWith('…')).toBe(true);

    expect(isScopeIdentifier('invoiceDetails')).toBe(true);
    expect(isScopeIdentifier('invoiceDetails()')).toBe(true);
    expect(isScopeIdentifier('{ open: false }')).toBe(false);
  });

  it('keeps the whole class list in a scope selector and only three in the overview label', () => {
    const details = document.querySelector('#details')!;
    expect(scopeSelector(details)).toBe('div#details.card.mb-3.invoice-details');
    expect(elementLabel(details)).toBe('div#details.card.mb-3.invoice-details');

    const utility = document.createElement('div');
    utility.setAttribute('class', 'flex items-center gap-2 rounded border px-4 invoice-row');
    expect(elementLabel(utility)).toBe('div.flex.items-center.gap-2');
    expect(scopeSelector(utility)).toContain('.invoice-row');
  });

  it('carries the name and the full selector into the captured scope', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const forest = captureAlpineScopes(
      root,
      'c1',
      runtime([
        [document.querySelector('#wrapper')!, {}],
        [document.querySelector('#details')!, { busy: false }],
        [document.querySelector('#taxes')!, { vat: 24 }],
      ]),
    )!;
    expect(forest.scopes.map((scope) => scope.name)).toEqual([
      undefined,
      'invoiceDetails',
      'invoiceTaxes',
    ]);
    expect(forest.scopes[1]!.label).toBe('div#details.card.mb-3.invoice-details');
  });
});

describe('scope-addressed reads', () => {
  it('resolves a live scope by key and returns the value at a path', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const details = document.querySelector('#details')!;
    const alpine = runtime([
      [document.querySelector('#wrapper')!, {}],
      [details, { rows: [{ id: 1, label: 'first' }, { id: 2, label: 'second' }] }],
      [document.querySelector('#taxes')!, { vat: 24 }],
    ]);
    const forest = captureAlpineScopes(root, 'c1', alpine)!;
    const key = forest.scopes[1]!.key;

    expect(resolveScopeElement(root, key)).toBe(details);
    const read = readScopePath(root, key, 'rows', alpine);
    expect(read.ok).toBe(true);
    expect(read.ok && read.value).toEqual([
      { id: 1, label: 'first' },
      { id: 2, label: 'second' },
    ]);
    const deep = readScopePath(root, key, 'rows.1.label', alpine);
    expect(deep.ok && deep.value).toBe('second');
  });

  it('fails honestly for a scope that left the page rather than answering with a neighbour', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const details = document.querySelector('#details')!;
    const taxes = document.querySelector('#taxes')!;
    const alpine = runtime([
      [document.querySelector('#wrapper')!, {}],
      [details, { mine: 'details' }],
      [taxes, { mine: 'taxes' }],
    ]);
    const forest = captureAlpineScopes(root, 'c1', alpine)!;
    const detailsKey = forest.scopes[1]!.key;

    details.remove();
    const read = readScopePath(root, detailsKey, 'mine', alpine);
    expect(read.ok).toBe(false);
    expect(read.ok === false && read.error).toBe(SCOPE_GONE);
    // An index would have resolved to whatever now sits at position 1.
    expect(resolveScopeElement(root, detailsKey)).toBeNull();
  });

  it('guards every segment: a throwing getter and a missing path both fail locally', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const details = document.querySelector('#details')!;
    const values: Record<string, unknown> = { ok: 1 };
    Object.defineProperty(values, 'broken', {
      enumerable: true,
      get() { throw new Error('read failed'); },
    });
    const alpine = runtime([
      [document.querySelector('#wrapper')!, {}],
      [details, values],
      [document.querySelector('#taxes')!, {}],
    ]);
    const key = captureAlpineScopes(root, 'c1', alpine)!.scopes[1]!.key;

    expect(readScopePath(root, key, 'broken', alpine).ok).toBe(false);
    expect(readScopePath(root, key, 'missing', alpine).ok).toBe(false);
    expect(readScopePath(root, key, 'ok.deeper', alpine).ok).toBe(false);
    expect(readScopePath(root, 'sNope', 'ok', alpine).ok).toBe(false);
    expect(readScopePath(root, key, 'ok', { $data: undefined }).ok).toBe(false);
  });

  it('serializes an unsupported value at the path into a stub rather than failing', () => {
    const root = document.querySelector('[wire\\:id="c1"]')!;
    const details = document.querySelector('#details')!;
    const alpine = runtime([
      [document.querySelector('#wrapper')!, {}],
      [details, { node: document.body }],
      [document.querySelector('#taxes')!, {}],
    ]);
    const key = captureAlpineScopes(root, 'c1', alpine)!.scopes[1]!.key;
    const read = readScopePath(root, key, 'node', alpine);
    expect(read.ok).toBe(true);
    expect(read.ok && isSerializedStub(read.value)).toBe(true);
  });
});
