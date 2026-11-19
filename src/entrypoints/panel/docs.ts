/**
 * Documentation links used by empty states (M5 §1).
 *
 * ONE base constant so the destination moves in one edit. These are links the
 * user clicks — the panel never fetches anything (hard constraint #5); a link
 * is rendered only for a page that exists, so an empty state with no doc yet
 * simply carries no link rather than a dead one.
 *
 * Anchors are the GitHub-generated slugs of the headings in those pages —
 * renaming a heading breaks the deep link back to the page top, not to a
 * 404, so it degrades quietly.
 */

const DOCS_BASE = 'https://github.com/wireprobe/wireprobe/blob/main/docs';

/** Where the optional companion package is published, and the project's
 * site. The waiting Server tab offers both; like every link here they are
 * followed by the user, never fetched. */
export const COMPANION_REPO_URL = 'https://github.com/wireprobe/companion';
export const SITE_URL = 'https://wireprobe.dev';

/** Only pages that exist in `docs/`. Adding a key here means adding the page. */
export const DOC_PAGES = {
  companion: 'companion.md',
  diagnostics: 'diagnostics.md',
  gettingStarted: 'getting-started.md',
  privacy: 'privacy.md',
  requests: 'requests.md',
  server: 'server.md',
  timeline: 'timeline.md',
  troubleshooting: 'troubleshooting.md',
} as const;

export type DocPage = keyof typeof DOC_PAGES;

/** Heading slugs referenced from the UI, named once so a doc rename is one
 * edit rather than a string hunt. */
export const DOC_ANCHORS = {
  missingComponent: 'a-component-i-expected-is-missing',
} as const;

export const docsUrl = (page: DocPage, anchor?: string): string =>
  `${DOCS_BASE}/${DOC_PAGES[page]}${anchor === undefined ? '' : `#${anchor}`}`;
