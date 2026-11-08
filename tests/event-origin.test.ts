import { describe, expect, it } from 'vitest';
import {
  actionStart,
  commitStart,
  commitSuccess,
  eventDispatched,
  requestStart,
  requestSuccess,
  type NormalizedEvent,
} from '../src/protocol';
import { buildEventRows, eventOrigin } from '../src/entrypoints/panel/viewmodel/events';

const ping = (linked: boolean): NormalizedEvent[] => [
  commitStart(1, 'k1', 'c1', 'event-beacon'),
  actionStart(1, 'a1', 'c1', 'ping', 'k1', []),
  requestStart(2, 'r1', '/livewire/update', 'POST', 10, [], [{ componentId: 'c1', bytes: 10, ...(linked ? { commitIds: ['k1'] } : {}) }], false),
  requestSuccess(3, 'r1', 200, 5, 10, [{ componentId: 'c1', bytes: 10 }], false),
  commitSuccess(4, 'k1', 'c1', 5),
  eventDispatched(4, 'k1', 'c1', 'beacon-pinged', { at: 'now' }),
];

describe('A server-driven event\'s origin (M6.5)', () => {
  it('names the commit, its call and — where the runtime linked it — its request', () => {
    const events = ping(true);
    const row = buildEventRows(events, () => 'event-beacon')[0]!;
    expect(eventOrigin(row, events)).toEqual({ commitId: 'k1', call: 'ping', requestId: 'r1', linkage: 'reported' });
  });

  it('claims no request where the page reports no commit linkage (Livewire 3)', () => {
    const events = ping(false);
    const row = buildEventRows(events, () => 'event-beacon')[0]!;
    expect(eventOrigin(row, events)).toEqual({ commitId: 'k1', call: 'ping', requestId: null, linkage: 'unreported' });
  });
});
