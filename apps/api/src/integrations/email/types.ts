export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Provider idempotency key: the notification id, so a retried job never sends twice. */
  idempotencyKey: string;
}

export interface EmailResult {
  provider: string;
  providerMessageId: string | null;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailResult>;
}
