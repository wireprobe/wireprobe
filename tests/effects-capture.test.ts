/** M5 §4 — response-effect capture: identity only for downloads, a bounded
 * HTML excerpt, and the preserved size-only path. */

import { describe, expect, it } from 'vitest';
import { applyHtmlExcerpts, captureEffects } from '../src/adapters/livewire/effects';
import { HTML_EFFECT_EXCERPT_CAP, type RequestSuccessEntry } from '../src/protocol';

const utf8 = new TextEncoder();
const bytes = (text: string): number => utf8.encode(text).length;

describe('captureEffects', () => {
  it('replaces the html effect with its size and hands the raw fragment back for budgeting', () => {
    const html = '<div>rendered</div>';
    const captured = captureEffects({ html });
    expect(captured.effects).not.toHaveProperty('html');
    expect(captured.effects['htmlBytes']).toBe(bytes(html));
    expect(captured.html).toBe(html);
  });

  it('captures download IDENTITY only — the base64 body never crosses', () => {
    const captured = captureEffects({
      download: {
        name: 'manifest.csv',
        contentType: 'text/csv',
        content: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=',
      },
    });
    expect(captured.download).toEqual({ name: 'manifest.csv', contentType: 'text/csv' });
    expect(JSON.stringify(captured)).not.toContain('QUJDREVG');
    expect(captured.effects).not.toHaveProperty('download');
  });

  it('omits download entirely when neither identity field is usable', () => {
    expect(captureEffects({ download: { content: 'AAAA' } }).download).toBeUndefined();
    expect(captureEffects({ download: 'not-an-object' }).download).toBeUndefined();
  });

  it('captures the documented redirect fields and keeps them out of the generic summary', () => {
    const captured = captureEffects({ redirect: '/inventory', redirectUsingNavigate: true });
    expect(captured.redirect).toBe('/inventory');
    expect(captured.redirectUsingNavigate).toBe(true);
    expect(captured.effects).not.toHaveProperty('redirect');
    expect(captured.effects).not.toHaveProperty('redirectUsingNavigate');
  });

  it('records redirectUsingNavigate only when it is literally true', () => {
    expect(captureEffects({ redirect: '/x' }).redirectUsingNavigate).toBeUndefined();
    expect(captureEffects({ redirect: '/x', redirectUsingNavigate: false }).redirectUsingNavigate)
      .toBeUndefined();
  });

  it('still serializes every other effect generically', () => {
    const captured = captureEffects({ dispatches: [{ name: 'done', params: { n: 1 } }] });
    expect(captured.effects['dispatches']).toEqual([{ name: 'done', params: { n: 1 } }]);
  });

  it('degrades to an empty summary for a malformed effects bag', () => {
    expect(captureEffects(null).effects).toEqual({});
    expect(captureEffects('nope').effects).toEqual({});
    expect(captureEffects([1, 2]).effects).toEqual({});
  });

  it('survives a hostile getter on the effects bag', () => {
    const hostile = Object.defineProperty({}, 'redirect', {
      enumerable: true,
      get() {
        throw new Error('nope');
      },
    });
    expect(() => captureEffects(hostile)).not.toThrow();
    expect(captureEffects(hostile).redirect).toBeUndefined();
  });

  it('bounds a very long redirect URL', () => {
    const captured = captureEffects({ redirect: `/x${'y'.repeat(5000)}` });
    expect(captured.redirect!.length).toBe(2048);
  });
});

describe('applyHtmlExcerpts', () => {
  const entry = (): RequestSuccessEntry => ({ componentId: 'c1', bytes: 32, effects: {} });

  it('attaches the whole fragment when it fits the remaining budget', () => {
    const entries = [entry()];
    applyHtmlExcerpts(entries, ['<div>small</div>'], 64 * 1024);
    expect(entries[0]!.htmlExcerpt).toBe('<div>small</div>');
  });

  it('truncates to the excerpt cap, never past it', () => {
    const entries = [entry()];
    const html = 'x'.repeat(HTML_EFFECT_EXCERPT_CAP * 2);
    applyHtmlExcerpts(entries, [html], 64 * 1024);
    expect(bytes(entries[0]!.htmlExcerpt!)).toBeLessThanOrEqual(HTML_EFFECT_EXCERPT_CAP);
    expect(entries[0]!.htmlExcerpt!.length).toBeGreaterThan(0);
  });

  it('keeps the size-only path when the budget is already spent', () => {
    const entries = [entry()];
    applyHtmlExcerpts(entries, ['<div>small</div>'], 8);
    expect(entries[0]!.htmlExcerpt).toBeUndefined();
  });

  it('spends the budget in entry order and leaves later entries size-only', () => {
    const entries = [entry(), entry(), entry()];
    const html = 'x'.repeat(HTML_EFFECT_EXCERPT_CAP);
    // Room for roughly one excerpt plus the entries themselves.
    applyHtmlExcerpts(entries, [html, html, html], HTML_EFFECT_EXCERPT_CAP + 200);
    expect(entries[0]!.htmlExcerpt).toBeDefined();
    expect(entries[2]!.htmlExcerpt).toBeUndefined();
  });

  it('skips entries with no html at all', () => {
    const entries = [entry(), entry()];
    applyHtmlExcerpts(entries, [undefined, '<p>x</p>'], 64 * 1024);
    expect(entries[0]!.htmlExcerpt).toBeUndefined();
    expect(entries[1]!.htmlExcerpt).toBe('<p>x</p>');
  });

  it('never splits a surrogate pair', () => {
    const entries = [entry()];
    // Each astral char is 4 UTF-8 bytes / 2 UTF-16 code units.
    const html = '😀'.repeat(200);
    applyHtmlExcerpts(entries, [html], 331); // deliberately lands mid-pair
    const excerpt = entries[0]!.htmlExcerpt;
    if (excerpt !== undefined) {
      expect(excerpt).toBe(String(excerpt));
      expect(/[\uD800-\uDBFF]$/.test(excerpt)).toBe(false);
      expect(bytes(excerpt)).toBeLessThanOrEqual(331);
    }
  });

  it('charges the JSON-escaped cost, not the raw length', () => {
    const entries = [entry(), entry()];
    // Quote-heavy HTML costs about twice its raw length once escaped.
    const quoted = '"'.repeat(400);
    applyHtmlExcerpts(entries, [quoted, quoted], 500);
    const total = entries
      .map((e) => (e.htmlExcerpt === undefined ? 0 : JSON.stringify(e.htmlExcerpt).length))
      .reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(500);
  });
});
