/**
 * Transport-control messages (spec §6).
 *
 * Typed here alongside the frames, but transport-layer only: they never cross
 * as application frames and never originate from the page.
 *
 * - `ack`: background → bridge AND background → panel, immediately on every
 *   fresh Port. Port CREATION is not liveness — a wedged worker (e.g. stuck
 *   STARTING after a manual Stop) yields connectable-but-dead Ports; peers
 *   hold their outbound queues until the ack and recycle unacked Ports.
 * - `panel-attached` / `panel-detached`: background → bridge, on the content
 *   Port. Port-scoped — attachment never survives its Port.
 * - `wake`: background → bridge via one-off `tabs.sendMessage`, bounded
 *   retries; the bridge's Port connection is the acknowledgement.
 * - `wake-exhausted`: background → panel, on the panel Port; the panel owns
 *   the exhaustion latch.
 */

export type CtlMessage =
  | { ctl: 'ack' }
  | { ctl: 'panel-attached' }
  | { ctl: 'panel-detached' }
  | { ctl: 'wake' }
  | { ctl: 'wake-exhausted' };

export type CtlKind = CtlMessage['ctl'];

const CTL_KINDS: ReadonlySet<string> = new Set([
  'ack',
  'panel-attached',
  'panel-detached',
  'wake',
  'wake-exhausted',
]);

export function isCtlMessage(value: unknown): value is CtlMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['ctl'] === 'string' &&
    CTL_KINDS.has((value as Record<string, string>)['ctl'] as string)
  );
}

export const ctl = (kind: CtlKind): CtlMessage => ({ ctl: kind }) as CtlMessage;
