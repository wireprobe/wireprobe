/**
 * Copy affordances (M5 §2) — pinned surface, recorded before use.
 *
 * `navigator.clipboard.writeText` needs a secure context; extension pages are
 * secure contexts in both pinned browsers, and writing under a user gesture
 * from an extension page needs NO permission on either. The fallback path is
 * a detached textarea plus `document.execCommand('copy')` for the case where
 * the async API is missing or rejects. Neither path adds a permission — the
 * production manifests keep `permissions: []`.
 *
 * Must be called synchronously from the click handler: the fallback's
 * `execCommand` is only honoured while the user gesture is still live.
 */

export type CopyOutcome = 'copied' | 'failed';

interface ClipboardDeps {
  clipboard?: { writeText?: (text: string) => Promise<void> };
  execCopy?: (text: string) => boolean;
}

/** Detached textarea + execCommand: no page mutation survives the call. */
function execCommandCopy(text: string): boolean {
  let area: HTMLTextAreaElement | null = null;
  try {
    area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    try {
      area?.remove();
    } catch {
      // nothing left to clean up
    }
  }
}

export async function copyText(text: string, deps: ClipboardDeps = {}): Promise<CopyOutcome> {
  const write =
    deps.clipboard === undefined
      ? (globalThis.navigator as { clipboard?: { writeText?: (t: string) => Promise<void> } } | undefined)
          ?.clipboard?.writeText
      : deps.clipboard.writeText;
  const fallback = deps.execCopy ?? execCommandCopy;

  if (typeof write === 'function') {
    try {
      await write.call(deps.clipboard ?? globalThis.navigator.clipboard, text);
      return 'copied';
    } catch {
      // Permission-less rejection (focus loss, policy): fall through.
    }
  }
  return fallback(text) ? 'copied' : 'failed';
}
