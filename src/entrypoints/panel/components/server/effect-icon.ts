import type { IconName } from '../ui/icons';

/** A server effect is its icon and its word, in the server tint; an unknown type keeps `server`. */
const EFFECT_ICON: Record<string, IconName> = { job: 'job', mail: 'mail', notification: 'notify' };

export function effectIcon(type: string): IconName {
  return EFFECT_ICON[type] ?? 'server';
}
