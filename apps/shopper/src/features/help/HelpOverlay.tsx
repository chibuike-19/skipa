// Need help (SH-F08 08.1–08.6; HP-01–09, AD-10, AD-03): Skipa help answers common questions from
// the FAQs (the store's and Skipa's) and, for payments, the order's real state. When it isn't sure
// it says so and offers the store's team. Messages to the store carry the order and this chat, so
// the shopper doesn't have to explain twice. Guests may leave an email (never a phone); replies
// always appear in the Support tab. No SMS (AD-03).
import {
  ApiError,
  idempotencyHeader,
  idempotentAction,
  unwrap,
  type IdempotentAction,
  type Schema,
} from '@skipa/api-client';
import {
  Button,
  ChatBubble,
  Feedback,
  FullScreen,
  Icon,
  QuestionChips,
  StatusChip,
  TextArea,
  TextField,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';
import { naira, whenShort } from '../../lib/format.ts';
import { useOnline } from '../../lib/online.ts';
import { useSession } from '../../session.tsx';
import { queueTicket } from '../outbox/mutations.ts';
import { describeDevice } from './device.ts';
import type { HelpScreen, HelpTarget } from './HelpHost.tsx';

interface Line {
  from: 'me' | 'bot';
  text: string;
  /** The order's payment state from the answer; its words are drawn with the latest order details. */
  paymentState?: string;
}

type Phase = 'chat' | 'form' | 'sent';
type Category = Schema<'TicketCreate'>['category'];

const CATEGORY: Partial<Record<HelpScreen, Category>> = {
  pay: 'payment',
  confirming: 'payment',
  refund: 'refund',
  receipt: 'exit',
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function HelpOverlay({
  target,
  initialMode,
  onClose,
}: {
  target: HelpTarget;
  initialMode: 'chat' | 'form';
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const online = useOnline();
  const { shopper } = useSession();
  const { screen, store = null, order = null } = target;
  const [phase, setPhase] = useState<Phase>(
    initialMode === 'form' && store !== null ? 'form' : 'chat',
  );
  const [lines, setLines] = useState<Line[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [feedback, setFeedback] = useState(false);
  // The answer's question at a store, for "Did this help?" (HP-15).
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [offerStore, setOfferStore] = useState(false);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [formError, setFormError] = useState<'message' | 'email' | 'failed' | null>(null);
  const [sending, setSending] = useState(false);
  const [ticket, setTicket] = useState<Schema<'Ticket'> | null>(null);
  const [queued, setQueued] = useState(false);
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const ticketAction = useRef<IdempotentAction<Schema<'Ticket'>> | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    track('help_opened', { screen });
  }, [screen]);

  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, [lines]);

  const faqs = useQuery({
    queryKey: ['faqs', screen, store?.branchId ?? null],
    queryFn: () =>
      unwrap(
        api.GET('/v1/help/faqs', {
          params: {
            query: {
              screen,
              ...(store === null ? {} : { branchId: store.branchId }),
              ...(order === null ? {} : { orderId: order.id }),
            },
          },
        }),
      ),
    staleTime: 10 * 60_000,
  });
  const chips = (faqs.data ?? []).map((f) => f.question).slice(0, 3);
  const asked = new Set(lines.filter((l) => l.from === 'me').map((l) => l.text));

  async function ask(q: string): Promise<void> {
    const text = q.trim();
    if (text === '' || asking) return;
    setQuestion('');
    setFeedback(false);
    setLines((l) => [...l, { from: 'me', text }]);
    track('help_chat_question_asked', { screen });
    if (!online) {
      setLines((l) => [...l, { from: 'bot', text: en.help.offline }]);
      return;
    }
    setAsking(true);
    try {
      const m = await unwrap(
        api.POST('/v1/help/match', {
          body: {
            query: text.slice(0, 300),
            screen,
            branchId: store?.branchId ?? null,
            orderId: order?.id ?? null,
          },
        }),
      );
      track('help_chat_resolved', { matched_faq_id: m.faqId ?? null, confidence: m.confidence });
      setQuestionId(m.questionId ?? null);
      const state = m.paymentState;
      if (m.matched && typeof m.answer === 'string') {
        setLines((l) => [
          ...l,
          {
            from: 'bot',
            text: m.answer ?? '',
            ...(typeof state === 'string' && order !== null ? { paymentState: state } : {}),
          },
        ]);
        setFeedback(true);
      } else
        setLines((l) => [
          ...l,
          { from: 'bot', text: store === null ? en.help.notSureSkipa : en.help.notSure },
        ]);
      setOfferStore(store !== null && (m.offerSupport || !m.matched));
    } catch {
      setLines((l) => [...l, { from: 'bot', text: en.help.offline }]);
    } finally {
      setAsking(false);
    }
  }

  /** "Did this help?": the first answer counts; a lost one isn't worth retrying (HP-15). */
  function answered(helped: boolean): void {
    setFeedback(false);
    if (questionId === null) return;
    void api
      .POST('/v1/help/questions/{questionId}/feedback', {
        params: { path: { questionId } },
        body: { helped },
      })
      .catch(() => undefined);
    setQuestionId(null);
  }

  async function send(): Promise<void> {
    if (store === null || sending) return;
    if (message.trim() === '') {
      setFormError('message');
      return;
    }
    const guest = shopper === null;
    if (guest && email.trim() !== '' && !EMAIL.test(email.trim())) {
      setFormError('email');
      return;
    }
    setFormError(null);
    const body: Schema<'TicketCreate'> = {
      branchId: store.branchId,
      orderId: order?.id ?? null,
      category: CATEGORY[screen] ?? 'other',
      message: message.trim(),
      clientRequestId,
      ...(guest && email.trim() !== '' ? { guestEmail: email.trim() } : {}),
      ...(lines.length === 0
        ? {}
        : {
            chatTranscript: lines.map((l) => ({
              from: l.from === 'me' ? 'shopper' : 'bot',
              text: l.text,
            })),
          }),
    };
    ticketAction.current ??= idempotentAction((key) =>
      unwrap(api.POST('/v1/support/tickets', { params: { header: idempotencyHeader(key) }, body })),
    );
    const action = ticketAction.current;
    setSending(true);
    try {
      setTicket(await action.run());
      setPhase('sent');
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'api') setFormError('failed');
      else {
        // No signal: keep it with the same key, send it later.
        await queueTicket(body, action.key).catch(() => undefined);
        setQueued(true);
        setPhase('sent');
      }
    } finally {
      setSending(false);
    }
  }

  const where = store === null ? en.app.name : store.storeName;
  const attached = [
    order?.number === undefined ? null : `Order ${order.number}`,
    typeof order?.status === 'string'
      ? (en.help.paymentStates[order.status] ?? order.status)
      : null,
    typeof order?.totalKobo === 'number' ? naira(order.totalKobo) : null,
    whenShort(new Date().toISOString()),
    describeDevice(),
    lines.length > 0 ? en.help.thisChat : null,
  ]
    .filter((x): x is string => x !== null)
    .join(' · ');

  return (
    <FullScreen
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={en.help.title}
      subtitle={en.help.context(where, en.help.screens[screen])}
      closeLabel={en.help.close}
    >
      {phase === 'chat' && (
        <>
          <div
            ref={log}
            aria-live="polite"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
          >
            <ChatBubble from="them" who={en.help.who} bot>
              {store === null ? en.help.helloSkipa : en.help.hello}
            </ChatBubble>
            {lines.map((l, i) => (
              <ChatBubble
                // The log only grows, so the position is a stable key.
                key={i}
                from={l.from === 'me' ? 'me' : 'them'}
                {...(l.from === 'bot' ? { who: en.help.who, bot: true } : {})}
                {...(l.paymentState === undefined || order === null
                  ? {}
                  : {
                      status: en.help.orderStatus(
                        order.number ?? '',
                        en.help.paymentStates[l.paymentState] ?? l.paymentState,
                      ),
                    })}
              >
                {l.text}
              </ChatBubble>
            ))}
            {asking && <p className="t-caption m-0 text-muted">{en.help.thinking}</p>}
            {feedback && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  icon="check"
                  label={en.help.helped}
                  onClick={() => {
                    answered(true);
                    setLines((l) => [...l, { from: 'bot', text: en.help.glad }]);
                  }}
                />
                <Button
                  variant="tertiary"
                  label={en.help.stillNeed}
                  onClick={() => {
                    answered(false);
                    if (store === null)
                      setLines((l) => [...l, { from: 'bot', text: en.help.notSureSkipa }]);
                    else setPhase('form');
                  }}
                />
              </div>
            )}
            {offerStore && !feedback && (
              <Button
                size="lg"
                full
                icon="support"
                label={en.help.messageStore}
                onClick={() => {
                  setPhase('form');
                }}
              />
            )}
            <QuestionChips
              label={lines.length === 0 ? en.help.chipsStart : en.help.chipsMore}
              questions={chips.filter((c) => !asked.has(c))}
              onAsk={(q) => void ask(q)}
              disabled={asking}
            />
          </div>
          <form
            className="flex flex-none items-center gap-2 border-t border-subtle bg-surface py-2 pr-2 pl-4"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
          >
            <label htmlFor="sk-help-ask" className="sr-only">
              {en.help.askLabel}
            </label>
            <input
              id="sk-help-ask"
              value={question}
              maxLength={300}
              placeholder={en.help.askPlaceholder}
              onChange={(e) => {
                setQuestion(e.target.value);
              }}
              className="h-[48px] min-w-0 flex-1 rounded-pill border-[1.5px] border-strong bg-page px-4 text-[16px]/[24px] font-medium outline-none focus-visible:shadow-focus"
            />
            <Button
              type="submit"
              icon="send"
              iconOnly
              label={en.help.send}
              disabled={question.trim() === '' || asking}
            />
          </form>
        </>
      )}

      {phase === 'form' && store !== null && (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <h2 className="t-h2 m-0">{en.help.formTitle(store.storeName)}</h2>
            <p className="t-body m-0 text-secondary">{en.help.formBody(store.branchName)}</p>
            <TextArea
              label={en.help.whatsWrong}
              maxLength={4000}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setFormError(null);
              }}
              {...(formError === 'message' ? { error: en.help.whatsWrongEmpty } : {})}
            />
            {shopper === null && (
              <TextField
                kind="email"
                label={en.help.guestEmail}
                hint={en.help.guestEmailHint}
                optional
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFormError(null);
                }}
                {...(formError === 'email' ? { error: en.receipt.emailInvalid } : {})}
              />
            )}
            <div className="flex flex-col gap-[6px] rounded-md bg-sunken px-[14px] py-3">
              <span className="t-label flex items-center gap-[6px]">
                <Icon glyph="copy" size={16} />
                {en.help.attached}
              </span>
              <span className="t-caption text-secondary">{attached}</span>
            </div>
            {formError === 'failed' && (
              <Feedback kind="alert" tone="error" title={en.help.failed} />
            )}
          </div>
          <div className="flex-none p-4">
            <Button
              size="lg"
              full
              icon="send"
              label={en.help.sendToStore}
              loading={sending}
              onClick={() => void send()}
            />
          </div>
        </>
      )}

      {phase === 'sent' && store !== null && (
        <>
          <div className="flex flex-1 flex-col items-center justify-center gap-[14px] p-6 text-center">
            <span className="flex size-[80px] items-center justify-center rounded-full bg-status-success text-status-on-success">
              <Icon glyph="send" size={40} />
            </span>
            <h2 className="t-h1 m-0">{en.help.sentTitle}</h2>
            <p className="t-body-lg m-0 text-secondary">
              {queued ? en.help.queued : en.help.sentBody(store.storeName)}
            </p>
            {ticket !== null && (
              <>
                <StatusChip status="new" label={en.support.status.new} />
                <span className="t-caption text-muted">
                  {order === null
                    ? en.help.sentTicketNoOrder(ticket.ticketNumber)
                    : en.help.sentTicket(ticket.ticketNumber)}
                </span>
              </>
            )}
          </div>
          <div className="flex flex-none flex-col gap-2 p-4">
            {ticket !== null && (
              <Button
                size="lg"
                full
                label={en.help.seeConversation}
                onClick={() => {
                  onClose();
                  void navigate({ to: '/support/$ticketId', params: { ticketId: ticket.id } });
                }}
              />
            )}
            <Button variant="tertiary" size="lg" full label={en.help.back} onClick={onClose} />
          </div>
        </>
      )}
    </FullScreen>
  );
}
