// Sign in (SA-Signin: SA-01, D-23). Work email, then a 6-digit emailed code; no passwords. The
// canvas states: email, code, wrong code (said under the code), signed out after 30 minutes
// without activity. An expired code says so and sends a new one; "Resend" appears after the time
// the API gives.
//
// The second step (D-23) shows only when the API answers `secondStepRequired` (or AUTH-009 later,
// e.g. after a reload part-way). The canvas has no board for it; it keeps SA-Signin's layout. The
// page first asks to enrol: the API answers AUTH-009 for someone already set up, who then just
// types the authenticator code; anyone else gets the QR code and key to set it up first.
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { Button, ExitQr, Feedback, OtpField, Spinner, TextField, Wordmark } from '@skipa/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';

import { api, APP } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { clearSignInState, sessionQuery, useSignOut } from '../../session.ts';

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

/** "JBSW Y3DP …": the key in groups of four, easier to type into an app. */
const groups = (key: string) => key.replace(/(.{4})(?=.)/g, '$1 ');

/** The ink panel on the left (hidden on narrow screens). */
function Pitch() {
  return (
    <section className="hidden w-[440px] flex-none flex-col justify-between bg-(--ink) p-10 text-(--white) lg:flex xl:w-[560px] xl:p-16">
      <div className="flex items-center gap-[10px]">
        <Wordmark height={36} fg="var(--paper)" />
        <span className="t-d-label pt-2 text-(--sand-300)">{en.signIn.product}</span>
      </div>
      <div className="flex flex-col gap-[14px]">
        <h2 className="m-0 font-display text-[40px]/[46px] font-extrabold tracking-[-0.02em]">
          {en.signIn.pitch}
        </h2>
        <p className="t-d-body m-0 text-[16px]/[24px] text-(--sand-300)">{en.signIn.pitchBody}</p>
      </div>
      <span className="t-d-caption text-(--clay-400)">{en.signIn.storeStaff}</span>
    </section>
  );
}

function Frame({
  step,
  title,
  body,
  children,
}: {
  step: string;
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-1">
      <Pitch />
      <main className="flex flex-1 items-center justify-center p-6 lg:p-10">
        <div className="flex w-full max-w-[420px] flex-col gap-[18px]">
          <div className="lg:hidden">
            <Wordmark height={32} />
          </div>
          <span className="t-d-caption font-semibold text-muted">{step}</span>
          <h1 className="t-d-h1 m-0">{title}</h1>
          <p className="t-d-body m-0 text-secondary">{body}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

/** Step 2 (D-23): set up the authenticator if needed, then its code. */
function SecondStep({ onDone, onLeave }: { onDone: () => Promise<void>; onLeave: () => void }) {
  const [code, setCode] = useState('');
  // Ask to enrol once: AUTH-009 means already set up (identity/service.ts enrolSecondStep).
  const enrolment = useQuery({
    queryKey: ['second-step', 'enrolment'],
    queryFn: async (): Promise<Schema<'TotpEnrollment'> | null> => {
      try {
        return await unwrap(api.POST('/v1/auth/second-step/enrol'));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'AUTH-009') return null;
        throw error;
      }
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const verify = useMutation({
    mutationFn: (value: string) =>
      unwrap(api.POST('/v1/auth/second-step', { body: { code: value } })),
    onSuccess: onDone,
    onError: () => {
      setCode('');
    },
  });

  const leave = <Button variant="link" label={en.signIn.second.signOut} onClick={onLeave} />;

  if (enrolment.isPending)
    return (
      <Frame step={en.signIn.second.step} title={en.signIn.second.title} body="">
        <Spinner label={en.signIn.second.checking} />
      </Frame>
    );
  if (enrolment.isError)
    return (
      <Frame step={en.signIn.second.step} title={en.signIn.second.title} body="">
        <Feedback kind="alert" tone="error" title={describeError(enrolment.error).body} />
        <Button
          size="lg"
          full
          label={en.common.tryAgain}
          onClick={() => {
            void enrolment.refetch();
          }}
        />
        {leave}
      </Frame>
    );

  const setup = enrolment.data;
  const codeError =
    verify.error === null
      ? undefined
      : verify.error instanceof ApiError && verify.error.code === 'AUTH-009'
        ? en.signIn.second.wrong
        : describeError(verify.error).body;

  return (
    <Frame
      step={en.signIn.second.step}
      title={setup === null ? en.signIn.second.title : en.signIn.setup.title}
      body={setup === null ? en.signIn.second.body : en.signIn.setup.body}
    >
      {setup !== null && (
        <div className="flex items-center gap-4">
          <ExitQr value={setup.otpauthUrl} label={en.signIn.setup.qr} size={160} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="t-d-caption text-secondary">{en.signIn.setup.keyLabel}</span>
            <code className="t-d-label break-all font-mono">{groups(setup.secretBase32)}</code>
          </div>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === 6) verify.mutate(code);
        }}
        className="flex flex-col gap-[18px]"
      >
        <OtpField
          label={en.signIn.second.label}
          digitLabel={en.signIn.digit}
          value={code}
          onChange={setCode}
          onComplete={(value) => {
            verify.mutate(value);
          }}
          {...(codeError === undefined ? {} : { error: codeError })}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the only field on this step
          autoFocus
        />
        <Button
          type="submit"
          size="lg"
          full
          label={setup === null ? en.signIn.verify : en.signIn.setup.verify}
          loading={verify.isPending}
        />
      </form>
      {leave}
    </Frame>
  );
}

export function SignInForm({
  next,
  ended = false,
  secondStep = false,
}: {
  next?: string;
  ended?: boolean;
  /** Signed in with the emailed code already; only the second step is left. */
  secondStep?: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Schema<'OtpChallenge'> | null>(null);
  const [second, setSecond] = useState(secondStep);
  const signOut = useSignOut();
  const resendIn = useCountdown(challenge?.resendAfter ?? null);

  const finish = async () => {
    clearSignInState(queryClient);
    // Fetch now: the guard reads the cache, and nothing observes the session to refetch it.
    await queryClient.query({ ...sessionQuery, staleTime: 0 });
    await navigate({ to: safeNext(next) });
  };

  const request = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/auth/otp', {
          body: { destination: email.trim(), purpose: 'admin_sign_in', surface: APP },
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
        setSecond(true);
        return;
      }
      await finish();
    },
  });

  if (second)
    return (
      <SecondStep
        onDone={finish}
        onLeave={() => {
          // Signed out from step 2 ("use a different email"): start again from the email.
          void signOut().then(() => {
            setSecond(false);
            setEmail('');
            setChallenge(null);
            verify.reset();
          });
        }}
      />
    );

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
    <Frame step={en.signIn.step} title={title} body={body}>
      {ended && challenge === null && (
        <Feedback
          kind="alert"
          tone="info"
          title={en.signIn.ended.title}
          body={en.signIn.ended.body}
        />
      )}
      {request.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(request.error).body} />
      )}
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
            kind="email"
            autoComplete="email"
            required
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
            // The code step opens with the cursor in the first box (canvas SA-Signin).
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
      {challenge !== null && (
        <Button
          variant="link"
          label={en.signIn.changeEmail}
          onClick={() => {
            setChallenge(null);
            verify.reset();
          }}
        />
      )}
    </Frame>
  );
}
