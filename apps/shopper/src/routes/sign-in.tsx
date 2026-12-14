// "I've used Skipa before" (SH-F02 02.6; SH-08, Q06): a registered shopper on a new phone signs in
// with their phone number and an SMS code; receipts and stars come with them. A number with no
// account is only told so after its code checks out (the person has proved it is theirs).
import { Button, Feedback, TextField } from '@skipa/ui';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { describeError } from '../errors.tsx';
import { CodeStep } from '../features/entry/CodeStep.tsx';
import { EntryFrame } from '../features/entry/EntryFrame.tsx';
import { en } from '../i18n/en.ts';
import { displayPhone, toE164 } from '../lib/phone.ts';
import { refreshShopper } from '../session.tsx';
import { useRequestCode } from './register.tsx';

/** The code was right, but the number has no account (the API's SYS-404). */
function NoAccount({
  phone,
  onChangeNumber,
  onRegister,
  onGuest,
}: {
  phone: string;
  onChangeNumber: () => void;
  onRegister: () => void;
  onGuest: () => void;
}) {
  // The code field that had focus is gone: move to the message, so it is read out.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <>
      <h1 ref={title} tabIndex={-1} className="t-h1 m-0 outline-none">
        {en.register.noAccountTitle}
      </h1>
      <p className="t-body m-0 text-secondary">{en.register.noAccountBody(displayPhone(phone))}</p>
      <div className="mt-auto flex flex-col gap-2">
        <Button size="lg" full label={en.register.differentNumber} onClick={onChangeNumber} />
        <Button
          variant="secondary"
          size="lg"
          full
          label={en.register.createAccount}
          onClick={onRegister}
        />
        <Button
          variant="tertiary"
          size="lg"
          full
          label={en.register.continueGuest}
          onClick={onGuest}
        />
      </div>
    </>
  );
}

function SignIn() {
  const { session: sessionId } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<'phone' | 'code' | 'no-account'>('phone');
  const [phoneText, setPhoneText] = useState('');
  const [touched, setTouched] = useState(false);
  const requestCode = useRequestCode('shopper_sign_in');
  const phone = toE164(phoneText);

  const done = (): void => {
    if (sessionId === undefined) void navigate({ to: '/' });
    else void navigate({ to: '/s/$sessionId/scan', params: { sessionId } });
  };

  return (
    <EntryFrame
      sessionId={sessionId}
      onBack={() => {
        if (step === 'phone') router.history.back();
        else setStep('phone');
      }}
    >
      <main className="flex flex-1 flex-col gap-4 px-4 pt-6 pb-4">
        {step === 'phone' ? (
          <form
            noValidate
            className="flex flex-1 flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (phone !== null)
                requestCode.mutate(phone, {
                  onSuccess: () => {
                    setStep('code');
                  },
                });
            }}
          >
            <h1 className="t-h1 m-0">{en.register.signInTitle}</h1>
            <p className="t-body m-0 text-secondary">{en.register.signInBody}</p>
            <TextField
              kind="phone"
              label={en.register.phone}
              autoComplete="tel-national"
              value={phoneText}
              onChange={(e) => {
                setPhoneText(e.target.value);
              }}
              {...(touched && phone === null ? { error: en.register.phoneError } : {})}
            />
            {requestCode.isError && (
              <Feedback kind="alert" tone="error" title={describeError(requestCode.error).body} />
            )}
            <div className="mt-auto flex flex-col gap-2">
              <Button
                type="submit"
                size="lg"
                full
                label={en.register.sendCode}
                loading={requestCode.isPending}
                loadingLabel={en.register.sending}
              />
              <Button
                variant="tertiary"
                size="lg"
                full
                label={en.register.continueGuest}
                onClick={done}
              />
            </div>
          </form>
        ) : step === 'no-account' && phone !== null ? (
          <NoAccount
            phone={phone}
            onChangeNumber={() => {
              setStep('phone');
            }}
            onRegister={() =>
              void navigate({
                to: '/register',
                search: sessionId === undefined ? {} : { session: sessionId },
                // Carried on the phone, never in the URL.
                state: { registerPhone: phoneText },
              })
            }
            onGuest={done}
          />
        ) : (
          phone !== null &&
          requestCode.data !== undefined && (
            <CodeStep
              key={requestCode.data.challengeId}
              phone={phone}
              challenge={requestCode.data}
              resending={requestCode.isPending}
              onResend={() => {
                requestCode.mutate(phone);
              }}
              onChangeNumber={() => {
                setStep('phone');
              }}
              onGuest={done}
              onNoAccount={() => {
                setStep('no-account');
              }}
              onVerified={() => {
                void refreshShopper(queryClient).then(done);
              }}
            />
          )
        )}
      </main>
    </EntryFrame>
  );
}

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { session?: string } =>
    typeof search.session === 'string' ? { session: search.session } : {},
  component: SignIn,
});
