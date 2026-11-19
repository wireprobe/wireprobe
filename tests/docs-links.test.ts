import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOC_ANCHORS, DOC_PAGES } from '../src/entrypoints/panel/docs';

/**
 * The docs link to each other and the panel links into them. A renamed page
 * or heading breaks those links without failing anything else, so they are
 * held here: every page the panel names exists, and every relative link in
 * the docs resolves to a file and, where it names one, to a heading.
 */
const root = resolve(__dirname, '..');
const docs = resolve(root, 'docs');

/** GitHub's heading slug: lower-case, punctuation dropped, spaces to hyphens. */
const slug = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');

const headings = (file: string): Set<string> => {
  const out = new Set<string>();
  let fenced = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const match = fenced ? null : /^#{1,6} (.+)$/.exec(line);
    if (match) out.add(slug(match[1]!));
  }
  return out;
};

const pages = [resolve(root, 'README.md'), ...readdirSync(docs).filter((name) => name.endsWith('.md')).map((name) => resolve(docs, name))];

describe('documentation links', () => {
  it('has a file for every page the panel links to', () => {
    for (const file of Object.values(DOC_PAGES)) {
      expect(existsSync(resolve(docs, file)), file).toBe(true);
    }
  });

  it('has the headings the panel links to', () => {
    expect(headings(resolve(docs, DOC_PAGES.troubleshooting)).has(DOC_ANCHORS.missingComponent)).toBe(true);
  });

  it('resolves every relative link, and its heading, in the docs', () => {
    const broken: string[] = [];
    for (const page of pages) {
      const text = readFileSync(page, 'utf8');
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1]!;
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // an absolute URL
        const [path, anchor] = target.split('#') as [string, string | undefined];
        const file = path === '' ? page : resolve(dirname(page), path);
        if (!existsSync(file)) {
          broken.push(`${page}: ${target} — no such file`);
          continue;
        }
        if (anchor !== undefined && file.endsWith('.md') && !headings(file).has(anchor)) {
          broken.push(`${page}: ${target} — no such heading`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
