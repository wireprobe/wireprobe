import type { PayloadKind } from '../../viewmodel/server';
import type { IconName } from '../ui/icons';

/** What a payload was, by shape (M6.5): the icon its list row, heading and crumb share. */
export const PAYLOAD_KIND_ICON: Record<PayloadKind, IconName> = {
  'page load': 'pageload',
  navigation: 'navigation',
  update: 'exchange',
};
