// SMS is used only for shopper sign-in and registration codes (brief §2, AD §6.9).
export interface SmsMessage {
  /** E.164, +234 only (brief §12). */
  to: string;
  text: string;
}

export interface SmsResult {
  provider: string;
  providerMessageId: string | null;
}

export interface SmsProvider {
  readonly name: string;
  send(message: SmsMessage): Promise<SmsResult>;
}
