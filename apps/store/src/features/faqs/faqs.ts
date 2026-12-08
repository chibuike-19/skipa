// Store FAQs (SD-FAQs, HP-02): the organisation's answers the help chat uses before offering store
// support. Everyone in the dashboard reads them; head office (faqs.update) adds, edits and deletes.
// An edit replaces the whole FAQ (PUT), so the form sends every field.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type Faq = Schema<'Faq'>;
export type FaqInput = Schema<'FaqInput'>;
export type FaqMatch = Schema<'FaqMatch'>;
export type UnmatchedQuestion = Schema<'UnmatchedQuestions'>['data'][number];

const FAQS_KEY = ['store', 'faqs'] as const;

export const faqsQuery = () =>
  queryOptions({
    queryKey: FAQS_KEY,
    queryFn: () => unwrap(api.GET('/v1/store/faqs')),
    staleTime: 0,
  });

/** Questions the help chat couldn't answer in the last 7 days (gap 25), for a branch or all. */
export const unmatchedQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: [...FAQS_KEY, 'unmatched', branchId ?? 'all'],
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/faqs/unmatched', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 0,
  });

/** "Test the help chat" (gap 27): the answer a shopper would get; nothing is stored. */
export function useTestMatch() {
  return useMutation({
    mutationFn: (query: string) => unwrap(api.POST('/v1/store/faqs/match', { body: { query } })),
  });
}

/** How sure the match is, in words. */
export const confidenceLevel = (c: number): 'high' | 'medium' | 'low' =>
  c >= 0.8 ? 'high' : c >= 0.6 ? 'medium' : 'low';

/** The shopper app's help screens a store answer can be suggested on (HelpHost screens). */
export const HELP_SCREENS = ['scan', 'cart', 'pay', 'confirming', 'receipt', 'refund'] as const;

/** Order states worth tying an answer to (contract Order.status). */
export const FAQ_ORDER_STATES = [
  'pending',
  'paid',
  'failed',
  'exited',
  'refund_requested',
  'refunded',
] as const;

/** The API's limits (support/service.ts faqValues). */
export const QUESTION_MAX = 300;
export const ANSWER_MAX = 2000;

export function faqProblem(input: { question: string; answer: string }) {
  const q = input.question.trim().length;
  const a = input.answer.trim().length;
  return {
    question: q < 3 || q > QUESTION_MAX,
    answer: a < 3 || a > ANSWER_MAX,
  };
}

/** "opening hours, Closing time ," → ["opening hours", "closing time"] (as the API stores them). */
export const splitKeywords = (text: string): string[] => [
  ...new Set(
    text
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k !== ''),
  ),
];

export type FaqAction =
  | { kind: 'create'; input: FaqInput }
  | { kind: 'update'; faqId: string; input: FaqInput }
  | { kind: 'delete'; faqId: string };

export function useFaqAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: FaqAction): Promise<void> => {
      switch (action.kind) {
        case 'create':
          await unwrap(api.POST('/v1/store/faqs', { body: action.input }));
          return;
        case 'update':
          await unwrap(
            api.PUT('/v1/store/faqs/{faqId}', {
              params: { path: { faqId: action.faqId } },
              body: action.input,
            }),
          );
          return;
        case 'delete':
          await unwrap(
            api.DELETE('/v1/store/faqs/{faqId}', { params: { path: { faqId: action.faqId } } }),
          );
          return;
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: FAQS_KEY });
    },
  });
}
