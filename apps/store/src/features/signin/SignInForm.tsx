// Sign in (SD-Signin, RB-02, D-17): work email, then a 6-digit emailed code; no passwords. The
// four canvas states: email, code, wrong code (said under the code), expired code (title changes
// and the button sends a new one). "Resend" appears after the time the API gives. An invite fills
// in the email and sends its token with the code request (RB-03).
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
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

/** The indigo panel on the left (hidden on narrow screens). */
function Pitch() {
  return (
    <section className="hidden w-[420px] flex-none flex-col justify-between bg-(--indigo-700) p-10 text-(--white) lg:flex xl:w-[620px] xl:p-16">
      <div className="flex items-center gap-[10px]">
        <Wordmark height={36} fg="var(--paper)" />
        <span className="t-d-label pt-2 text-(--color-on-dark-muted)">{en.signIn.product}</span>
      </div>
      <div className="flex max-w-[460px] flex-col gap-4">
        <h2 className="m-0 font-display text-[44px]/[50px] font-extrabold tracking-[-0.02em]">
          {en.signIn.pitch}
        </h2>
        <p className="t-d-body m-0 text-[16px]/[24px] text-(--color-on-dark-muted)">
          {en.signIn.pitchBody}
        </p>
      </div>
      <div aria-hidden className="flex items-end gap-[10px]">
        {[16, 22, 30, 64].map((d) => (
          <span key={d} className="rounded-full bg-(--ochre-500)" style={{ width: d, height: d }} />
        ))}
      </div>
    </section>
  );
}

export function SignInForm({
  next,
  notice,
  invite,
}: {
  next?: string;
  notice?: 'ended';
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

  const expired = verify.error instanceof ApiError && verify.error.code === 'AUTH-003';
  const codeError = verify.error === null || expired ? undefined : describeError(verify.error).body;
  const title =
    challenge === null ? en.signIn.title : expired ? en.signIn.expiredTitle : en.signIn.codeTitle;
  const body =
    challenge === null
      ? en.signIn.body
      : expired
        ? en.signIn.expiredBody
        : en.signIn.codeBody(challenge.destinationMasked);

  return (
    <div className="flex min-h-dvh flex-1">
      <Pitch />
      <main className="flex flex-1 items-center justify-center p-6 lg:p-10">
        <div className="flex w-full max-w-[420px] flex-col gap-[18px]">
          <div className="lg:hidden">
            <Wordmark height={32} />
          </div>
          {notice === 'ended' && challenge === null && (
            <Feedback
              kind="alert"
              tone="info"
              title={en.signIn.ended.title}
              body={en.signIn.ended.body}
            />
          )}
          {invite !== undefined && challenge === null && (
            <Feedback kind="alert" tone="info" title={invite.welcome} />
          )}
          <h1 className="t-d-h1 m-0">{title}</h1>
          <p className="t-d-body m-0 text-secondary">{body}</p>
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
              className="flex flex-col gap-[18px]"
            >
              <TextField
                label={en.signIn.emailLabel}
                hint={en.signIn.emailHint}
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
          ) : expired ? (
            <Button
              size="lg"
              full
              label={en.signIn.sendNew}
              loading={request.isPending}
              onClick={() => {
                request.mutate();
              }}
            />
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 6) verify.mutate(code);
              }}
              className="flex flex-col gap-[18px]"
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
                // The code step opens with the cursor in the first box (canvas SD-Signin).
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
            </form>
          )}
          {challenge !== null && invite === undefined && (
            <Button
              variant="link"
              label={en.signIn.changeEmail}
              onClick={() => {
                setChallenge(null);
                verify.reset();
              }}
            />
          )}
          <span className="t-d-caption text-muted">{en.signIn.note}</span>
        </div>
      </main>
    </div>
  );
}
