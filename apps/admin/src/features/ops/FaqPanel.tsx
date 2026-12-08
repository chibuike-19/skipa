// Add or edit a platform FAQ (SA-Support "Add platform FAQ"): the question as shoppers ask it, other
// ways they ask, the answer, the screens and order states it is for, whether it offers store
// support, its topic (gap 98) and whether it is shown. The API has no delete for platform FAQs: hide one instead.
// Checked against the API's limits first.
import {
  Button,
  Checkbox,
  Feedback,
  SelectField,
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
  FAQ_TOPICS,
  faqProblem,
  HELP_SCREENS,
  QUESTION_MAX,
  splitKeywords,
  useSaveFaq,
  type Faq,
  type FaqTopic,
} from './ops.ts';

const f = en.platformFaqs;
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
  const [topic, setTopic] = useState<FaqTopic | null>(faq?.topic ?? null);
  const [tried, setTried] = useState(false);
  const save = useSaveFaq();
  const problem = faqProblem({ question, answer });

  const submit = () => {
    setTried(true);
    if (problem.question || problem.answer) return;
    save.mutate(
      {
        faqId: faq?.id ?? null,
        input: {
          question: question.trim(),
          answer: answer.trim(),
          keywords: splitKeywords(keywords),
          screens,
          orderStates,
          offerSupport,
          active,
          topic,
        },
      },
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
        <SelectField
          label={p.topic}
          hint={p.topicHint}
          value={topic ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            setTopic(FAQ_TOPICS.find((x) => x === v) ?? null);
          }}
        >
          <option value="">{f.noTopic}</option>
          {FAQ_TOPICS.map((x) => (
            <option key={x} value={x}>
              {f.topics[x]}
            </option>
          ))}
        </SelectField>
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
        {save.error !== null && (
          <Feedback kind="alert" tone="error" title={describeError(save.error).body} />
        )}
        <div className="mt-auto flex justify-end gap-2">
          <Button type="button" variant="secondary" label={p.cancel} onClick={onClose} />
          <Button type="submit" label={p.save} loading={save.isPending} />
        </div>
      </form>
    </SidePanel>
  );
}
