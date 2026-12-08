// What the help chat does with shoppers' questions (SD-FAQs, below the list): the questions it
// couldn't match in the last 7 days (gap 25), and "Test the help chat" (gap 27).
import { Button, Feedback, SkeletonTable, TextField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { watWhen } from '../../lib/format.ts';
import { confidenceLevel, unmatchedQuery, useTestMatch, type Faq } from './faqs.ts';

const f = en.faqs;
const card = 'flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5';

export function Unmatched({
  branchId,
  place,
  now,
  onAdd,
}: {
  branchId: string | null;
  place: string;
  now: Date;
  /** Head office only: start an answer with the question's words. */
  onAdd: ((question: string) => void) | null;
}) {
  const t = f.unmatched;
  const questions = useQuery(unmatchedQuery(branchId));
  return (
    <section aria-labelledby="unmatched-title" className={card}>
      <div className="flex flex-col gap-1">
        <h2 id="unmatched-title" className="t-d-h3 m-0">
          {t.title}
        </h2>
        <span className="t-d-caption text-secondary">{t.where(place)}</span>
      </div>
      {questions.isError ? (
        <Feedback kind="alert" tone="error" title={describeError(questions.error).body} />
      ) : questions.isPending ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : questions.data.data.length === 0 ? (
        <span className="t-d-body text-secondary">{t.none}</span>
      ) : (
        <ul aria-labelledby="unmatched-title" className="m-0 flex list-none flex-col p-0">
          {questions.data.data.slice(0, 8).map((q) => (
            <li
              key={q.question}
              className="flex items-center justify-between gap-3 border-b border-subtle py-2 last:border-b-0"
            >
              <span className="flex min-w-0 flex-col">
                <b className="t-d-label">“{q.question}”</b>
                <span className="t-d-caption text-secondary">
                  {t.times(q.count)} · {t.last(watWhen(q.lastAskedAt, now))}
                </span>
              </span>
              {onAdd !== null && (
                <Button
                  variant="tertiary"
                  size="sm"
                  icon="plus"
                  label={t.add}
                  aria-label={t.addFor(q.question)}
                  onClick={() => {
                    onAdd(q.question);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <span className="t-d-caption text-muted">{t.note}</span>
    </section>
  );
}

export function TestChat({ faqs }: { faqs: readonly Faq[] }) {
  const t = f.test;
  const [query, setQuery] = useState('');
  const [tried, setTried] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const match = useTestMatch();
  const bad = query.trim() === '' || query.trim().length > 300;
  const result = match.data;
  const faqId = result?.faqId;
  const mine = typeof faqId === 'string' ? faqs.find((x) => x.id === faqId) : undefined;
  return (
    <section aria-labelledby="test-chat-title" className={card}>
      <h2 id="test-chat-title" className="t-d-h3 m-0">
        {t.title}
      </h2>
      <span className="t-d-caption text-secondary">{t.body}</span>
      <form
        noValidate
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (bad) return;
          setAsked(query.trim());
          match.mutate(query.trim());
        }}
      >
        <TextField
          className="flex-1"
          label={t.label}
          placeholder={t.placeholder}
          maxLength={300}
          value={query}
          {...(tried && bad ? { error: t.error } : {})}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
        <Button type="submit" className="mt-[26px]" label={t.ask} loading={match.isPending} />
      </form>
      {match.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(match.error).body} />
      )}
      {result !== undefined && asked !== null && (
        <div role="status" className="flex flex-col gap-2">
          <span className="self-end rounded-md bg-(--indigo-100) px-3 py-2 t-d-body">{asked}</span>
          {result.matched && typeof result.answer === 'string' ? (
            <>
              <span className="rounded-md border border-subtle bg-page px-3 py-2 t-d-body">
                {result.answer}
              </span>
              <span className="t-d-caption text-secondary">
                {mine === undefined
                  ? t.matchedSkipa(t.level[confidenceLevel(result.confidence)])
                  : t.matchedYours(mine.question, t.level[confidenceLevel(result.confidence)])}
              </span>
              {mine !== undefined && (mine.branchAnswers ?? []).length > 0 && (
                <span className="t-d-caption text-muted">{t.general}</span>
              )}
              {result.offerSupport && <span className="t-d-caption text-muted">{t.support}</span>}
            </>
          ) : (
            <span className="t-d-body text-secondary">{t.noMatch}</span>
          )}
        </div>
      )}
    </section>
  );
}
