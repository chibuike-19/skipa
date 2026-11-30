// Skipa home · Support tab (SH-F10 10.5, D-12, SH-27): conversations with every store and Skipa's
// common questions. Order problems start from the receipt's Need help, so the store gets the order
// details; each conversation opens its thread (/support/:ticketId).
import { unwrap } from '@skipa/api-client';
import { Icon, SkeletonRows, SkipaHeader, StatusChip, type Status } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';

import { useTabViewed } from '../../analytics.ts';
import { api } from '../../api.ts';
import { CARD, StoreMark } from '../../features/home/bits.tsx';
import { en } from '../../i18n/en.ts';
import { whenShort } from '../../lib/format.ts';
import { ticketsQuery } from '../_tabs.tsx';

const faqsQuery = {
  queryKey: ['faqs', 'support'] as const,
  queryFn: () => unwrap(api.GET('/v1/help/faqs', { params: { query: { screen: 'support' } } })),
  staleTime: 10 * 60_000,
};

const CHIP: Record<'new' | 'in_progress' | 'waiting_for_shopper' | 'resolved', Status> = {
  new: 'new',
  in_progress: 'pending',
  waiting_for_shopper: 'waiting',
  resolved: 'resolved',
};

function Conversations() {
  const tickets = useQuery(ticketsQuery);
  if (tickets.isPending) return <SkeletonRows rows={3} label={en.support.loading} />;
  const rows = tickets.data?.data ?? [];
  if (rows.length === 0) return <p className="t-body m-0 text-secondary">{en.support.none}</p>;
  return (
    <ul className={`${CARD} m-0 flex list-none flex-col p-0`}>
      {rows.map((t) => (
        <li key={t.id} className="border-b border-subtle last:border-b-0">
          <Link
            to="/support/$ticketId"
            params={{ ticketId: t.id }}
            className="flex items-start gap-3 px-[14px] py-3 text-primary no-underline"
          >
            <StoreMark name={t.storeName ?? ''} logoUrl={null} size={36} />
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="flex justify-between gap-2">
                <b className="t-body-strong">{t.storeName}</b>
                <span className="t-caption text-muted">
                  {whenShort(t.lastMessageAt ?? t.createdAt)}
                </span>
              </span>
              <span
                className={`t-caption ${t.unreadForShopper === true ? 'font-semibold text-primary' : 'text-secondary'}`}
              >
                {`${t.category} · ${t.ticketNumber}`}
                {t.unreadForShopper === true && ` · ${en.support.newReply}`}
              </span>
              <StatusChip status={CHIP[t.status]} label={en.support.status[t.status]} size="sm" />
            </span>
            <Icon glyph="chevron-right" size={20} className="self-center text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Questions() {
  const faqs = useQuery(faqsQuery);
  if (faqs.isPending) return <SkeletonRows rows={4} label={en.support.questions} />;
  return (
    <div className={`${CARD} flex flex-col`}>
      {(faqs.data ?? []).map((q) => (
        <details key={q.id} className="group border-b border-subtle last:border-b-0">
          <summary className="t-body-strong flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-[14px]">
            {q.question}
            <Icon glyph="chevron-down" size={18} className="flex-none group-open:rotate-180" />
          </summary>
          <p className="t-body m-0 px-[14px] pb-[14px] text-secondary">{q.answer}</p>
        </details>
      ))}
    </div>
  );
}

function Support() {
  useTabViewed('support');
  return (
    <>
      <SkipaHeader title={en.support.title} />
      <main className="flex flex-col gap-[14px] p-4">
        {/* Guests' conversations come back to this phone too (AD-10). */}
        <section aria-labelledby="conv" className="flex flex-col gap-2">
          <h2 id="conv" className="t-label m-0">
            {en.support.conversations}
          </h2>
          <Conversations />
        </section>
        <section aria-labelledby="faq" className="flex flex-col gap-2">
          <h2 id="faq" className="t-label m-0">
            {en.support.questions}
          </h2>
          <Questions />
        </section>
        <p className="t-caption m-0 text-muted">{en.support.orderProblem}</p>
      </main>
    </>
  );
}

export const Route = createFileRoute('/_tabs/support')({ component: Support });
