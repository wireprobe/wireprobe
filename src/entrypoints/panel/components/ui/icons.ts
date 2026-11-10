/**
 * Icon vocabulary (M5 §1). One coherent inline-SVG set on a 16px grid; the
 * symbols live in IconSprite.vue and are referenced by these names only, so
 * a typo is a type error rather than an empty box.
 */

export const ICON_NAMES = [
  'search', 'cr', 'cd', 'copy', 'refresh', 'locate', 'corners', 'expand',
  'collapse', 'check', 'x', 'warn', 'clock', 'skip', 'stop', 'dot', 'quest',
  'server', 'dom', 'flag', 'edit', 'back', 'info', 'layers', 'link', 'grip',
  'probe', 'lock', 'eye', 'eyeoff', 'repeat', 'pin', 'arrow',
  // M6.5: what a row or block is.
  'call', 'update', 'event', 'diff', 'query', 'html', 'exchange', 'timing',
  'memory', 'job', 'mail', 'notify', 'redirect', 'download', 'navigation', 'pageload',
  'commit', 'component', 'headers', 'validation', 'slow',
  // M6.6: the Components detail's views; the Timeline's stream; the history's back.
  'state', 'scope', 'timeline', 'arrowleft',
] as const;

export type IconName = (typeof ICON_NAMES)[number];
