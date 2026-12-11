// A support conversation (SH-F10 10.5, SH-F08 08.6; HP-11, HP-14, SH-27): the shopper's messages
// and the store's replies, live by SSE on the phone's own channels with polling as the fallback. Replies made
// with no signal wait on the phone and go when it's back. When the store marks it resolved, the
// shopper can rate the support or reply to reopen it. Skipa's brand (D-13, SH-28).
import {
  ApiError,
  idempotencyHeader,
  idempotentAction,
  unwrap,
  type Schema,
} from '@skipa/api-client';
import { formatWatTime } from '@skipa/domain/time';
import {
  Button,
  ChatBubble,
  Feedback,
  SkipaHeader,
  StarRating,
  State,
  StatusChip,
  TextArea,
} from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { api, subscribeLive } from '../api.ts';
import { queueMessage, waitingMessages } from '../features/outbox/mutations.ts';
import { en } from '../i18n/en.ts';
import { whenShort } from '../lib/format.ts';
import { ticketsQuery } from './_tabs.tsx';

export const THREAD_POLL_MS = 15_000;

type Message = Schema<'TicketMessage'>;

function Thread() {
  const { ticketId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tickets = useQuery(ticketsQuery);
  const ticket = tickets.data?.data.find((t) => t.id === ticketId);
  const messages = useQuery({
    queryKey: ['ticket-messages', ticketId],
    queryFn: () =>
      unwrap(
        api.GET('/v1/support/tickets/{ticketId}/messages', { params: { path: { ticketId } } }),
      ),
    refetchInterval: THREAD_POLL_MS,
  });
  const waiting = useQuery({
    queryKey: ['ticket-waiting', ticketId],
    queryFn: () => waitingMessages(ticketId),
    networkMode: 'always',
  });
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [replying, setReplying] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [rated, setRated] = useState(false);
  const log = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['ticket-messages', ticketId] });
      void queryClient.invalidateQueries({ queryKey: ticketsQuery.queryKey });
    };
    const sub = subscribeLive({
      // Store replies come on the phone's own channels (device and, signed in, shopper).
      channels: [],
      onOpen: refresh,
      onEvent: (event) => {
        if ((event.data as Record<string, unknown>)['ticketId'] === ticketId) refresh();
      },
    });
    return () => {
      sub.close();
    };
  }, [ticketId, queryClient]);

  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, [messages.data, waiting.data]);

  const back = () => void navigate({ to: '/support' });
  const header = (
    <SkipaHeader
      title={ticket?.storeName ?? en.support.title}
      onBack={back}
      copy={{ back: en.header.back }}
    />
  );
  if (messages.isError && messages.data === undefined)
    return (
      <>
        {header}
        <main className="flex flex-1 flex-col justify-center">
          <State
            art="inbox"
            title={en.thread.notFound}
            body=""
            action={{ label: en.thread.reply, onClick: back }}
          />
        </main>
      </>
    );

  async function send(): Promise<void> {
    const text = reply.trim();
    if (text === '' || sending) return;
    const body = { body: text, clientMessageId: crypto.randomUUID() };
    const action = idempotentAction((key) =>
      unwrap(
        api.POST('/v1/support/tickets/{ticketId}/messages', {
          params: { path: { ticketId }, header: idempotencyHeader(key) },
          body,
        }),
      ),
    );
    setSending(true);
    setFailed(false);
    try {
      await action.run();
      setReply('');
      setReplying(false);
      void queryClient.invalidateQueries({ queryKey: ['ticket-messages', ticketId] });
      void queryClient.invalidateQueries({ queryKey: ticketsQuery.queryKey });
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'api') setFailed(true);
      else {
        await queueMessage(ticketId, body, action.key).catch(() => undefined);
        setReply('');
        void queryClient.invalidateQueries({ queryKey: ['ticket-waiting', ticketId] });
      }
    } finally {
      setSending(false);
    }
  }

  async function rate(): Promise<void> {
    if (score === null) return;
    await unwrap(
      api.POST('/v1/support/tickets/{ticketId}/rating', {
        params: { path: { ticketId } },
        body: { score },
      }),
    ).catch(() => undefined);
    setRated(true);
  }

  const resolved = ticket?.status === 'resolved';
  const alreadyRated = typeof ticket?.rating === 'number' || rated;
  const showComposer = !resolved || replying;
  const lastStore = [...(messages.data ?? [])].reverse().find((m) => m.authorType === 'store');
  const words = en.exited.rateWords;

  return (
    <>
      {header}
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-page p-4">
        {ticket !== undefined && (
          <div className="flex items-center justify-between gap-2">
            <span className="t-caption text-muted">{en.thread.title(ticket.ticketNumber)}</span>
            <StatusChip
              status={STATUS[ticket.status]}
              label={en.support.status[ticket.status]}
              size="sm"
            />
          </div>
        )}
        <ol ref={log} aria-live="polite" className="m-0 flex list-none flex-col gap-3 p-0">
          {(messages.data ?? []).map((m: Message) => (
            <li key={m.id}>
              <ChatBubble
                from={m.authorType === 'shopper' ? 'me' : 'them'}
                {...(m.authorType === 'shopper'
                  ? {}
                  : {
                      who: m.authorName ?? ticket?.storeName ?? en.help.who,
                      bot: m.authorType === 'bot' || m.authorType === 'skipa',
                    })}
              >
                {m.body}
              </ChatBubble>
              <span
                className={`t-micro mt-1 block text-muted ${m.authorType === 'shopper' ? 'text-right' : ''}`}
              >
                {whenShort(m.createdAt)}
              </span>
            </li>
          ))}
          {(waiting.data ?? []).map((m) => (
            <li key={m.clientMessageId}>
              <ChatBubble from="me">{m.body}</ChatBubble>
              <span className="t-micro mt-1 block text-right text-muted">{en.thread.queued}</span>
            </li>
          ))}
        </ol>
        {resolved && (
          <>
            <p className="t-caption m-0 flex items-center justify-center gap-2">
              <StatusChip status="resolved" size="sm" />
              {typeof ticket.resolvedAt === 'string'
                ? lastStore?.authorName === undefined
                  ? en.thread.resolved(formatWatTime(new Date(ticket.resolvedAt)))
                  : en.thread.resolvedBy(
                      lastStore.authorName,
                      formatWatTime(new Date(ticket.resolvedAt)),
                    )
                : null}
            </p>
            {alreadyRated ? (
              rated && <Feedback kind="alert" tone="success" title={en.thread.thanks} />
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-subtle bg-surface p-4">
                <StarRating
                  value={score}
                  onChange={setScore}
                  legend={en.thread.rateLegend}
                  words={words}
                  caption={score === null ? en.exited.tapStar : (words[score - 1] ?? '')}
                  starLabel={en.exited.starLabel}
                />
                <Button
                  full
                  label={en.thread.sendRating}
                  disabled={score === null}
                  onClick={() => void rate()}
                />
              </div>
            )}
          </>
        )}
      </main>
      {showComposer ? (
        <form
          className="flex flex-none flex-col gap-2 border-t border-subtle bg-surface p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {failed && <Feedback kind="alert" tone="error" title={en.help.failed} />}
          <TextArea
            label={en.thread.replyLabel}
            placeholder={en.thread.replyPlaceholder}
            rows={2}
            maxLength={4000}
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
            }}
          />
          <Button
            type="submit"
            icon="send"
            label={en.thread.send}
            loading={sending}
            loadingLabel={en.thread.sending}
            disabled={reply.trim() === ''}
          />
        </form>
      ) : (
        <div className="flex-none bg-page p-4">
          <Button
            variant="tertiary"
            size="lg"
            full
            label={en.thread.stillNotSorted}
            onClick={() => {
              setReplying(true);
            }}
          />
        </div>
      )}
    </>
  );
}

const STATUS = {
  new: 'new',
  in_progress: 'pending',
  waiting_for_shopper: 'waiting',
  resolved: 'resolved',
} as const;

export const Route = createFileRoute('/support/$ticketId')({ component: Thread });
