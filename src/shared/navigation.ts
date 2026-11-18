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
import { NAV_PATH_MAX } from '../protocol';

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
