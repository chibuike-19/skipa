// Delivery reports from the SMS providers, reduced to what Skipa records (AD §6.9).
//   Africa's Talking: form-encoded {id, status, phoneNumber, failureReason, …}; status Success
//   means delivered; Rejected, Failed, AbsentSubscriber and Expired are failures; Sent,
//   Submitted and Buffered are interim.
//   Termii: JSON {message_id, status, …}; status text such as "DELIVERED", "Message Failed",
//   "Rejected", "Expired", "DND Active on Phone Number".
export type SmsProviderName = 'africastalking' | 'termii';
export type DeliveryOutcome = 'delivered' | 'failed' | 'pending';

export interface DeliveryReport {
  providerMessageId: string;
  outcome: DeliveryOutcome;
  /** Provider status text, for logs (never the phone number). */
  status: string;
}

const AT_FAILED = new Set(['rejected', 'failed', 'absentsubscriber', 'expired']);

function text(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

export function parseDeliveryReport(
  provider: SmsProviderName,
  contentType: string | undefined,
  body: Buffer,
): DeliveryReport | undefined {
  let fields: Record<string, unknown>;
  try {
    if (contentType?.includes('application/json')) {
      const parsed: unknown = JSON.parse(body.toString('utf8'));
      if (typeof parsed !== 'object' || parsed === null) return undefined;
      fields = parsed as Record<string, unknown>;
    } else {
      fields = Object.fromEntries(new URLSearchParams(body.toString('utf8')));
    }
  } catch {
    return undefined;
  }

  if (provider === 'africastalking') {
    const id = text(fields.id);
    const status = text(fields.status);
    if (id === undefined || status === undefined) return undefined;
    const s = status.toLowerCase();
    const outcome = s === 'success' ? 'delivered' : AT_FAILED.has(s) ? 'failed' : 'pending';
    return { providerMessageId: id, outcome, status };
  }

  const id = text(fields.message_id);
  const status = text(fields.status);
  if (id === undefined || status === undefined) return undefined;
  const s = status.toLowerCase();
  // Failures first: "Undelivered" contains "deliver".
  const outcome = /fail|reject|expire|dnd|undeliver/.test(s)
    ? 'failed'
    : s.includes('deliver')
      ? 'delivered'
      : 'pending';
  return { providerMessageId: id, outcome, status };
}
