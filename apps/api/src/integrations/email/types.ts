export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Designed HTML part; `text` stays as the plain-text part for clients that block HTML. */
  html?: string | null;
  /** Display name and local part; the domain is always the configured sender's. */
  sender?: { name: string; local: string };
  headers?: Record<string, string>;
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
