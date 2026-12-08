// Only this file touches support_tickets, support_messages, faqs, faq_branch_answers and
// faq_synonyms.
// (Lists join organisations and users for names: read only.)
import type { TicketCategory, TicketStatus } from '@skipa/domain/support';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  faqBranchAnswers,
  faqs,
  faqSynonyms,
  supportMessages,
  supportTickets,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

// ---- tickets -------------------------------------------------------------------------------------

const ticketColumns = {
  id: supportTickets.id,
  organisationId: supportTickets.organisationId,
  branchId: supportTickets.branchId,
  ticketNumber: supportTickets.ticketNumber,
  orderId: supportTickets.orderId,
  shopperId: supportTickets.shopperId,
  deviceId: supportTickets.deviceId,
  guestContactId: supportTickets.guestContactId,
  category: sql<TicketCategory>`${supportTickets.category}`,
  status: sql<TicketStatus>`${supportTickets.status}`,
  contextSnapshot: supportTickets.contextSnapshot,
  firstReplyDueAt: supportTickets.firstReplyDueAt,
  firstRepliedAt: supportTickets.firstRepliedAt,
  escalatedToHeadOfficeAt: supportTickets.escalatedToHeadOfficeAt,
  escalatedToPlatformAt: supportTickets.escalatedToPlatformAt,
  resolvedAt: supportTickets.resolvedAt,
  rating: supportTickets.rating,
  clientRequestId: supportTickets.clientRequestId,
  createdAt: supportTickets.createdAt,
};
export type TicketRow = NonNullable<Awaited<ReturnType<typeof ticketById>>>;

export async function ticketById(tx: Tx, id: string) {
  const [row] = await tx
    .select(ticketColumns)
    .from(supportTickets)
    .where(eq(supportTickets.id, id));
  return row;
}

export async function lockTicket(tx: Tx, id: string) {
  const [row] = await tx
    .select(ticketColumns)
    .from(supportTickets)
    .where(eq(supportTickets.id, id))
    .for('update');
  return row;
}

export async function ticketByClientRequest(tx: Tx, clientRequestId: string) {
  const [row] = await tx
    .select(ticketColumns)
    .from(supportTickets)
    .where(eq(supportTickets.clientRequestId, clientRequestId));
  return row;
}

/** Gap-free per branch: T-LK-00231 (AD §7.3). */
export async function nextTicketNumber(tx: Tx, branchId: string): Promise<number> {
  const result = await tx.execute<{ value: string }>(sql`
    INSERT INTO branch_counters (branch_id, counter, next_value) VALUES (${branchId}, 'ticket', 2)
    ON CONFLICT (branch_id, counter)
      DO UPDATE SET next_value = branch_counters.next_value + 1
    RETURNING next_value - 1 AS value`);
  const row = result.rows[0];
  if (!row) throw new Error('ticket counter returned no row');
  return Number(row.value);
}

/** Idempotent per client request (the phone's outbox): undefined when it already exists. */
export async function insertTicket(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string;
    ticketNumber: string;
    orderId: string | null;
    shopperId: string | null;
    deviceId: string | null;
    guestContactId: string | null;
    category: TicketCategory;
    contextSnapshot: unknown;
    firstReplyDueAt: Date;
    clientRequestId: string;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const created = await tx
    .insert(supportTickets)
    .values({ ...values, status: 'new', createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: supportTickets.clientRequestId })
    .returning({ id: supportTickets.id });
  return created[0]?.id;
}

export async function updateTicket(
  tx: Tx,
  id: string,
  patch: Partial<{
    status: TicketStatus;
    firstRepliedAt: Date;
    escalatedToHeadOfficeAt: Date;
    escalatedToPlatformAt: Date;
    resolvedAt: Date | null;
    rating: number;
  }>,
  now: Date,
) {
  await tx
    .update(supportTickets)
    .set({ ...patch, updatedAt: now })
    .where(eq(supportTickets.id, id));
}

export type TicketListRow = {
  id: string;
  ticket_number: string;
  status: TicketStatus;
  category: string;
  branch_id: string;
  store_name: string;
  order_id: string | null;
  context_snapshot: unknown;
  first_reply_due_at: Date | string;
  first_replied_at: Date | string | null;
  resolved_at: Date | string | null;
  rating: number | null;
  created_at: Date | string;
  last_message_at: Date | string | null;
  last_author: string | null;
  last_body: string | null;
  subject: string | null;
  shopper_id: string | null;
  organisation_id: string;
  escalated_to_platform_at: Date | string | null;
  escalated_to_head_office_at: Date | string | null;
};

