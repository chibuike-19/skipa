// Builds the SMS and email providers from config (brief §15).
import type { Config } from '../platform/config.ts';
import { ConsoleOutbox } from './console-outbox.ts';
import { ConsoleEmail } from './email/console.ts';
import { ResendEmail } from './email/resend.ts';
import type { EmailProvider } from './email/types.ts';
import { AfricasTalkingSms } from './sms/africastalking.ts';
import { ConsoleSms } from './sms/console.ts';
import { TermiiSms } from './sms/termii.ts';
import type { SmsProvider } from './sms/types.ts';

export interface Messaging {
  sms: { primary: SmsProvider; failover?: SmsProvider | undefined };
  email: EmailProvider;
  /** Set when a console transport is in use (local and tests). */
  outbox?: ConsoleOutbox;
}

type MessagingConfig = Pick<
  Config,
  | 'APP_ENV'
  | 'SMS_TRANSPORT'
  | 'AT_USERNAME'
  | 'AT_API_KEY'
  | 'AT_SENDER_ID'
  | 'TERMII_API_KEY'
  | 'TERMII_SENDER_ID'
  | 'EMAIL_TRANSPORT'
  | 'RESEND_API_KEY'
  | 'EMAIL_FROM'
>;

function required(value: string | undefined, name: string): string {
  // config.ts already refuses to boot without these; this keeps the types honest.
  if (value === undefined) throw new Error(`${name} is required`);
  return value;
}

export function createMessaging(config: MessagingConfig): Messaging {
  const outbox =
    config.SMS_TRANSPORT === 'console' || config.EMAIL_TRANSPORT === 'console'
      ? new ConsoleOutbox(config.APP_ENV === 'local')
      : undefined;

  const sms =
    config.SMS_TRANSPORT === 'console'
      ? { primary: new ConsoleSms(outbox as ConsoleOutbox) }
      : {
          primary: new AfricasTalkingSms({
            username: required(config.AT_USERNAME, 'AT_USERNAME'),
            apiKey: required(config.AT_API_KEY, 'AT_API_KEY'),
            senderId: config.AT_SENDER_ID,
          }),
          failover: new TermiiSms({
            apiKey: required(config.TERMII_API_KEY, 'TERMII_API_KEY'),
            senderId: config.TERMII_SENDER_ID,
          }),
        };

  const email =
    config.EMAIL_TRANSPORT === 'console'
      ? new ConsoleEmail(outbox as ConsoleOutbox)
      : new ResendEmail({
          apiKey: required(config.RESEND_API_KEY, 'RESEND_API_KEY'),
          from: config.EMAIL_FROM,
        });

  return { sms, email, ...(outbox && { outbox }) };
}
