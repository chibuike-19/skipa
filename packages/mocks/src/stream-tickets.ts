// One-minute tickets for GET /v1/stream (POST /v1/stream/tickets), as the API signs them: the
// expiry travels in the ticket, so nothing is kept.
const TTL_MS = 60_000;

export const streamTickets = {
  issue(): { ticket: string; expiresAt: string } {
    const expires = Date.now() + TTL_MS;
    return {
      ticket: `mock-ticket.${String(expires)}.${crypto.randomUUID()}`,
      expiresAt: new Date(expires).toISOString(),
    };
  },
  isValid(ticket: string): boolean {
    const expires = /^mock-ticket\.(\d+)\./.exec(ticket)?.[1];
    return expires !== undefined && Number(expires) > Date.now();
  },
};