const LIST_SELECT = sql`
  SELECT t.id, t.ticket_number, t.status, t.category, t.branch_id, og.name AS store_name,
         t.order_id, t.context_snapshot, t.first_reply_due_at, t.first_replied_at, t.resolved_at,
         t.rating, t.created_at, m.created_at AS last_message_at, m.author_type AS last_author,
         m.body AS last_body, f.body AS subject, t.shopper_id, t.organisation_id, t.escalated_to_platform_at,
         t.escalated_to_head_office_at
    FROM support_tickets t
    JOIN organisations og ON og.id = t.organisation_id
    LEFT JOIN LATERAL (
      SELECT created_at, author_type, body FROM support_messages
       WHERE ticket_id = t.id AND internal_note = false
       ORDER BY created_at DESC, id DESC LIMIT 1) m ON true
    LEFT JOIN LATERAL (
      SELECT body FROM support_messages
       WHERE ticket_id = t.id AND author_type = 'shopper'
       ORDER BY created_at, id LIMIT 1) f ON true`;

export async function ticketView(tx: Tx, id: string) {
  const result = await tx.execute<TicketListRow>(sql`${LIST_SELECT} WHERE t.id = ${id}`);
  return result.rows[0];
}

/** Lists (shopper, store inbox, admin), newest first; cursor on (created_at, id). */
export async function listTickets(
  tx: Tx,
  filter: {
    owner?: { deviceId: string | null; shopperId: string | null };
    branchIds?: readonly string[];
    statuses?: readonly string[];
    lateAt?: Date;
    escalated?: boolean;
    before?: { createdAt: Date; id: string };
    limit: number;
  },
) {
  const where = [sql`true`];
  if (filter.owner) {
    const { deviceId, shopperId } = filter.owner;
    where.push(
      sql`(${deviceId !== null ? sql`t.device_id = ${deviceId}` : sql`false`} OR ${
        shopperId !== null ? sql`t.shopper_id = ${shopperId}` : sql`false`
      })`,
    );
  }
  if (filter.branchIds)
    where.push(sql`t.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`);
  if (filter.statuses) where.push(sql`t.status = ANY(${`{${filter.statuses.join(',')}}`}::text[])`);
  if (filter.lateAt)
    where.push(
      sql`t.status <> 'resolved' AND t.first_replied_at IS NULL AND t.first_reply_due_at < ${filter.lateAt.toISOString()}::timestamptz`,
    );
  if (filter.escalated !== undefined)
    where.push(
      filter.escalated
        ? sql`t.escalated_to_platform_at IS NOT NULL`
        : sql`t.escalated_to_platform_at IS NULL`,
    );
  if (filter.before)
    where.push(
      sql`(t.created_at, t.id) < (${filter.before.createdAt.toISOString()}::timestamptz, ${filter.before.id}::uuid)`,
    );
  const result = await tx.execute<TicketListRow>(sql`
    ${LIST_SELECT}
     WHERE ${sql.join(where, sql` AND `)}
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT ${filter.limit + 1}`);
  return result.rows;
}

