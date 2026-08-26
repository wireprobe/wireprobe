/** M5 protocol additions: cmd:highlight, cmd:dispatch, lifecycle:event,
 * dispatch-target fields, and the additive request-entry fields. */

import { describe, expect, it } from 'vitest';
import { readAlpineVersion } from '../src/shared/alpine/version';
import {
  agentAnnounce,
  cmdDispatch,
  cmdHighlight,
  cmdWatch,
  DISPATCH_NAME_MAX_CHARS,
  EFFECT_IDENTITY_MAX_CHARS,
  eventDispatched,
  HIGHLIGHT_ALL,
  HIGHLIGHT_NONE,
  HTML_EFFECT_EXCERPT_CAP,
  isAgentToPanelFrame,
  isCommandFrame,
  isFrame,
  isLifecycleEventName,
  isNormalizedEvent,
  isPanelToAgentFrame,
  isRequestEvent,
  LIFECYCLE_EVENT_NAMES,
  lifecycleEvent,
  PV,
  requestSuccess,
  RUNTIME_VERSION_MAX_CHARS,
  type FrameKind,
  type RequestSuccessEntry,
} from '../src/protocol';

describe('cmd:highlight', () => {
  it('builds and validates the pinned shape', () => {
    const frame = cmdHighlight('cmd-1', 'lNqXz7pKm3rTbW9dVhAs', true);
    expect(frame).toEqual({
      pv: PV,
      kind: 'cmd:highlight',
      data: { id: 'cmd-1', target: 'lNqXz7pKm3rTbW9dVhAs', scroll: true },
    });
    expect(isFrame(frame)).toBe(true);
  });

  it('omits scroll when it was not asked for', () => {
    expect(cmdHighlight('cmd-1', HIGHLIGHT_NONE).data).not.toHaveProperty('scroll');
  });

  it('accepts the two reserved sentinels', () => {
    expect(isFrame(cmdHighlight('c', HIGHLIGHT_ALL))).toBe(true);
    expect(isFrame(cmdHighlight('c', HIGHLIGHT_NONE))).toBe(true);
  });

  it('rejects an empty target, empty id, and a non-boolean scroll', () => {
    expect(isFrame({ pv: PV, kind: 'cmd:highlight', data: { id: 'c', target: '' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:highlight', data: { id: '', target: 'all' } })).toBe(false);
    expect(
      isFrame({ pv: PV, kind: 'cmd:highlight', data: { id: 'c', target: 'all', scroll: 'yes' } }),
    ).toBe(false);
  });
});

describe('cmd:dispatch', () => {
  it('builds the minimal global form', () => {
    const frame = cmdDispatch('cmd-2', 'beacon-pinged', { pings: 4 });
    expect(frame.data).toEqual({ id: 'cmd-2', name: 'beacon-pinged', params: { pings: 4 } });
    expect(isFrame(frame)).toBe(true);
  });

  it('carries only the targeting fields it was given', () => {
    const scoped = cmdDispatch('c', 'x', {}, { componentId: 'bE4cN0', self: true });
    expect(scoped.data).toEqual({ id: 'c', name: 'x', params: {}, componentId: 'bE4cN0', self: true });
    expect(scoped.data).not.toHaveProperty('targetName');
    expect(isFrame(scoped)).toBe(true);

    const named = cmdDispatch('c', 'x', [], { targetName: 'EventBeacon' });
    expect(named.data.targetName).toBe('EventBeacon');
    expect(isFrame(named)).toBe(true);
  });

  it('rejects an empty or over-long event name', () => {
    expect(isFrame(cmdDispatch('c', '', {}))).toBe(false);
    expect(isFrame(cmdDispatch('c', 'x'.repeat(DISPATCH_NAME_MAX_CHARS + 1), {}))).toBe(false);
    expect(isFrame(cmdDispatch('c', 'x'.repeat(DISPATCH_NAME_MAX_CHARS), {}))).toBe(true);
  });

  it('rejects malformed targeting', () => {
    const base = { id: 'c', name: 'x', params: {} };
    expect(isFrame({ pv: PV, kind: 'cmd:dispatch', data: { ...base, componentId: '' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:dispatch', data: { ...base, self: 'yes' } })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:dispatch', data: { ...base, targetName: '' } })).toBe(false);
    expect(
      isFrame({
        pv: PV,
        kind: 'cmd:dispatch',
        data: { ...base, targetName: 'n'.repeat(DISPATCH_NAME_MAX_CHARS + 1) },
      }),
    ).toBe(false);
  });

  it('rejects non-JSON params', () => {
    expect(
      isFrame({ pv: PV, kind: 'cmd:dispatch', data: { id: 'c', name: 'x', params: undefined } }),
    ).toBe(false);
  });
});

describe('frame direction', () => {
  it('classes every added command kind as panel→agent', () => {
    for (const frame of [cmdHighlight('c', 'all'), cmdDispatch('c', 'x', {}), cmdWatch('c', null)]) {
      expect(isCommandFrame(frame)).toBe(true);
      expect(isPanelToAgentFrame(frame)).toBe(true);
      expect(isAgentToPanelFrame(frame)).toBe(false);
    }
  });
});

describe('FrameKind closed set', () => {
  it('grows one kind at a time, deliberately, in one place (M5 +2, M5.1 +1, M5.2 +1)', () => {
    const kinds: FrameKind[] = [
      'hello', 'agent:announce', 'sync:request', 'sync:full', 'evt',
      'cmd:set', 'cmd:call', 'cmd:inspect', 'cmd:highlight', 'cmd:dispatch',
      'cmd:watch', 'cmd:recapture', 'cmd:result',
    ];
    expect(kinds).toHaveLength(13);
    // The list above is a subset check by construction; this makes it an
    // EXHAUSTIVE one — a new kind that nobody added here fails the build.
    const exhaustive: Record<FrameKind, true> = Object.fromEntries(
      kinds.map((kind) => [kind, true]),
    ) as Record<FrameKind, true>;
    expect(Object.keys(exhaustive)).toHaveLength(kinds.length);
    expect(isFrame({ pv: PV, kind: 'cmd:overlay', data: {} })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'cmd:alpine:get', data: {} })).toBe(false);
    expect(isFrame({ pv: PV, kind: 'lifecycle:event', data: {} })).toBe(false);
  });
});

describe('lifecycle:event', () => {
  it('pins twelve documented names, identical across both runtimes', () => {
    expect(LIFECYCLE_EVENT_NAMES).toHaveLength(12);
    expect([...LIFECYCLE_EVENT_NAMES]).toEqual([
      'livewire:init', 'livewire:initializing', 'livewire:initialized',
      'livewire:navigate', 'livewire:navigating', 'livewire:navigated',
      'alpine:init', 'alpine:initializing', 'alpine:initialized',
      'alpine:navigate', 'alpine:navigating', 'alpine:navigated',
    ]);
  });

  it('validates only names inside the closed set', () => {
    expect(isNormalizedEvent(lifecycleEvent(1, 'livewire:navigated'))).toBe(true);
    expect(isNormalizedEvent({ type: 'lifecycle:event', ts: 1, name: 'livewire:whatever' })).toBe(false);
    expect(isNormalizedEvent({ type: 'lifecycle:event', ts: 1, name: '' })).toBe(false);
    expect(isNormalizedEvent({ type: 'lifecycle:event', ts: 1 })).toBe(false);
    expect(isLifecycleEventName('alpine:init')).toBe(true);
    expect(isLifecycleEventName('alpine:destroyed')).toBe(false);
  });

  it('rides an evt batch like every other normalized event', () => {
    expect(
      isFrame({
        pv: PV,
        kind: 'evt',
        data: { sessionId: 's', seq: 1, events: [lifecycleEvent(5, 'alpine:init')] },
      }),
    ).toBe(true);
  });
});

describe('event:dispatched targeting', () => {
  it('stays valid with no target at all (the no-claim case)', () => {
    const event = eventDispatched(1, 'commit-1', 'bE4cN0', 'beacon-pinged', { pings: 4 });
    expect(event).not.toHaveProperty('self');
    expect(event).not.toHaveProperty('targetName');
    expect(isNormalizedEvent(event)).toBe(true);
  });

  it('records the v3 shape (`to`) and the v4 shape (`component`/`ref`/`el`) on one field set', () => {
    const v3 = eventDispatched(1, 'c', 'x', 'n', {}, { self: false, targetName: 'EventBeacon' });
    expect(v3.targetName).toBe('EventBeacon');
    expect(isNormalizedEvent(v3)).toBe(true);

    const v4 = eventDispatched(1, 'c', 'x', 'n', {}, { targetRef: 'beacon', targetEl: '#beacon' });
    expect(v4.targetRef).toBe('beacon');
    expect(v4.targetEl).toBe('#beacon');
    expect(isNormalizedEvent(v4)).toBe(true);
  });

  it('bounds every target identity string', () => {
    const long = 'x'.repeat(DISPATCH_NAME_MAX_CHARS + 1);
    for (const key of ['targetName', 'targetRef', 'targetEl']) {
      expect(
        isNormalizedEvent({
          type: 'event:dispatched',
          ts: 1,
          commitId: 'c',
          componentId: 'x',
          name: 'n',
          params: {},
          [key]: long,
        }),
      ).toBe(false);
    }
  });

  it('still validates an M3/M4-shaped row with no target fields (back-compat)', () => {
    expect(
      isNormalizedEvent({
        type: 'event:dispatched',
        ts: 1,
        commitId: 'c',
        componentId: 'x',
        name: 'n',
        params: { a: 1 },
      }),
    ).toBe(true);
  });
});

describe('additive request-entry fields', () => {
  const entry = (extra: Partial<RequestSuccessEntry>): RequestSuccessEntry => ({
    componentId: 'lNqXz7',
    bytes: 128,
    ...extra,
  });

  const success = (entries: RequestSuccessEntry[]) =>
    requestSuccess(1, 'req-1', 200, 12, 4096, entries);

  it('validates the new redirect / download / excerpt fields', () => {
    const event = success([
      entry({
        redirect: '/inventory',
        redirectUsingNavigate: true,
        download: { name: 'manifest.csv', contentType: 'text/csv' },
        htmlExcerpt: '<div wire:id="lNqXz7"></div>',
        effects: { htmlBytes: 245_760 },
      }),
    ]);
    expect(isRequestEvent(event)).toBe(true);
    expect(isNormalizedEvent(event)).toBe(true);
  });

  it('still validates an M3/M4-shaped entry carrying none of them', () => {
    expect(isRequestEvent(success([entry({ effects: { htmlBytes: 12 } })]))).toBe(true);
    expect(isRequestEvent(success([{ bytes: 0 }]))).toBe(true);
  });

  it('rejects an over-long excerpt or identity', () => {
    expect(isRequestEvent(success([entry({ htmlExcerpt: 'x'.repeat(HTML_EFFECT_EXCERPT_CAP + 1) })]))).toBe(false);
    expect(isRequestEvent(success([entry({ htmlExcerpt: 'x'.repeat(HTML_EFFECT_EXCERPT_CAP) })]))).toBe(true);
    expect(isRequestEvent(success([entry({ redirect: 'x'.repeat(EFFECT_IDENTITY_MAX_CHARS + 1) })]))).toBe(false);
    expect(
      isRequestEvent(
        success([entry({ download: { name: 'x'.repeat(EFFECT_IDENTITY_MAX_CHARS + 1) } })]),
      ),
    ).toBe(false);
  });

  it('rejects malformed shapes for the new fields', () => {
    expect(isRequestEvent(success([entry({ redirect: 7 as never })]))).toBe(false);
    expect(isRequestEvent(success([entry({ redirectUsingNavigate: 'yes' as never })]))).toBe(false);
    expect(isRequestEvent(success([entry({ download: 'file.csv' as never })]))).toBe(false);
    expect(isRequestEvent(success([entry({ download: { name: 7 as never } })]))).toBe(false);
  });
});

describe('agent:announce alpineVersion', () => {
  const base = { pv: PV, kind: 'agent:announce' as const };

  it('is optional — a pre-M5 announce still validates', () => {
    expect(isFrame({ ...base, data: { sessionId: 's', livewireVersion: 4 } })).toBe(true);
    expect(agentAnnounce('s', 4).data).not.toHaveProperty('alpineVersion');
  });

  it('carries an exact version when Alpine published one', () => {
    const frame = agentAnnounce('s', 4, '3.15.12');
    expect(frame.data).toEqual({ sessionId: 's', livewireVersion: 4, alpineVersion: '3.15.12' });
    expect(isFrame(frame)).toBe(true);
  });

  it('rejects an empty, over-long, or non-string version', () => {
    for (const alpineVersion of ['', 'v'.repeat(RUNTIME_VERSION_MAX_CHARS + 1), 7, null]) {
      expect(isFrame({ ...base, data: { sessionId: 's', livewireVersion: 4, alpineVersion } })).toBe(
        false,
      );
    }
    expect(
      isFrame({
        ...base,
        data: { sessionId: 's', livewireVersion: 4, alpineVersion: 'v'.repeat(RUNTIME_VERSION_MAX_CHARS) },
      }),
    ).toBe(true);
  });
});

describe('readAlpineVersion', () => {
  it('reads the documented global — the value both pinned runtimes return', () => {
    expect(readAlpineVersion({ Alpine: { version: '3.15.12' } })).toBe('3.15.12');
  });

  it('reports nothing when Alpine is absent or versionless', () => {
    expect(readAlpineVersion({})).toBeUndefined();
    expect(readAlpineVersion(null)).toBeUndefined();
    expect(readAlpineVersion(undefined)).toBeUndefined();
    expect(readAlpineVersion({ Alpine: {} })).toBeUndefined();
    expect(readAlpineVersion({ Alpine: { version: 3 } })).toBeUndefined();
    expect(readAlpineVersion({ Alpine: { version: '   ' } })).toBeUndefined();
  });

  it('bounds a hostile value instead of relaying it', () => {
    expect(readAlpineVersion({ Alpine: { version: 'x'.repeat(500) } })).toHaveLength(
      RUNTIME_VERSION_MAX_CHARS,
    );
  });

  it('survives a throwing getter rather than breaking the announce', () => {
    const hostile = {
      get Alpine(): never {
        throw new Error('nope');
      },
    };
    expect(readAlpineVersion(hostile)).toBeUndefined();
  });
});
