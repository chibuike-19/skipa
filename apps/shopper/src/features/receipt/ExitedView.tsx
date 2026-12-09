// After exit (SH-F05 05.4–05.5; SH-24, ST-01, Q03): shown when the exit check reaches the phone.
// Registered shoppers see today's star; guests are invited to register and claim it. The rating is
// optional; with no signal it is kept and sent later. Then, once, the offer to add Skipa to the
// home screen (SH-F09: "after a completed visit, never during payment"). The visit is over, so Skipa
// home is always one tap away, and the main button once the rating is in.
import { unwrap } from '@skipa/api-client';
import { Button, Feedback, Icon, StarRating, TextArea } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';
import { starsQuery } from '../../routes/_tabs/profile.tsx';
import { useSession } from '../../session.tsx';
import { StarsBadge } from '../home/bits.tsx';
import { InstallPrompt, useInstallOffer } from '../install/InstallPrompt.tsx';
import { queueRating } from '../outbox/mutations.ts';
import { saveReceipt, type LoadedReceipt, type Receipt } from './receipt-cache.ts';

type Sent = 'no' | 'sending' | 'sent' | 'queued';

export function ExitedView({
  receipt,
  onViewReceipt,
}: {
  receipt: Receipt;
  onViewReceipt: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { shopper } = useSession();
  const registered = shopper !== null;
  const stars = useQuery({ ...starsQuery, enabled: registered });
  const store = receipt.store.displayName;
  const here = stars.data?.byStore.find((s) => s.storeName === store);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState<Sent>(typeof receipt.rating === 'number' ? 'sent' : 'no');
  const install = useInstallOffer();
  const { offerInstall } = install;

  // Today's star is added on Exited (IR-14): fetch the new count.
  useEffect(() => {
    if (registered) void queryClient.invalidateQueries({ queryKey: starsQuery.queryKey });
  }, [registered, queryClient]);

  // Offered once per phone, after the visit is complete.
  useEffect(() => {
    offerInstall();
  }, [offerInstall]);

  // Once rated, opening this receipt again shows the receipt, not the rating: on leaving, the copy
  // in memory and the one on the phone learn the score (sent now or waiting in the outbox).
  const ratedScore = useRef<number | null>(null);
  useEffect(
    () => () => {
      const score = ratedScore.current;
      if (score === null) return;
      const key = ['receipt', receipt.id];
      const cached = queryClient.getQueryData<LoadedReceipt>(key);
      if (cached === undefined) return;
      const updated = { ...cached.receipt, rating: score, ratingPrompt: false };
      queryClient.setQueryData<LoadedReceipt>(key, { ...cached, receipt: updated });
      void saveReceipt(updated);
    },
    [queryClient, receipt.id],
  );

  const rated = sent === 'sent' || sent === 'queued';
  const goHome = () => void navigate({ to: '/' });

  const words = en.exited.rateWords;
  const send = async () => {
    if (score === null) return;
    const body = { score, ...(comment.trim() === '' ? {} : { comment: comment.trim() }) };
    setSent('sending');
    track('rating_submitted', { score });
    try {
      if (!navigator.onLine) throw new Error('offline');
      await unwrap(
        api.POST('/v1/receipts/{receiptId}/rating', {
          params: { path: { receiptId: receipt.id } },
          body,
        }),
      );
      ratedScore.current = score;
      setSent('sent');
    } catch {
      await queueRating(receipt.id, body).catch(() => undefined);
      ratedScore.current = score;
      setSent('queued');
    }
  };

  return (
    <>
      <main className="flex flex-1 flex-col items-center gap-4 overflow-y-auto bg-page px-6 pt-8 pb-4 text-center">
        <span className="flex size-[80px] items-center justify-center rounded-full bg-status-success text-status-on-success">
          <Icon glyph="exit" size={44} />
        </span>
        <h1 className="t-h1 m-0">{en.exited.title}</h1>
        <p className="t-body-lg m-0 text-secondary">{en.exited.body(store)}</p>
        {registered ? (
          <div className="flex flex-col items-center gap-[6px] rounded-md bg-brand-accent-subtle px-4 py-3">
            <span className="t-label">{en.exited.star}</span>
            {here !== undefined && <StarsBadge count={here.stars} />}
          </div>
        ) : (
          <p className="t-body m-0 rounded-md border border-subtle bg-surface px-4 py-3">
            {en.exited.guest}{' '}
            <Link to="/register" className="text-link underline">
              {en.exited.register}
            </Link>
          </p>
        )}
        {rated ? (
          <Feedback
            kind="alert"
            tone="success"
            title={en.exited.thanksTitle}
            body={sent === 'queued' ? en.exited.queued : en.exited.thanksBody(store)}
          />
        ) : (
          <>
            <StarRating
              value={score}
              onChange={setScore}
              legend={en.exited.rateLegend}
              words={words}
              caption={score === null ? en.exited.tapStar : en.exited.rated(words[score - 1] ?? '')}
              starLabel={en.exited.starLabel}
            />
            <TextArea
              label={en.exited.commentLabel}
              placeholder={en.exited.commentHint}
              optional
              maxLength={500}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
              }}
              className="w-full text-left"
            />
          </>
        )}
      </main>
      <div className="flex flex-col gap-2 bg-page p-4">
        {rated ? (
          <Button size="lg" full icon="home" label={en.common.goHome} onClick={goHome} />
        ) : (
          <Button
            size="lg"
            full
            label={en.exited.sendRating}
            disabled={score === null}
            loading={sent === 'sending'}
            onClick={() => void send()}
          />
        )}
        <Button
          variant="tertiary"
          size="lg"
          full
          label={en.receipt.viewReceipt}
          onClick={onViewReceipt}
        />
        {!rated && (
          <Button variant="tertiary" size="lg" full label={en.common.goHome} onClick={goHome} />
        )}
      </div>
      <InstallPrompt open={install.open} onOpenChange={install.setOpen} storeName={store} />
    </>
  );
}
