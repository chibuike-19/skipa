// The 6-digit code step (SH-F02 02.3): wrong code with tries left (AUTH-002), expired (AUTH-003),
// too many tries (AUTH-004, 15-minute lock), and resend after the server's resendAfter. The parent
// keys it by challenge, so a new code starts it afresh. Signing in with a number that has no account
// answers SYS-404 to a correct code, which is then used up: the parent takes over (onNoAccount).
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { Button, Feedback, OtpField } from '@skipa/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { api } from '../../api.ts';
import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { displayPhone } from '../../lib/phone.ts';

type Challenge = Schema<'OtpChallenge'>;
type Session = Schema<'Session'>;

/** Contract: 5 attempts per challenge. */
const ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
};

export function CodeStep({
  phone,
  challenge,
  onVerified,
  onResend,
  resending,
  onChangeNumber,
  onGuest,
  onNoAccount,
}: {
  phone: string;
  challenge: Challenge;
  onVerified: (session: Session) => void;
  onResend: () => void;
  resending: boolean;
  onChangeNumber: () => void;
  onGuest: () => void;
  /** Sign-in only: registration never gets this answer. */
  onNoAccount?: () => void;
}) {
  const now = useNow();
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(0);
  const [lockedAt, setLockedAt] = useState<number | null>(null);
  const verify = useMutation({
    mutationFn: (value: string) =>
      unwrap(
        api.POST('/v1/auth/otp/verify', {
          body: { challengeId: challenge.challengeId, code: value },
        }),
      ),
    onSuccess: onVerified,
    onError: (error) => {
      if (!(error instanceof ApiError)) return;
      if (error.code === 'AUTH-002') setWrong((n) => n + 1);
      if (error.code === 'AUTH-004') setLockedAt(Date.now());
      if (error.code === 'SYS-404') onNoAccount?.();
    },
  });

  const errorCode = verify.error instanceof ApiError ? verify.error.code : null;
  const locked = lockedAt !== null && now - lockedAt < LOCK_MS;
  const expired = errorCode === 'AUTH-003' || Date.parse(challenge.expiresAt) <= now;
  const resendIn = Date.parse(challenge.resendAfter) - now;
  const fieldError =
    errorCode === 'AUTH-002'
      ? en.register.codeWrong(Math.max(ATTEMPTS - wrong, 0))
      : verify.isError && errorCode !== 'AUTH-003' && errorCode !== 'AUTH-004'
        ? describeError(verify.error).body
        : undefined;

  return (
    <>
      <h1 className="t-h1 m-0">{en.register.codeTitle}</h1>
      <p className="t-body m-0 text-secondary">
        {en.register.codeSent} <b>{displayPhone(phone)}</b>.{' '}
        <button
          type="button"
          onClick={onChangeNumber}
          className="cursor-pointer border-0 bg-transparent p-0 text-link underline"
        >
          {en.register.changeNumber}
        </button>
      </p>
      <OtpField
        label={en.register.codeLabel}
        value={code}
        onChange={(v) => {
          setCode(v);
          if (verify.isError) verify.reset();
        }}
        onComplete={(v) => {
          if (!locked && !expired) verify.mutate(v);
        }}
        disabled={locked || expired || verify.isPending}
        {...(fieldError === undefined ? {} : { error: fieldError })}
        // The code arrives by SMS seconds after this screen opens; focus saves a tap (02.3).
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the only input on the step
        autoFocus
      />
      {expired && !locked && <Feedback kind="alert" tone="error" title={en.register.codeExpired} />}
      {locked && (
        <Feedback
          kind="alert"
          tone="warning"
          title={en.register.lockedTitle}
          body={en.register.lockedBody}
          action={{ label: en.register.shopAsGuest, onClick: onGuest }}
        />
      )}
      <div className="mt-auto flex flex-col gap-2">
        <Button
          size="lg"
          full
          label={en.register.verify}
          loading={verify.isPending}
          loadingLabel={en.register.checking}
          disabled={code.length !== 6 || locked || expired}
          onClick={() => {
            verify.mutate(code);
          }}
        />
        <Button
          variant="tertiary"
          size="lg"
          full
          loading={resending}
          disabled={locked || (resendIn > 0 && !expired)}
          label={
            locked
              ? en.register.newCodeIn(clock(LOCK_MS - (now - lockedAt)))
              : resendIn > 0 && !expired
                ? en.register.resendIn(clock(resendIn))
                : en.register.resend
          }
          onClick={onResend}
        />
      </div>
    </>
  );
}
