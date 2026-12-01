// Start your shift (Exit-F01, AD-04, RB-02, RB-06): the checker's own work email, then a 6-digit
// emailed code; "Resend code" after the time the API gives. Wrong and expired codes are said under
// the code. An invite fills in the email and sends its token with the code request (RB-03).
import { unwrap, type Schema } from '@skipa/api-client';
import { Button, Feedback, OtpField, TextField, Wordmark } from '@skipa/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';

import { api, APP } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { sessionQuery } from '../../session.ts';

/** Only same-app paths: `next` comes from the URL, so never follow it off-site. */
export function safeNext(next: unknown): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

/** Seconds left until a code can be resent, counting down once a second. */
function useCountdown(until: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const t = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(t);
    };
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
}

const clock = (s: number) => `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;

export function SignInForm({
  next,
  notice,
  invite,
}: {
  next?: string;
  notice?: 'ended' | 'handedOver';
  invite?: { token: string; email: string; welcome: ReactNode };
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(invite?.email ?? '');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Schema<'OtpChallenge'> | null>(null);
  const [secondStep, setSecondStep] = useState(false);
  const resendIn = useCountdown(challenge?.resendAfter ?? null);

  const request = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/auth/otp', {
          body: {
            destination: email.trim(),
            purpose: 'staff_sign_in',
            surface: APP,
            ...(invite === undefined ? {} : { inviteToken: invite.token }),
          },
        }),
      ),
    onSuccess: (c) => {
      setChallenge(c);
      setCode('');
      verify.reset();
    },
  });

  const verify = useMutation({
    mutationFn: (value: string) => {
      if (challenge === null) throw new Error('no challenge');
      return unwrap(
        api.POST('/v1/auth/otp/verify', {
          body: { challengeId: challenge.challengeId, code: value },
        }),
      );
    },
    onSuccess: async (session) => {
      if (session.secondStepRequired === true) {
        setSecondStep(true);
        return;
      }
      // Fetch now: the guard reads the cache, and nothing observes the session to refetch it.
      await queryClient.query({ ...sessionQuery, staleTime: 0 });
      await navigate({ to: safeNext(next) });
    },
  });

  const codeError = verify.error === null ? undefined : describeError(verify.error).body;
  const banner =
    notice === 'ended' ? en.signIn.ended : notice === 'handedOver' ? en.signIn.handedOver : null;

  return (
    <main className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center gap-4 p-6">
      <div className="flex flex-col gap-[6px]">
        <Wordmark height={32} />
        <span className="t-micro text-muted uppercase tracking-[0.08em]">{en.signIn.eyebrow}</span>
      </div>
      {banner !== null && challenge === null && (
        <Feedback kind="alert" tone="info" title={banner.title} body={banner.body} />
      )}
      {invite !== undefined && challenge === null && (
        <Feedback kind="alert" tone="info" title={invite.welcome} />
      )}
      <h1 className="t-h1 m-0 md:text-[32px]/[36px]">
        {challenge !== null
          ? en.signIn.codeTitle
          : notice === 'ended'
            ? en.signIn.titleAgain
            : en.signIn.title}
      </h1>
      <p className="t-body m-0 text-secondary">
        {challenge === null ? en.signIn.body : en.signIn.codeBody(challenge.destinationMasked)}
      </p>
      {request.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(request.error).body} />
      )}
      {secondStep && <Feedback kind="alert" tone="info" title={en.signIn.secondStep} />}
      {challenge === null ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            request.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <TextField
            label={en.signIn.emailLabel}
            kind="email"
            autoComplete="email"
            required
            readOnly={invite !== undefined}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
          <Button
            type="submit"
            size="lg"
            full
            label={en.signIn.sendCode}
            loading={request.isPending}
          />
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) verify.mutate(code);
          }}
          className="flex flex-col gap-4"
        >
          <OtpField
            label={en.signIn.codeLabel}
            digitLabel={en.signIn.digit}
            value={code}
            onChange={setCode}
            onComplete={(value) => {
              verify.mutate(value);
            }}
            {...(codeError === undefined
              ? resendIn > 0
                ? { hint: en.signIn.resendIn(clock(resendIn)) }
                : {}
              : { error: codeError })}
            // The code step opens with the cursor in the first box (canvas EX-F01).
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the only field on this step
            autoFocus
          />
          <Button
            type="submit"
            size="lg"
            full
            label={en.signIn.verify}
            loading={verify.isPending}
          />
          {resendIn === 0 && (
            <Button
              variant="link"
              label={en.signIn.resend}
              loading={request.isPending}
              onClick={() => {
                request.mutate();
              }}
            />
          )}
          {invite === undefined && (
            <Button
              variant="link"
              label={en.signIn.changeEmail}
              onClick={() => {
                setChallenge(null);
                verify.reset();
              }}
            />
          )}
        </form>
      )}
      <span className="t-caption text-muted">{en.signIn.note}</span>
    </main>
  );
}
