import { describe, expect, it } from 'vitest';
import { shellSteps } from '../src/entrypoints/panel/components/ui/use-container-width';

const taken = (width: number): string[] =>
  Object.entries(shellSteps(width))
    .filter(([, on]) => on)
    .map(([step]) => step);

describe('The shell gives way in one order (fresh look)', () => {
  it('keeps everything at a wide panel', () => {
    expect(taken(1440)).toEqual([]);
    expect(taken(850)).toEqual([]);
  });

  it('turns the rail into icons, then gives up the top bar\'s words in order', () => {
    expect(taken(800)).toEqual(['railIcons']);
    expect(taken(661)).toEqual(['railIcons']);
    expect(taken(660)).toEqual(['railIcons', 'maskIcon']);
    expect(taken(540)).toEqual(['railIcons', 'maskIcon', 'statusTooltip']);
    expect(taken(320)).toEqual(['railIcons', 'maskIcon', 'statusTooltip', 'brandTooltip']);
  });

  it('holds the widths the bar had while DevTools gave the theme', () => {
    // The theme control moved to Diagnostics; the bar never makes room for one.
    expect(shellSteps(700).maskIcon).toBe(false);
    expect(shellSteps(600).statusTooltip).toBe(false);
    expect(shellSteps(400).brandTooltip).toBe(false);
    expect(Object.keys(shellSteps(400))).not.toContain('themeSelect');
  });

  it('never un-takes a step as the panel narrows', () => {
    let previous = 0;
    for (let width = 1500; width >= 300; width -= 5) {
      const count = taken(width).length;
      expect(count).toBeGreaterThanOrEqual(previous);
      previous = count;
    }
  });
});
