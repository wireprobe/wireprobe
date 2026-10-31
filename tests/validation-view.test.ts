// @vitest-environment happy-dom

/** Validation errors in the Component detail (M6.3 §2, decision H). */

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { PrefsStore } from '../src/entrypoints/panel/prefs';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore, __setPrefsStoreForTests } from '../src/entrypoints/panel/stores/ui';
import {
  attachPath,
  attachValidation,
  latestValidation,
} from '../src/entrypoints/panel/viewmodel/validation';
import {
  companionData,
  companionState,
  componentInit,
  type CompanionPayload,
  type CompanionValidationEntry,
  type NormalizedEvent,
} from '../src/protocol';

const STATE = { form: { email: 'a@b.test', items: [{ qty: 0 }] }, name: '' };

const entry = (key: string, extra: Partial<CompanionValidationEntry> = {}): CompanionValidationEntry => ({
  key,
  messages: [`The ${key} field is invalid.`],
  ...extra,
});

const payload = (validation: CompanionValidationEntry[] | undefined, id = 'p1'): CompanionPayload => ({
  v: 1,
  id,
  phase: 'update',
  components: [{ id: 'c1', name: 'checkout', ...(validation ? { validation } : {}) }],
});

describe('attaching a key', () => {
  it('goes to the deepest existing property path the key starts with', () => {
    expect(attachPath(STATE, 'form.email')).toBe('form.email');
    expect(attachPath(STATE, 'form.items.0.qty')).toBe('form.items.0.qty');
    expect(attachPath(STATE, 'form.items.3.qty')).toBe('form.items');
    expect(attachPath(STATE, 'form.phone')).toBe('form');
    expect(attachPath(STATE, 'coupon')).toBeNull();
  });

  it('lists a key that matches no property on its own', () => {
    const result = attachValidation(STATE, [entry('name'), entry('coupon')]);
    expect([...result.byPath.keys()]).toEqual(['name']);
    expect(result.unmatched.map((e) => e.key)).toEqual(['coupon']);
  });

  it('takes the newest payload that reported the component — errors clear when it stops', () => {
    const events: NormalizedEvent[] = [
      companionData(1, 'p1', 10, payload([entry('name')], 'p1')),
      companionData(2, 'p2', 10, payload(undefined, 'p2')),
    ];
    expect(latestValidation(events, 'c1')).toEqual({ entries: [], truncated: false });
    expect(latestValidation(events.slice(0, 1), 'c1')!.entries).toHaveLength(1);
  });
});

async function render(events: NormalizedEvent[], masked = false) {
  const pinia = createPinia();
  setActivePinia(pinia);
  __setPrefsStoreForTests(new PrefsStore(null));
  const ui = useUiStore();
  ui.loadPrefs();
  ui.setMaskValues(masked);
  useMirrorStore().appendEvents([
    componentInit(0, { id: 'c1', name: 'checkout', parentId: null, order: 0, state: STATE, badges: {} }),
    ...events,
  ]);
  ui.select('c1');
  const target = document.createElement('div');
  const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, text: () => target.textContent ?? '', unmount: () => app.unmount() };
}

describe('the Component detail', () => {
  it('shows each error under its property, with its rule, and unmatched keys on their own', async () => {
    const view = await render([
      companionState(1, { observed: true, v: 1 }),
      companionData(2, 'p1', 10, payload([entry('name', { rules: ['Required'] }), entry('coupon')])),
    ]);
    expect(view.text()).toContain('2 validation errors');
    expect(view.text()).toContain('The name field is invalid.');
    expect(view.text()).toContain('rule Required');
    expect(view.target.querySelector('[data-wp-validation-unmatched]')!.textContent).toContain('coupon');
    view.unmount();
  });

  it('masks the messages and keeps the rule names', async () => {
    const view = await render(
      [
        companionState(1, { observed: true, v: 1 }),
        companionData(2, 'p1', 10, payload([entry('name', { rules: ['Min'] })])),
      ],
      true,
    );
    expect(view.text()).not.toContain('The name field is invalid.');
    expect(view.text()).toContain('validation message masked');
    expect(view.text()).toContain('rule Min');
    view.unmount();
  });

  it('has no section at all without a companion', async () => {
    const view = await render([]);
    expect(view.target.querySelector('[data-wp-validation]')).toBeNull();
    expect(view.target.querySelector('[data-wp-validation-count]')).toBeNull();
    view.unmount();
  });
});
