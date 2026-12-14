// Registration (SH-F02 02.2–02.5; SH-06, SH-07, NF-15, ST-07): name and +234 phone (email
// optional) → SMS code → privacy notice (required) with "Email my receipts" (AD-02) and marketing
// (separate, unticked) → registered. From a store it wears the store's brand.
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import { Button, Checkbox, Feedback, Icon, StepBar, TextField, Toggle } from '@skipa/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { track } from '../analytics.ts';
import { api } from '../api.ts';
import { describeError } from '../errors.tsx';
import { CodeStep } from '../features/entry/CodeStep.tsx';
import { EntryFrame } from '../features/entry/EntryFrame.tsx';
import { StarsBadge } from '../features/home/bits.tsx';
import { en } from '../i18n/en.ts';
import { firstName } from '../lib/format.ts';
import { toE164 } from '../lib/phone.ts';
import { PRIVACY_NOTICE_URL, PRIVACY_NOTICE_VERSION } from '../lib/privacy.ts';
import { shoppingSession } from '../lib/visits.ts';
import { refreshShopper, type Shopper } from '../session.tsx';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The number typed at sign-in, when it had no account: kept out of the URL. */
    registerPhone?: string;
  }
}

type Step = 'details' | 'code' | 'consent' | 'done';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function useRequestCode(purpose: 'shopper_register' | 'shopper_sign_in') {
  return useMutation({
    mutationFn: (destination: string) =>
      unwrap(api.POST('/v1/auth/otp', { body: { destination, purpose } })),
  });
}

