// @vitest-environment happy-dom
/**
 * Runtime coverage (M5.4 §7, ADR-0009 §5) — the panel must be able to say
 * "this runtime does not provide X" and must never say more than that.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RUNTIME_COVERAGE_KEYS,
  agentAnnounce,
  isNormalizedEvent,
  isRuntimeCoverageKey,
  isFrame,
  runtimeCoverage,
  syncFull,
} from '../src/protocol';
import { RuntimeCoverage } from '../src/shared/coverage';
import { ComponentRegistry } from '../src/adapters/livewire/registry';
import { createV3Adapter } from '../src/adapters/livewire/v3';
import { FakeV3Livewire, type FakeV3Component } from './fixtures/v3-hooks';

describe('the runtime:coverage event shape', () => {
  it('validates a well-formed event and rejects an out-of-set key', () => {
    expect(isNormalizedEvent(runtimeCoverage(1, ['morphDurations']))).toBe(true);
    expect(isNormalizedEvent({ type: 'runtime:coverage', ts: 1, unavailable: [] })).toBe(true);
    expect(isNormalizedEvent({ type: 'runtime:coverage', ts: 1, unavailable: ['invented'] })).toBe(false);
    expect(isNormalizedEvent({ type: 'runtime:coverage', ts: 1 })).toBe(false);
  });

  it('keeps the key set closed, so the agent cannot grow it at runtime', () => {
    expect([...RUNTIME_COVERAGE_KEYS]).toStrictEqual([
      'morphDurations',
      'reactiveStateWatch',
      'requestCapture',
    ]);
    expect(isRuntimeCoverageKey('morphDurations')).toBe(true);
    expect(isRuntimeCoverageKey('somethingElse')).toBe(false);
  });

  it('rides sync:full as current state, the way registry:scan does', () => {
    const withCoverage = syncFull('s', 0, [], [], undefined, ['requestCapture']);
    expect(withCoverage.data.coverage).toStrictEqual(['requestCapture']);
    expect(isFrame(withCoverage)).toBe(true);

    // An EMPTY set is a report; `undefined` is the absence of one, and the two
    // must stay distinguishable on the wire.
    expect(syncFull('s', 0, [], [], undefined, []).data.coverage).toStrictEqual([]);
    expect('coverage' in syncFull('s', 0, [], []).data).toBe(false);

    expect(isFrame({ ...withCoverage, data: { ...withCoverage.data, coverage: ['nope'] } })).toBe(false);
  });

  it('is additive: an older sync:full without coverage still validates', () => {
    expect(isFrame(syncFull('s', 3, [], []))).toBe(true);
  });
});

describe('RuntimeCoverage tracking', () => {
  it('reports a change once and stays quiet while the fact repeats', () => {
    const coverage = new RuntimeCoverage();
    expect(coverage.report('morphDurations', false)).toStrictEqual(['morphDurations']);
    // An adapter reports on every morph; only the first is an event.
    expect(coverage.report('morphDurations', false)).toBeNull();
    expect(coverage.report('morphDurations', false)).toBeNull();
  });

  it('clears a key when the capability turns out to be there', () => {
    const coverage = new RuntimeCoverage();
    coverage.report('morphDurations', false);
    expect(coverage.report('morphDurations', true)).toStrictEqual([]);
    expect(coverage.snapshot()).toStrictEqual([]);
  });

  // "Absent" has to mean "nothing has shown this is missing" — which covers
  // both "it works" and "we have not learned yet" — or the panel would be
  // promising something it cannot observe.
  it('never records availability, so a working key produces no report at all', () => {
    const coverage = new RuntimeCoverage();
    expect(coverage.report('requestCapture', true)).toBeNull();
    expect(coverage.snapshot()).toStrictEqual([]);
  });

  it('tracks keys independently', () => {
    const coverage = new RuntimeCoverage();
    coverage.report('morphDurations', false);
    expect(coverage.report('reactiveStateWatch', false)).toStrictEqual([
      'morphDurations',
      'reactiveStateWatch',
    ]);
    coverage.report('morphDurations', true);
    expect(coverage.snapshot()).toStrictEqual(['reactiveStateWatch']);
  });
});

describe('the Diagnostics copy (M5.3 §2 rule, applied to §7)', () => {
  const view = readFileSync(
    resolve(__dirname, '../src/entrypoints/panel/views/DiagnosticsView.vue'),
    'utf8',
  );
  const copyBlock = view.slice(view.indexOf('const COVERAGE_COPY'), view.indexOf('const coverageRows'));

  it('carries a line for every key in the closed set', () => {
    for (const key of RUNTIME_COVERAGE_KEYS) expect(copyBlock).toContain(key);
  });

  // A trigger the panel never saw is one it cannot know it missed, so any
  // claim about the value on screen would be a guess dressed as a fact.
  it('makes no staleness claim about anything displayed', () => {
    expect(copyBlock).not.toMatch(/\bstale\b|\bout of date\b|\bmay be old\b|\bmight not be current\b/i);
  });

  // The panel does not know a minor version and must never write as if it did.
  it('names no Livewire or Alpine version', () => {
    expect(copyBlock).not.toMatch(/\b\d+\.\d+\.\d+\b/);
    expect(copyBlock).not.toMatch(/\bupgrade\b|\bolder version\b|\bnewer version\b/i);
  });

  it('does not promise that anything else works', () => {
    // Rendered copy only — the template's own comments discuss the phrases
    // being banned, and a comment is not something a reader ever sees.
    const template = view.slice(view.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '');
    expect(template).toContain('Nothing on this runtime has been observed to be unavailable.');
    expect(template).not.toMatch(/everything (is )?work|all (features|capabilities) (are )?available/i);
  });
});

/**
 * The v3 morph observation, end to end through the adapter — the case that
 * motivated §7. `morphed` did not exist before Livewire 3.5.11, and
 * `Livewire.hook()` validates no names, so on an older runtime the listener is
 * accepted and never called: durations never appear and nothing says why.
 */
