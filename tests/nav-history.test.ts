import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import {
  NAV_HISTORY_LIMIT,
  emptyHistory,
  forgetTargets,
  neighbour,
  step,
  visit,
} from '../src/entrypoints/panel/viewmodel/nav-history';

describe('The view history — pure', () => {
  const start = emptyHistory<string>({ tab: 'components', target: null });

  it('adds the view arrived at and rewrites the one left', () => {
    const next = visit(start, { tab: 'components', target: 'c1' }, { tab: 'events', target: 'e1' });
    expect(next.entries).toEqual([
      { tab: 'components', target: 'c1' },
      { tab: 'events', target: 'e1' },
    ]);
    expect(next.index).toBe(1);
  });

  it('steps back and forward, and has no step past either end', () => {
    const two = visit(start, { tab: 'components', target: null }, { tab: 'events', target: 'e1' });
    expect(step(two, { tab: 'events', target: 'e1' }, 1)).toBeNull();
    const back = step(two, { tab: 'events', target: 'e2' }, -1)!;
    expect(back.index).toBe(0);
    // The entry left keeps what was selected when leaving it.
    expect(back.entries[1]).toEqual({ tab: 'events', target: 'e2' });
    expect(step(back, { tab: 'components', target: null }, -1)).toBeNull();
    expect(neighbour(back, 1)).toEqual({ tab: 'events', target: 'e2' });
    expect(neighbour(back, -1)).toBeNull();
  });

  it('drops the forward list on a new step, as a browser does', () => {
    const two = visit(start, { tab: 'components', target: null }, { tab: 'events', target: null });
    const back = step(two, { tab: 'events', target: null }, -1)!;
    const branched = visit(back, { tab: 'components', target: null }, { tab: 'requests', target: 'r1' });
    expect(branched.entries.map((entry) => entry.tab)).toEqual(['components', 'requests']);
  });

  it('keeps a bounded list, the oldest giving way', () => {
    let history = start;
    for (let i = 0; i < NAV_HISTORY_LIMIT + 20; i += 1) {
      const tab = i % 2 === 0 ? 'events' : 'components';
      history = visit(history, history.entries[history.index]!, { tab, target: String(i) });
    }
    expect(history.entries).toHaveLength(NAV_HISTORY_LIMIT);
    expect(history.index).toBe(NAV_HISTORY_LIMIT - 1);
    expect(history.entries.at(-1)!.target).toBe(String(NAV_HISTORY_LIMIT + 19));
  });

  it('forgets a target that left, and keeps the tab', () => {
    const two = visit(start, { tab: 'components', target: 'gone' }, { tab: 'events', target: 'e1' });
    const pruned = forgetTargets(two, 'components', (id) => id !== 'gone');
    expect(pruned.entries[0]).toEqual({ tab: 'components', target: null });
    expect(pruned.entries[1]).toEqual({ tab: 'events', target: 'e1' });
    expect(forgetTargets(two, 'components', () => true)).toBe(two);
  });
});

describe('The view history — in the panel', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    __setPrefsStoreForTests(new PrefsStore(null));
    useUiStore().loadPrefs();
  });

  it('has nowhere to go at the start', () => {
    const ui = useUiStore();
    expect(ui.historyTarget(-1)).toBeNull();
    expect(ui.historyTarget(1)).toBeNull();
    ui.goBack();
    expect(ui.activeTab).toBe('components');
  });

  it('walks back from a link to the view it was followed from, selection and all', () => {
    const ui = useUiStore();
    ui.setTab('events');
    ui.selectEvent('event-a');
    ui.showInTimeline('commit-1');
    expect(ui.activeTab).toBe('timeline');
    expect(ui.historyTarget(-1)).toBe('events');

    ui.selectEvent(null); // something else cleared it meanwhile
    ui.goBack();
    expect(ui.activeTab).toBe('events');
    expect(ui.selectedEventKey).toBe('event-a');
    expect(ui.historyTarget(1)).toBe('timeline');

    ui.goForward();
    expect(ui.activeTab).toBe('timeline');
    expect(ui.selectedTimelineKey).toBe('commit:commit-1');
  });

  it('counts a change of row inside a tab as the same view', () => {
    const ui = useUiStore();
    ui.setTab('requests');
    ui.selectRequest('r1');
    ui.selectRequest('r2');
    ui.openServerPayload('p1');
    ui.goBack();
    expect(ui.activeTab).toBe('requests');
    expect(ui.selectedRequestId).toBe('r2');
    ui.goBack();
    expect(ui.activeTab).toBe('components');
    expect(ui.historyTarget(-1)).toBeNull();
  });

  it('records every link that changes tab, and none that stays', () => {
    const ui = useUiStore();
    ui.setTab('components'); // already there
    expect(ui.nav.entries).toHaveLength(1);
    ui.openRequest('r1');
    ui.openRequest('r2'); // already on Requests: a change of row
    ui.openServerPayload('p1');
    expect(ui.nav.entries.map((entry) => entry.tab)).toEqual(['components', 'requests', 'server']);
    ui.goBack();
    expect(ui.selectedRequestId).toBe('r2');
  });

  it('turns the commits filter back on when it returns to a commit pointed out', () => {
    const ui = useUiStore();
    ui.showInTimeline('commit-1');
    ui.setTab('events');
    ui.toggleTimelineKind('commits');
    expect(ui.isTimelineKindOn('commits')).toBe(false);
    ui.goBack();
    expect(ui.activeTab).toBe('timeline');
    expect(ui.isTimelineKindOn('commits')).toBe(true);
  });

  it('returns to a tab with nothing selected once its component left the page', () => {
    const ui = useUiStore();
    ui.select('c1');
    ui.setTab('events');
    ui.pruneAgainst([]);
    ui.goBack();
    expect(ui.activeTab).toBe('components');
    expect(ui.selectedComponentId).toBeNull();
  });
});

describe('a step inside a tab', () => {
  it('keeps where the reader was inside the tab with each entry, and walks back through them', () => {
    type Within = { sub: string };
    let history = emptyHistory<'server' | 'requests', Within>({ tab: 'requests', target: 'r1' });
    history = visit(history, { tab: 'requests', target: 'r1' }, { tab: 'server', target: 'p1', within: { sub: 'performance' } });
    // A link inside the tab: the same tab and target, another place in it.
    history = visit(
      history,
      { tab: 'server', target: 'p1', within: { sub: 'performance' } },
      { tab: 'server', target: 'p1', within: { sub: 'queries' } },
    );
    expect(history.entries).toHaveLength(3);
    expect(neighbour(history, -1)).toEqual({ tab: 'server', target: 'p1', within: { sub: 'performance' } });

    const back = step(history, { tab: 'server', target: 'p1', within: { sub: 'queries' } }, -1)!;
    expect(back.entries[back.index]!.within).toEqual({ sub: 'performance' });
    expect(neighbour(back, 1)!.within).toEqual({ sub: 'queries' });
    expect(neighbour(back, -1)).toEqual({ tab: 'requests', target: 'r1' });
  });
});
