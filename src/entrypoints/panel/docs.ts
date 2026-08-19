/**
 * Documentation links used by empty states (M5 §1).
 *
 * ONE base constant so the destination moves in one edit. These are links the
 * user clicks — the panel never fetches anything (hard constraint #5); a link
 * is rendered only for a page that exists, so an empty state with no doc yet
 * simply carries no link rather than a dead one.
 */

const DOCS_BASE = 'https://github.com/wireprobe/wireprobe/blob/main/docs';

/** Only pages that exist in `docs/`. Adding a key here means adding the page. */
export const DOC_PAGES = {
  gettingStarted: 'getting-started.md',
  privacy: 'privacy.md',
  timeline: 'timeline.md',
  troubleshooting: 'troubleshooting.md',
} as const;

export type DocPage = keyof typeof DOC_PAGES;

export const docsUrl = (page: DocPage): string => `${DOCS_BASE}/${DOC_PAGES[page]}`;
