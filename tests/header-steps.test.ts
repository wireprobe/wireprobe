import { describe, expect, it } from 'vitest';
import { shellSteps } from '../src/entrypoints/panel/components/ui/use-container-width';

const taken = (width: number, themeControl: boolean): string[] =>
  Object.entries(shellSteps(width, themeControl))
    .filter(([, on]) => on)
    .map(([step]) => step);

describe('The shell gives way in one order (fresh look)', () => {
  it('keeps everything at a wide panel', () => {
    expect(taken(1440, true)).toEqual([]);
    expect(taken(850, true)).toEqual([]);
  });

  it('turns the rail into icons, then gives up the top bar\'s words in order', () => {
    expect(taken(800, true)).toEqual(['railIcons']);
    expect(taken(700, true)).toEqual(['railIcons', 'maskIcon']);
    expect(taken(600, true)).toEqual(['railIcons', 'maskIcon', 'statusTooltip']);
    expect(taken(500, true)).toEqual(['railIcons', 'maskIcon', 'statusTooltip', 'themeSelect']);
    expect(taken(400, true)).toEqual(['railIcons', 'maskIcon', 'statusTooltip', 'themeSelect', 'brandTooltip']);
  });

  it('has the theme control\'s width to spare when DevTools gives the theme', () => {
    expect(shellSteps(400, false).themeSelect).toBe(false);
    expect(shellSteps(400, false).brandTooltip).toBe(false);
    expect(shellSteps(700, false).maskIcon).toBe(false);
    expect(shellSteps(800, false).railIcons).toBe(true);
  });

  it('never un-takes a step as the panel narrows', () => {
    for (const themeControl of [true, false]) {
      let previous = 0;
      for (let width = 1500; width >= 300; width -= 5) {
        const count = taken(width, themeControl).length;
        expect(count).toBeGreaterThanOrEqual(previous);
        previous = count;
      }
    }
  });
});