function Register() {
  const { session: sessionId } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const store = sessionId === undefined ? null : shoppingSession(sessionId);
  const storeName = store === null ? null : store.branch.storeName;

  const [step, setStep] = useState<Step>('details');
  const [name, setName] = useState('');
  const carriedPhone = useLocation({ select: (l) => l.state.registerPhone });
  const [phoneText, setPhoneText] = useState(carriedPhone ?? '');
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [registrationToken, setRegistrationToken] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const [privacyMissing, setPrivacyMissing] = useState(false);
  const [emailReceipts, setEmailReceipts] = useState(true);
  const [marketing, setMarketing] = useState(false);
  const [shopper, setShopper] = useState<Shopper | null>(null);

  useEffect(() => {
    track(
      'registration_started',
      { entry: store === null ? 'home' : 'store' },
      { screen: 'register' },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per registration
  }, []);

  const phone = toE164(phoneText);
  const nameError = touched && name.trim().length < 2 ? en.register.nameError : undefined;
  const phoneError = touched && phone === null ? en.register.phoneError : undefined;
  const emailError =
    touched && email.trim() !== '' && !EMAIL.test(email.trim())
      ? en.register.emailError
      : undefined;

  const requestCode = useRequestCode('shopper_register');
  const create = useMutation({
    mutationFn: (token: string) =>
      unwrap(
        api.POST('/v1/auth/register', {
          body: {
            registrationToken: token,
            name: name.trim(),
            ...(email.trim() === '' ? {} : { email: email.trim(), emailReceipts }),
            privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
            marketingConsent: marketing,
            // Stars for this phone's guest visits in the last 30 days (ST-07, 02.5).
            claimGuestStars: true,
          },
        }),
      ),
    onSuccess: async () => {
      setShopper(await refreshShopper(queryClient));
      setStep('done');
    },
  });

  const back = (): void => {
    if (step === 'code' || step === 'consent') setStep('details');
    else router.history.back();
  };
  const toShop = (): void => {
    if (sessionId === undefined) void navigate({ to: '/' });
    else void navigate({ to: '/s/$sessionId/scan', params: { sessionId } });
  };

  const stepNo = step === 'details' ? 1 : step === 'code' ? 2 : 3;
  return (
    <EntryFrame sessionId={sessionId} {...(step === 'done' ? {} : { onBack: back })}>
      <main className="flex flex-1 flex-col gap-4 p-4">
        {step !== 'done' && (
          <StepBar
            label={en.register.steps}
            step={stepNo}
            caption={en.register.stepCaption(stepNo)}
          />
        )}

        {step === 'details' && (
          <form
            noValidate
            className="flex flex-1 flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (name.trim().length < 2 || phone === null) return;
              if (email.trim() !== '' && !EMAIL.test(email.trim())) return;
              requestCode.mutate(phone, {
                onSuccess: () => {
                  setStep('code');
                },
              });
            }}
          >
            <h1 className="t-h1 m-0">{en.register.detailsTitle}</h1>
            <TextField
              label={en.register.name}
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              {...(nameError === undefined ? {} : { error: nameError })}
            />
            <TextField
              kind="phone"
              label={en.register.phone}
              autoComplete="tel-national"
              value={phoneText}
              onChange={(e) => {
                setPhoneText(e.target.value);
              }}
              {...(phoneError === undefined ? {} : { error: phoneError })}
            />
            <TextField
              kind="email"
              label={en.register.email}
              optional
              optionalLabel={en.register.optional}
              hint={en.register.emailHint}
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
              {...(emailError === undefined ? {} : { error: emailError })}
            />
            {requestCode.isError && (
              <Feedback kind="alert" tone="error" title={describeError(requestCode.error).body} />
            )}
            <div className="mt-auto">
              <Button
                type="submit"
                size="lg"
                full
                label={en.register.sendCode}
                loading={requestCode.isPending}
                loadingLabel={en.register.sending}
              />
            </div>
          </form>
        )}

        {step === 'code' && phone !== null && requestCode.data !== undefined && (
          <CodeStep
            key={requestCode.data.challengeId}
            phone={phone}
            challenge={requestCode.data}
            resending={requestCode.isPending}
            onResend={() => {
              requestCode.mutate(phone);
            }}
            onChangeNumber={() => {
              setStep('details');
            }}
            onGuest={toShop}
            onVerified={(s: Schema<'Session'>) => {
              setRegistrationToken(s.token);
              setStep('consent');
            }}
          />
        )}

        {step === 'consent' && registrationToken !== null && (
          <>
            <h1 className="t-h1 m-0">{en.register.consentTitle}</h1>
            <p className="t-body m-0 rounded-md border border-subtle bg-surface px-4 py-[14px]">
              {storeName === null
                ? en.register.consentBodySkipa
                : en.register.consentBody(storeName)}{' '}
              <a href={PRIVACY_NOTICE_URL} target="_blank" rel="noreferrer">
                {en.register.readNotice}
              </a>
            </p>
            <Checkbox
              label={en.register.agree}
              description={privacyMissing ? en.register.agreeError : en.register.agreeDesc}
              checked={privacy}
              invalid={privacyMissing}
              onCheckedChange={(v) => {
                setPrivacy(v);
                if (v) setPrivacyMissing(false);
              }}
            />
            {email.trim() !== '' && (
              <Toggle
                label={en.register.emailReceipts}
                description={en.register.emailReceiptsDesc}
                checked={emailReceipts}
                onCheckedChange={setEmailReceipts}
              />
            )}
            <Checkbox
              label={storeName === null ? en.register.offersSkipa : en.register.offers(storeName)}
              description={en.register.offersDesc}
              checked={marketing}
              onCheckedChange={setMarketing}
            />
            {create.isError && (
              <Feedback
                kind="alert"
                tone="error"
                title={describeError(create.error).body}
                {...(create.error instanceof ApiError && create.error.code === 'AUTH-003'
                  ? {
                      action: {
                        label: en.register.resend,
                        onClick: () => {
                          setStep('details');
                        },
                      },
                    }
                  : {})}
              />
            )}
            <div className="mt-auto">
              <Button
                size="lg"
                full
                label={en.register.create}
                loading={create.isPending}
                loadingLabel={en.register.creating}
                onClick={() => {
                  if (!privacy) {
                    setPrivacyMissing(true);
                    return;
                  }
                  create.mutate(registrationToken);
                }}
              />
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div
              role="status"
              className="flex flex-1 flex-col items-center justify-center gap-4 text-center"
            >
              <span className="flex size-[96px] items-center justify-center rounded-full bg-status-success text-status-on-success">
                <Icon glyph="check" size={56} />
              </span>
              <h1 className="t-h1 m-0">
                {en.register.doneTitle(firstName(shopper?.name ?? name))}
              </h1>
              <p className="t-body-lg m-0 text-secondary">{en.register.doneBody}</p>
              {(shopper?.starsTotal ?? 0) > 0 && <StarsBadge count={shopper?.starsTotal ?? 0} />}
            </div>
            <Button
              size="lg"
              full
              {...(sessionId === undefined
                ? { label: en.register.continueHome }
                : { label: en.checkIn.startScanning, icon: 'scan' as const })}
              onClick={toShop}
            />
          </>
        )}
      </main>
    </EntryFrame>
  );
}

export const Route = createFileRoute('/register')({
  validateSearch: (search: Record<string, unknown>): { session?: string } =>
    typeof search.session === 'string' ? { session: search.session } : {},
  component: Register,
});
