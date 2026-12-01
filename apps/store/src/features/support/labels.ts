// Words and chips for tickets (SD-Support).
import type { Status } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import type { TicketStatus } from './support.ts';

export const TICKET_CHIP: Record<TicketStatus, Status> = {
  new: 'new',
  in_progress: 'in-progress',
  waiting_for_shopper: 'waiting',
  resolved: 'resolved',
};

export const categoryLabel = (category: string): string =>
  en.support.categories[category] ?? category;
