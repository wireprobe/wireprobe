import { describe, expect, it } from 'vitest';
import { headerSteps } from '../src/entrypoints/panel/components/ui/use-container-width';

const taken = (width: number, themeControl: boolean): string[] =>
  Object.entries(headerSteps(width, themeControl))
    .filter(([, on]) => on)
    .map(([step]) => step);

describe('The header strip gives way in one order (M6.6)', () => {
  it('keeps everything at a wide panel', () => {
    expect(taken(1440, true)).toEqual([]);
    expect(taken(1159, true)).toEqual([]);
  });

  it('gives up chrome before tab labels, then inactive labels, then inactive counts', () => {
    expect(taken(1100, true)).toEqual(['maskIcon']);
    expect(taken(1000, true)).toEqual(['maskIcon', 'statusTooltip']);
    expect(taken(950, true)).toEqual(['maskIcon', 'statusTooltip', 'brandTooltip']);
    expect(taken(760, true)).toEqual(['maskIcon', 'statusTooltip', 'brandTooltip', 'inactiveIconCount']);
    expect(taken(500, true)).toEqual(['maskIcon', 'statusTooltip', 'brandTooltip', 'inactiveIconCount', 'inactiveIconOnly']);
  });

  it('turns the theme control into a select, and drops the active count last', () => {
    expect(headerSteps(460, true).themeSelect).toBe(true);
    expect(headerSteps(460, true).noActiveCount).toBe(false);
    expect(headerSteps(400, true).noActiveCount).toBe(true);
  });

  it('has the theme control\'s width to spare when DevTools gives the theme', () => {
    // No control is drawn, so no select — and at 400 px the active tab keeps its count.
    expect(headerSteps(400, false).themeSelect).toBe(false);
    expect(headerSteps(400, false).noActiveCount).toBe(false);
    expect(headerSteps(480, false).inactiveIconOnly).toBe(true);
    expect(headerSteps(1050, false)).toEqual(headerSteps(1149, true));
  });

  it('never un-takes a step as the strip narrows', () => {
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
