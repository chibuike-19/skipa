// Add or edit a question (SD-FAQs "Edit question"): the question as shoppers ask it, other ways
// they ask (keywords), the answer, the screens to suggest it on, the order states it is for, and
// whether it offers store support and is shown at all. Checked with the API's limits first.
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Feedback,
  SidePanel,
  TextArea,
  TextField,
  Toggle,
} from '@skipa/ui';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import {
  ANSWER_MAX,
  FAQ_ORDER_STATES,
  faqProblem,
  HELP_SCREENS,
  QUESTION_MAX,
  splitKeywords,
  useFaqAction,
  type Faq,
} from './faqs.ts';

const f = en.faqs;
const p = f.panel;

function Choices<T extends string>({
  legend,
  hint,
  options,
  labels,
  value,
  onChange,
}: {
  legend: string;
  hint: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
      <legend className="t-d-label mb-1 p-0">{legend}</legend>
      <div className="grid grid-cols-2 gap-x-4">
        {options.map((o) => (
          <Checkbox
            key={o}
            label={labels[o]}
            checked={value.includes(o)}
            onCheckedChange={(on) => {
              onChange(on ? [...value, o] : value.filter((x) => x !== o));
            }}
          />
        ))}
      </div>
      <span className="t-d-caption text-secondary">{hint}</span>
    </fieldset>
  );
}

export function FaqPanel({
  faq,
  onClose,
  onDone,
}: {
  /** The FAQ to edit, or null to add one. */
  faq: Faq | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [question, setQuestion] = useState(faq?.question ?? '');
  const [keywords, setKeywords] = useState((faq?.keywords ?? []).join(', '));
  const [answer, setAnswer] = useState(faq?.answer ?? '');
  // Values the form doesn't offer are kept as they are, since the PUT replaces the whole FAQ.
  const [screens, setScreens] = useState<string[]>(faq?.screens ?? []);
  const [orderStates, setOrderStates] = useState<string[]>(faq?.orderStates ?? []);
  const [offerSupport, setOfferSupport] = useState(faq?.offerSupport ?? false);
  const [active, setActive] = useState(faq?.active ?? true);
  const [tried, setTried] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const action = useFaqAction();
  const problem = faqProblem({ question, answer });

  const submit = () => {
    setTried(true);
    if (problem.question || problem.answer) return;
    const input = {
      question: question.trim(),
      answer: answer.trim(),
      keywords: splitKeywords(keywords),
      screens,
      orderStates,
      offerSupport,
      active,
    };
    action.mutate(
      faq === null ? { kind: 'create', input } : { kind: 'update', faqId: faq.id, input },
      {
        onSuccess: () => {
          onDone(faq === null ? f.done.added : f.done.saved);
        },
      },
    );
  };

  return (
    <SidePanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={faq === null ? p.addTitle : p.editTitle}
    >
      <form
        noValidate
        className="flex flex-1 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          label={p.question}
          maxLength={QUESTION_MAX}
          value={question}
          {...(tried && problem.question ? { error: p.errors.question } : {})}
          onChange={(e) => {
            setQuestion(e.target.value);
          }}
        />
        <TextField
          label={p.keywords}
          hint={p.keywordsHint}
          value={keywords}
          onChange={(e) => {
            setKeywords(e.target.value);
          }}
        />
        <TextArea
          label={p.answer}
          hint={p.answerHint}
          rows={4}
          maxLength={ANSWER_MAX}
          value={answer}
          {...(tried && problem.answer ? { error: p.errors.answer } : {})}
          onChange={(e) => {
            setAnswer(e.target.value);
          }}
        />
        <Choices
          legend={p.screens}
          hint={p.screensHint}
          options={HELP_SCREENS}
          labels={f.screens}
          value={screens}
          onChange={setScreens}
        />
        <Choices
          legend={p.orderStates}
          hint={p.orderStatesHint}
          options={FAQ_ORDER_STATES}
          labels={f.orderStates}
          value={orderStates}
          onChange={setOrderStates}
        />
        <Toggle label={p.offerSupport} checked={offerSupport} onCheckedChange={setOfferSupport} />
        <Toggle label={p.active} checked={active} onCheckedChange={setActive} />
        {action.error !== null && (
          <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          {faq === null ? (
            <span />
          ) : (
            <Button
              type="button"
              variant="tertiary"
              icon="trash"
              label={p.delete}
              onClick={() => {
                setConfirmDelete(true);
              }}
            />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" label={p.cancel} onClick={onClose} />
            <Button type="submit" label={p.save} loading={action.isPending} />
          </div>
        </div>
      </form>
      {faq !== null && confirmDelete && (
        <ConfirmDialog
          open
          tone="error"
          glyph="trash"
          onOpenChange={(open) => {
            if (!open) setConfirmDelete(false);
          }}
          title={f.deleteDialog.title(faq.question)}
          description={f.deleteDialog.body}
          actions={
            <>
              <Button
                variant="tertiary"
                label={f.deleteDialog.cancel}
                onClick={() => {
                  setConfirmDelete(false);
                }}
              />
              <Button
                variant="destructive"
                label={f.deleteDialog.confirm}
                loading={action.isPending}
                onClick={() => {
                  action.mutate(
                    { kind: 'delete', faqId: faq.id },
                    {
                      onSuccess: () => {
                        onDone(f.done.deleted);
                      },
                    },
                  );
                }}
              />
            </>
          }
        >
          {action.error !== null && (
            <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
          )}
        </ConfirmDialog>
      )}
    </SidePanel>
  );
}
