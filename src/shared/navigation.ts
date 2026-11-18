/**
 * Where a `wire:navigate` visit landed, for the `page:navigated` event: the
 * document's path and query string, as the address bar shows them after the
 * origin. Never the origin (the panel is attached to one tab; its origin is
 * not news), never the fragment (it is not part of the visit the server
 * answered).
 *
 * Page-controlled text: it is cut to the protocol's cap, and an address that
 * does not parse yields nothing rather than a guess.
 */
import { NAV_PATH_MAX, PAGE_ORIGIN_MAX_CHARS } from '../protocol';

export function navigationPath(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  const path = `${url.pathname}${url.search}`;
  return path.length > NAV_PATH_MAX ? `${path.slice(0, NAV_PATH_MAX - 1)}…` : path;
}

/**
 * The document's own address for `agent:announce`: its origin and the same
 * path. Nothing where the document has no origin to speak of (`about:blank`,
 * a sandboxed frame report `null`) or one too long to be real.
 */
export function pageAddress(href: string): { origin: string; path: string } | undefined {
  const path = navigationPath(href);
  if (path === undefined) return undefined;
  const { origin } = new URL(href);
  if (origin === 'null' || origin.length === 0 || origin.length > PAGE_ORIGIN_MAX_CHARS) return undefined;
  return { origin, path };
}
