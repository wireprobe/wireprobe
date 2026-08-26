import { describe, expect, it } from 'vitest';
import { alpineScopes, commitSuccess, componentInit, type ComponentSnapshot } from '../src/protocol';
import { projectEventForReplay } from '../src/shared/alpine';

const component = (): ComponentSnapshot => ({
  id: 'c1', name: 'counter', parentId: null, order: 0, state: { count: 1 }, badges: {},
  alpine: {
    count: 1,
    degraded: 'none',
    scopes: [{
      componentId: 'c1', index: 0, key: 's1', parentScope: null, label: 'div', size: 2_000,
      data: { blob: 'x'.repeat(2_000) },
    }],
  },
});

describe('Alpine replay-pressure shedding', () => {
  it('strips optional Alpine before component state and drops standalone scope churn first', () => {
    const init = projectEventForReplay(componentInit(1, component()), 200)!;
    expect(init.type).toBe('component:init');
    if (init.type !== 'component:init') throw new Error('wrong event');
    expect(init.component.state).toEqual({ count: 1 });
    expect(init.component.alpine).toBeUndefined();

    const success = projectEventForReplay(commitSuccess(2, 'k1', 'c1', 1, component()), 200)!;
    if (success.type !== 'commit:success') throw new Error('wrong event');
    expect(success.component?.state).toEqual({ count: 1 });
    expect(success.component?.alpine).toBeUndefined();

    expect(projectEventForReplay(alpineScopes(3, 'c1', component().alpine!), 100)).toBeNull();
  });

  it('retains the full event when it fits the remaining byte budget', () => {
    const event = componentInit(1, component());
    expect(projectEventForReplay(event, 10_000)).toBe(event);
  });
});
