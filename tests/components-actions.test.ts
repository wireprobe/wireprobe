// @vitest-environment happy-dom

import { createPinia, setActivePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import ComponentsView from '../src/entrypoints/panel/views/ComponentsView.vue';
import { panel } from '../src/entrypoints/panel/port';
import { useConnectionStore } from '../src/entrypoints/panel/stores/connection';
import { useMirrorStore } from '../src/entrypoints/panel/stores/mirror';
import { useUiStore } from '../src/entrypoints/panel/stores/ui';
import { cmdCall, cmdResult, type ComponentSnapshot } from '../src/protocol';
import { useCommandsStore } from '../src/entrypoints/panel/stores/commands';

const snapshot = (id: string, name: string, order: number): ComponentSnapshot => ({
  id,
  name,
  parentId: null,
  order,
  state: {},
  badges: {},
});

async function render(): Promise<{
  target: HTMLElement;
  ui: ReturnType<typeof useUiStore>;
  unmount: () => void;
}> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useMirrorStore().components = [
    snapshot('counter-1', 'counter', 0),
    snapshot('beacon-2', 'event-beacon', 1),
  ];
  useConnectionStore().setStatus('connected');
  const ui = useUiStore();
  ui.select('counter-1');

  const target = document.createElement('div');
  const app = createApp(ComponentsView, { toggleAutoRefresh: () => {} });
  app.use(pinia);
  app.mount(target);
  await nextTick();
  return { target, ui, unmount: () => app.unmount() };
}

function input(target: HTMLElement, name: string): HTMLInputElement {
  const field = target.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!field) throw new Error(`missing ${name} input`);
  return field;
}

function type(target: HTMLElement, name: string, value: string): void {
  const field = input(target, name);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Components per-component actions', () => {
  it('keeps refresh and call outcomes visible when method inputs are collapsed', async () => {
    const rendered = await render();
    const commands = useCommandsStore();
    commands.register(cmdCall('refresh', 'counter-1', '$refresh', []));
    commands.register(cmdCall('save', 'counter-1', 'save', []));
    await nextTick();
    const disclosure = rendered.target.querySelector<HTMLElement>('[data-wp-call-column]')!;
    const outcome = rendered.target.querySelector('[data-wp-call-outcome]')!;
    expect(disclosure.querySelector('[data-wp-disclosure-toggle]')!.getAttribute('aria-expanded')).toBe('false');
    expect(disclosure.querySelector('input')).toBeNull();
    expect(disclosure.contains(outcome)).toBe(false);
    expect(outcome.textContent).toContain('refreshing…');
    expect(outcome.textContent).toContain('calling…');
    commands.resolve(cmdResult('refresh', false, undefined, 'Refresh refused').data);
    commands.timeout('save');
    await nextTick();
    expect(outcome.textContent).toContain('Refresh refused');
    expect(outcome.textContent).toContain('unconfirmed');
    rendered.unmount();
  });

  it('keeps method and parameter drafts distinct for each component', async () => {
    const rendered = await render();
    // Opened once, the form stays open as the selection moves.
    rendered.target.querySelector<HTMLButtonElement>('[data-wp-call-column] [data-wp-disclosure-toggle]')!.click();
    await nextTick();

    type(rendered.target, 'method', 'increment');
    type(rendered.target, 'params', '[2]');
    await nextTick();

    rendered.ui.select('beacon-2');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('');
    expect(input(rendered.target, 'params').value).toBe('[]');

    type(rendered.target, 'method', 'ping');
    type(rendered.target, 'params', '["ready"]');
    await nextTick();

    rendered.ui.select('counter-1');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('increment');
    expect(input(rendered.target, 'params').value).toBe('[2]');

    rendered.ui.select('beacon-2');
    await nextTick();
    expect(input(rendered.target, 'method').value).toBe('ping');
    expect(input(rendered.target, 'params').value).toBe('["ready"]');

    rendered.unmount();
  });

  it('keeps Refresh a separate control from the custom method form', async () => {
    const rendered = await render();
    rendered.ui.setDisclosure('components.call', true);
    await nextTick();
    const actions = rendered.target.querySelector<HTMLElement>('[aria-label="Component actions"]');
    const customCall = rendered.target.querySelector<HTMLElement>('[aria-label="Custom method call"]');
    const refreshButton = [...(actions?.querySelectorAll('button') ?? [])].find((button) =>
      button.textContent?.includes('Refresh'),
    );

    expect(actions).not.toBeNull();
    expect(customCall).not.toBeNull();
    expect(refreshButton).toBeDefined();
    // The two must not nest: a click on one can never be a click on the other.
    expect(customCall?.contains(refreshButton ?? null)).toBe(false);
    expect(actions?.contains(customCall)).toBe(false);
    expect(customCall?.querySelector('input[name="method"]')).not.toBeNull();
    expect(customCall?.querySelector('input[name="params"]')).not.toBeNull();

    rendered.unmount();
  });

  /**
   * ADR-0007 decision 2. The distinction that earns a second button: Refresh
   * COMMITS — it sends the uncommitted values the reader came to look at —
   * and this one only reads.
   */
  it('re-reads state from the section header without committing', async () => {
    const recaptured: string[] = [];
    const originalRecapture = panel.recapture;
    const called: string[] = [];
    const originalCall = panel.call;
    panel.recapture = (componentId) => {
      recaptured.push(componentId);
      return true;
    };
    panel.call = (componentId, method) => {
      called.push(`${componentId}.${method}`);
      return true;
    };
    try {
      const rendered = await render();
      const reread = [...rendered.target.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label')?.startsWith('Re-read state now'),
      );
      expect(reread).toBeDefined();
      reread!.click();
      await nextTick();
      expect(recaptured).toEqual(['counter-1']);
      expect(called).toEqual([]);
      rendered.unmount();
    } finally {
      panel.recapture = originalRecapture;
      panel.call = originalCall;
    }
  });

  it('disables the state Re-read while the connection cannot carry a command', async () => {
    const rendered = await render();
    useConnectionStore().setStatus('disconnected');
    await nextTick();
    const reread = [...rendered.target.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label')?.startsWith('Re-read state now'),
    );
    expect(reread!.disabled).toBe(true);
    rendered.unmount();
  });

  /**
   * ADR-0007 decision 3. The disclosure says what freshness DEPENDS ON. It
   * must never imply the panel can tell that a value went stale — a trigger
   * it never saw is one it cannot know it missed.
   */
  it('discloses what the state pane depends on, without claiming staleness', async () => {
    const rendered = await render();
    const info = [...rendered.target.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === 'What keeps these values current',
    );
    expect(info).toBeDefined();
    expect(rendered.target.textContent).not.toContain('when the value itself changes');

    info!.click();
    await nextTick();
    const text = rendered.target.textContent ?? '';
    expect(text).toContain('after a commit');
    expect(text).toContain('when the value itself changes');
    expect(text).toContain('$wire.set');
    // No staleness claim, and no invented certainty about the current value.
    expect(text).not.toMatch(/stale|out of date|may be wrong/i);
    rendered.unmount();
  });
});
