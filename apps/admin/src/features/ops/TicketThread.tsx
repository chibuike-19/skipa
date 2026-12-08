// A ticket's whole conversation for the super admin (SA-Support, HP-13; gap 98): what the shopper,
// the store, the help chat and Skipa said, the store's internal notes marked as such. Read-only:
// the store stays the shopper's contact.
import { SidePanel, SkeletonTable, StatusChip, cx } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';
import { adminTicketQuery, TICKET_CHIP, type Ticket } from './ops.ts';

const t = en.support;
const h = t.thread;

export function TicketThread({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const navigate = useNavigate();
  const thread = useQuery(adminTicketQuery(ticket.id));
  const category = t.categories[ticket.category] ?? ticket.category;
  const messages = thread.data?.messages ?? [];

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      eyebrow={h.title(ticket.ticketNumber)}
      title={ticket.subject ?? category}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip status={TICKET_CHIP[ticket.status]} size="sm" />
          <span className="t-d-caption text-secondary">
            {h.sub(ticket.storeName ?? '—', category)}
          </span>
        </div>
        {typeof ticket.escalatedAt === 'string' && (
          <span className="t-d-caption font-semibold text-status-error-text">
            {h.escalated(watTime(ticket.escalatedAt))}
          </span>
        )}
        {thread.isError ? (
          <ErrorScreen
            error={thread.error}
            onRetry={() => void thread.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        ) : thread.isPending ? (
          <SkeletonTable label={h.loading} rows={4} />
        ) : messages.length === 0 ? (
          <span className="t-d-body text-muted">{h.empty}</span>
        ) : (
          <ol
            aria-label={h.title(ticket.ticketNumber)}
            className="m-0 flex list-none flex-col gap-3 p-0"
          >
            {messages.map((m) => {
              const note = m.internalNote === true;
              const mine = m.authorType === 'shopper';
              return (
                <li
                  key={m.id}
                  className={cx(
                    'flex flex-col gap-1 rounded-md px-[14px] py-[10px]',
                    note
                      ? 'border border-dashed border-status-warning bg-status-warning-bg'
                      : mine
                        ? 'bg-sunken'
                        : 'bg-brand-primary-subtle',
                  )}
                >
                  <span className="t-d-caption flex flex-wrap justify-between gap-2 text-secondary">
                    <b className="text-primary">
                      {m.authorName ?? h.authors[m.authorType]}
                      {note ? ` · ${h.internal}` : ''}
                    </b>
                    <span>{watTime(m.createdAt)}</span>
                  </span>
                  <span className="t-d-body whitespace-pre-wrap">{m.body}</span>
                </li>
              );
            })}
          </ol>
        )}
        <span className="t-d-caption text-muted">{h.note}</span>
        {typeof ticket.orderId === 'string' && (
          <Link
            to="/transactions/$orderId"
            params={{ orderId: ticket.orderId }}
            aria-label={t.traceLabel(ticket.ticketNumber)}
            className="t-d-label text-primary underline-offset-2 hover:underline"
          >
            {h.trace}
          </Link>
        )}
      </div>
    </SidePanel>
  );
}