/** support.sla_watch: open tickets past their first-reply time not yet escalated to head office. */
export async function lateNotEscalated(tx: Tx, now: Date) {
  return tx
    .select(ticketColumns)
    .from(supportTickets)
    .where(
      and(
        sql`${supportTickets.status} <> 'resolved'`,
        sql`${supportTickets.firstRepliedAt} IS NULL`,
        sql`${supportTickets.escalatedToHeadOfficeAt} IS NULL`,
        sql`${supportTickets.firstReplyDueAt} < ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(supportTickets.firstReplyDueAt));
}

// ---- messages ------------------------------------------------------------------------------------

export type AuthorType = 'shopper' | 'store' | 'skipa' | 'bot' | 'system';

/** Idempotent per client message id: undefined when it already exists. */
export async function insertMessage(
  tx: Tx,
  row: {
    id: string;
    ticketId: string;
    organisationId: string;
    authorType: AuthorType;
    authorId: string | null;
    body: string;
    internalNote: boolean;
    clientMessageId: string | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const created = await tx
    .insert(supportMessages)
    .values({ ...values, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: supportMessages.id });
  return created[0]?.id;
}

export async function messageByClientId(tx: Tx, clientMessageId: string) {
  const [row] = await tx
    .select({ id: supportMessages.id, ticketId: supportMessages.ticketId })
    .from(supportMessages)
    .where(eq(supportMessages.clientMessageId, clientMessageId));
  return row;
}

export type MessageRow = {
  id: string;
  author_type: AuthorType;
  author_name: string | null;
  body: string;
  internal_note: boolean;
  created_at: Date | string;
};

const MESSAGE_SELECT = sql`
  SELECT m.id, m.author_type, u.name AS author_name, m.body, m.internal_note, m.created_at
    FROM support_messages m
    LEFT JOIN users u ON u.id = m.author_id AND m.author_type IN ('store', 'skipa')`;

export async function messages(tx: Tx, ticketId: string, includeInternal: boolean) {
  const result = await tx.execute<MessageRow>(sql`
    ${MESSAGE_SELECT}
     WHERE m.ticket_id = ${ticketId} ${includeInternal ? sql`` : sql`AND m.internal_note = false`}
     ORDER BY m.created_at, m.id`);
  return result.rows;
}

export async function message(tx: Tx, id: string) {
  const result = await tx.execute<MessageRow>(sql`${MESSAGE_SELECT} WHERE m.id = ${id}`);
  return result.rows[0];
}

// ---- FAQs (HP-01–05, HP-15) ----------------------------------------------------------------------

const faqColumns = {
  id: faqs.id,
  scope: faqs.scope,
  organisationId: faqs.organisationId,
  question: faqs.question,
  answer: faqs.answer,
  keywords: faqs.keywords,
  screens: faqs.screens,
  orderStates: faqs.orderStates,
  offerSupport: faqs.offerSupport,
  active: faqs.active,
  sortOrder: faqs.sortOrder,
  topic: faqs.topic,
};
export type FaqRow = NonNullable<Awaited<ReturnType<typeof faqById>>>;

export async function faqById(tx: Tx, id: string) {
  const [row] = await tx.select(faqColumns).from(faqs).where(eq(faqs.id, id));
  return row;
}

/** Platform FAQs (organisationId null) or one organisation's, in their order. */
export async function faqsOf(tx: Tx, organisationId: string | null) {
  return tx
    .select(faqColumns)
    .from(faqs)
    .where(
      organisationId === null
        ? eq(faqs.scope, 'platform')
        : and(eq(faqs.scope, 'organisation'), eq(faqs.organisationId, organisationId)),
    )
    .orderBy(asc(faqs.sortOrder), asc(faqs.question));
}

export interface FaqValues {
  question: string;
  answer: string;
  keywords: string[];
  screens: string[];
  orderStates: string[];
  offerSupport: boolean;
  active: boolean;
  topic: string | null;
}

export async function insertFaq(
  tx: Tx,
  row: FaqValues & { id: string; organisationId: string | null; updatedBy: string; now: Date },
) {
  const { now, organisationId, ...values } = row;
  await tx.insert(faqs).values({
    ...values,
    scope: organisationId === null ? 'platform' : 'organisation',
    organisationId,
    updatedAt: now,
  });
}

export async function updateFaq(
  tx: Tx,
  id: string,
  values: FaqValues & { updatedBy: string },
  now: Date,
) {
  await tx
    .update(faqs)
    .set({ ...values, updatedAt: now })
    .where(eq(faqs.id, id));
}

// ---- a different answer at one branch (gap 26) --------------------------------------------------

/** The branch answers of some FAQs, by FAQ, in branch order. */
export async function branchAnswersOf(tx: Tx, faqIds: readonly string[]) {
  const byFaq = new Map<string, { branchId: string; answer: string }[]>();
  if (faqIds.length === 0) return byFaq;
  const rows = await tx
    .select({
      faqId: faqBranchAnswers.faqId,
      branchId: faqBranchAnswers.branchId,
      answer: faqBranchAnswers.answer,
    })
    .from(faqBranchAnswers)
    .where(inArray(faqBranchAnswers.faqId, [...faqIds]))
    .orderBy(asc(faqBranchAnswers.branchId));
  for (const r of rows) {
    const list = byFaq.get(r.faqId) ?? [];
    list.push({ branchId: r.branchId, answer: r.answer });
    byFaq.set(r.faqId, list);
  }
  return byFaq;
}

/** The answer to give at this branch, if it has its own. */
export async function branchAnswer(tx: Tx, faqId: string, branchId: string) {
  const [row] = await tx
    .select({ answer: faqBranchAnswers.answer })
    .from(faqBranchAnswers)
    .where(and(eq(faqBranchAnswers.faqId, faqId), eq(faqBranchAnswers.branchId, branchId)));
  return row?.answer;
}

/** Replace an FAQ's branch answers with these. */
export async function setBranchAnswers(
  tx: Tx,
  faq: { id: string; organisationId: string },
  answers: readonly { branchId: string; answer: string }[],
  updatedBy: string,
  now: Date,
) {
  await tx.delete(faqBranchAnswers).where(eq(faqBranchAnswers.faqId, faq.id));
  if (answers.length === 0) return;
  await tx.insert(faqBranchAnswers).values(
    answers.map((a) => ({
      faqId: faq.id,
      branchId: a.branchId,
      organisationId: faq.organisationId,
      answer: a.answer,
      updatedBy,
      updatedAt: now,
    })),
  );
}

export async function deleteFaq(tx: Tx, id: string) {
  await tx.delete(faqs).where(eq(faqs.id, id));
}

/** Suggested on a screen (HP-03): FAQs for that screen or for every screen, active, in order. */
export async function suggested(
  tx: Tx,
  filter: {
    organisationId: string | null;
    screen: string | undefined;
    orderState: string | null;
    limit: number;
  },
) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT f.id FROM faqs f
     WHERE f.active
       AND (f.scope = 'platform' ${
         filter.organisationId === null
           ? sql``
           : sql`OR f.organisation_id = ${filter.organisationId}`
       })
       AND (${filter.screen ?? null}::text IS NULL OR f.screens = '{}' OR ${filter.screen ?? null}::text = ANY(f.screens))
       AND (f.order_states = '{}' OR ${filter.orderState}::text = ANY(f.order_states))
     ORDER BY (f.scope = 'organisation') DESC, f.sort_order, f.question
     LIMIT ${filter.limit}`);
  return result.rows.map((r) => r.id);
}

export async function synonyms(tx: Tx) {
  const rows = await tx
    .select({ term: faqSynonyms.term, synonyms: faqSynonyms.synonyms })
    .from(faqSynonyms);
  return new Map(rows.map((r) => [r.term.toLowerCase(), r.synonyms]));
}

/**
 * AD §6.12: Postgres full-text search with synonym groups, plus trigram similarity of the
 * question. Confidence is the larger of: the share of the question's word groups the FAQ matches,
 * and how much of the FAQ's question the typed text resembles. Store FAQs win ties (HP-15).
 */
export async function match(
  tx: Tx,
  /** Each group is a websearch query of alternatives: `debited or charged or "paid twice"`. */
  filter: { organisationId: string | null; query: string; groups: string[]; limit: number },
) {
  const result = await tx.execute<{
    id: string;
    coverage: number;
    similarity: number;
    rank: number;
  }>(sql`
    WITH g AS (
      SELECT websearch_to_tsquery('english', g) AS q
        FROM jsonb_array_elements_text(${JSON.stringify(filter.groups)}::jsonb) g),
    usable AS (SELECT q FROM g WHERE numnode(q) > 0),
    anyword AS (
      SELECT coalesce(string_agg('(' || q::text || ')', ' | ')::tsquery, ''::tsquery) AS q
        FROM usable),
    scored AS (
      SELECT f.id, f.scope,
             coalesce((SELECT count(*) FROM usable u WHERE f.search_vector @@ u.q)::float
                      / nullif((SELECT count(*) FROM usable), 0), 0) AS coverage,
             word_similarity(${filter.query}, f.question) AS similarity,
             ts_rank(f.search_vector, (SELECT q FROM anyword)) AS rank
        FROM faqs f
       WHERE f.active
         AND (f.scope = 'platform' ${
           filter.organisationId === null
             ? sql``
             : sql`OR f.organisation_id = ${filter.organisationId}`
         }))
    SELECT id, coverage, similarity, rank FROM scored
     ORDER BY greatest(coverage, similarity) DESC, (scope = 'organisation') DESC, rank DESC
     LIMIT ${filter.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    coverage: r.coverage,
    similarity: r.similarity,
    rank: r.rank,
  }));
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    branchId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ipHash: null, ...row });
}

// ---- help questions (HP-15; lead, 7 Dec 2026) -------------------------------------------------

export async function insertHelpQuestion(
  tx: Tx,
  row: {
    organisationId: string;
    branchId: string | null;
    deviceId: string | null;
    faqId: string | null;
    matched: boolean;
    questionScrubbed: string | null;
    now: Date;
  },
) {
  const result = await tx.execute<{ id: string }>(sql`
    INSERT INTO help_questions (organisation_id, branch_id, device_id, faq_id, matched,
                                question_scrubbed, asked_at)
    VALUES (${row.organisationId}, ${row.branchId}, ${row.deviceId}, ${row.faqId}, ${row.matched},
            ${row.questionScrubbed}, ${row.now.toISOString()}::timestamptz)
    RETURNING id`);
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('help question not written');
  return id;
}

/** Once, by the device that asked, for an answered question: did it help? */
export async function recordHelped(
  tx: Tx,
  row: { id: string; deviceId: string; helped: boolean; now: Date },
) {
  const result = await tx.execute(sql`
    UPDATE help_questions SET helped = ${row.helped}, answered_at = ${row.now.toISOString()}::timestamptz
     WHERE id = ${row.id}::uuid AND device_id = ${row.deviceId}::uuid AND matched
       AND helped IS NULL`);
  return (result.rowCount ?? 0) > 0;
}

export async function helpQuestionOwner(tx: Tx, id: string) {
  const result = await tx.execute<{ device_id: string | null; matched: boolean }>(sql`
    SELECT device_id, matched FROM help_questions WHERE id = ${id}::uuid`);
  return result.rows[0];
}

/** Per FAQ since `since`: times shown, times said to help, times answered yes or no. */
/** Every store's use of each FAQ since `since` (gap 98; the super admin's list). */
export async function faqUsageAll(tx: Tx, since: Date) {
  const result = await tx.execute<{
    faq_id: string;
    asked: number;
    helped: number;
    rated: number;
    not_helped: number;
  }>(sql`
    SELECT faq_id, count(*)::int AS asked,
           count(*) FILTER (WHERE helped)::int AS helped,
           count(*) FILTER (WHERE helped IS NOT NULL)::int AS rated,
           count(*) FILTER (WHERE helped = false)::int AS not_helped
      FROM help_questions
     WHERE faq_id IS NOT NULL AND asked_at >= ${since.toISOString()}::timestamptz
     GROUP BY faq_id`);
  return new Map(result.rows.map((r) => [r.faq_id, r]));
}

/** The support screen's figures since `since` (gap 98). */
export async function supportFigures(tx: Tx, since: Date) {
  const result = await tx.execute<{
    open: number;
    escalated: number;
    median_first_reply_minutes: string | null;
    questions: number;
    solved: number;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM support_tickets WHERE status <> 'resolved') AS open,
      (SELECT count(*)::int FROM support_tickets
        WHERE status <> 'resolved' AND escalated_to_platform_at IS NOT NULL) AS escalated,
      (SELECT percentile_cont(0.5) WITHIN GROUP (
                ORDER BY extract(epoch FROM first_replied_at - created_at) / 60)
         FROM support_tickets
        WHERE first_replied_at IS NOT NULL AND created_at >= ${since.toISOString()}::timestamptz)
        AS median_first_reply_minutes,
      (SELECT count(*)::int FROM help_questions
        WHERE asked_at >= ${since.toISOString()}::timestamptz) AS questions,
      (SELECT count(*)::int FROM help_questions
        WHERE asked_at >= ${since.toISOString()}::timestamptz AND helped) AS solved`);
  return result.rows[0];
}

export async function faqUsage(tx: Tx, organisationId: string, since: Date) {
  const result = await tx.execute<{ faq_id: string; asked: number; helped: number; rated: number }>(
    sql`
    SELECT faq_id, count(*)::int AS asked,
           count(*) FILTER (WHERE helped)::int AS helped,
           count(*) FILTER (WHERE helped IS NOT NULL)::int AS rated
      FROM help_questions
     WHERE organisation_id = ${organisationId}::uuid AND faq_id IS NOT NULL
       AND asked_at >= ${since.toISOString()}::timestamptz
     GROUP BY faq_id`,
  );
  return new Map(result.rows.map((r) => [r.faq_id, r]));
}

/** Unmatched questions since `since` (the store's, or some branches'), newest first. */
export async function unmatchedQuestions(
  tx: Tx,
  filter: { organisationId: string; branchIds: readonly string[] | null; since: Date },
) {
  const result = await tx.execute<{ question_scrubbed: string; asked_at: Date | string }>(sql`
    SELECT question_scrubbed, asked_at FROM help_questions
     WHERE organisation_id = ${filter.organisationId}::uuid AND NOT matched
       AND question_scrubbed IS NOT NULL
       AND asked_at >= ${filter.since.toISOString()}::timestamptz
       AND (${filter.branchIds === null}
            OR branch_id = ANY(${`{${(filter.branchIds ?? []).join(',')}}`}::uuid[]))
     ORDER BY asked_at DESC
     LIMIT 5000`);
  return result.rows.map((r) => ({ question: r.question_scrubbed, askedAt: new Date(r.asked_at) }));
}