describe('the v3 adapter observes a missing morphed hook', () => {
  const install = (): { lw: FakeV3Livewire; reported: [string, boolean][] } => {
    const lw = new FakeV3Livewire();
    const reported: [string, boolean][] = [];
    const registry = new ComponentRegistry({});
    createV3Adapter().install({
      emit: () => {},
      registry,
      livewire: lw,
      reportCoverage: (key, available) => reported.push([key, available]),
    });
    return { lw, reported };
  };

  const component = (lw: FakeV3Livewire, id: string): FakeV3Component => {
    const el = document.createElement('div');
    el.setAttribute('wire:id', id);
    document.body.append(el);
    const made: FakeV3Component = { id, name: 'probe', el, $wire: {} };
    lw.components.push(made);
    return made;
  };

  it('reports morph durations unavailable only after repeated unpaired morphs', () => {
    const { lw, reported } = install();
    const probe = component(lw, 'm1');

    lw.triggerMorph(probe);
    lw.triggerMorph(probe);
    // Two could be a race with a slow morph; the threshold is deliberately
    // above that, so the report is evidence rather than impatience.
    expect(reported.filter(([key]) => key === 'morphDurations')).toStrictEqual([]);

    lw.triggerMorph(probe);
    expect(reported).toContainEqual(['morphDurations', false]);
  });

  it('reports it available the moment morphed actually fires', () => {
    const { lw, reported } = install();
    const probe = component(lw, 'm2');

    lw.triggerMorph(probe);
    lw.triggerMorphed(probe);
    expect(reported).toContainEqual(['morphDurations', true]);
    // ...and a later run of unpaired morphs does not undo a hook that exists.
    lw.triggerMorph(probe);
    lw.triggerMorph(probe);
    lw.triggerMorph(probe);
    expect(reported.filter(([key, ok]) => key === 'morphDurations' && !ok)).toStrictEqual([]);
  });

  it('reports the request capture path installed', () => {
    const { reported } = install();
    expect(reported).toContainEqual(['requestCapture', true]);
  });
});

/** ADR-0010's field on the announce: a size, bounded, never a version. */
describe('bundleBytes on agent:announce (M5.4 §10)', () => {
  it('is additive — an announce without it still validates', () => {
    expect(isFrame(agentAnnounce('s', 3))).toBe(true);
    expect(isFrame(agentAnnounce('s', 3, '3.15.12'))).toBe(true);
  });

  it('carries a positive integer size and nothing else', () => {
    const frame = agentAnnounce('s', 4, '3.16.3', 253_749);
    expect(frame.data.bundleBytes).toBe(253_749);
    expect(isFrame(frame)).toBe(true);
    expect('bundleBytes' in agentAnnounce('s', 4, '3.16.3').data).toBe(false);
  });

  it('carries the asset id as a bounded opaque token', () => {
    const frame = agentAnnounce('s', 3, '3.14.9', 353_136, 'f084fdfb');
    expect(frame.data.bundleAssetId).toBe('f084fdfb');
    expect(isFrame(frame)).toBe(true);
    expect('bundleAssetId' in agentAnnounce('s', 3, '3.14.9', 353_136).data).toBe(false);
  });

  // The scheme is undocumented (ADR-0010 amendment 1), so the boundary refuses
  // anything that does not look like one rather than passing it through.
  it('rejects a forged asset id', () => {
    const forged = (bundleAssetId: unknown): unknown => ({
      pv: 1,
      kind: 'agent:announce',
      data: { sessionId: 's', livewireVersion: 3, bundleAssetId },
    });
    for (const bad of ['', 'a'.repeat(65), 'has-dash', 'has.dot', '../x', 42, null]) {
      expect(isFrame(forged(bad)), String(bad)).toBe(false);
    }
    expect(isFrame(forged('f084fdfb'))).toBe(true);
  });

  it('rejects a forged size that is not a plausible bundle', () => {
    const forged = (bundleBytes: unknown): unknown => ({
      pv: 1,
      kind: 'agent:announce',
      data: { sessionId: 's', livewireVersion: 4, bundleBytes },
    });
    for (const bad of [0, -1, 1.5, '253749', null, Number.NaN, 9 * 1024 * 1024]) {
      expect(isFrame(forged(bad)), String(bad)).toBe(false);
    }
  });
});
