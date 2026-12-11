// GET /v1/stream through MSW's sse(): intercepts the app's real EventSource. Same wire format as
// the API (apps/api/src/platform/realtime.ts): `retry: 3000`, then `id`, `event: <type>`,
// `data: {"id","type","at","data"}`. Event data carries IDs only; the apps refetch on each event
// (AD §8.2), so they never depend on payload details the API has not fixed yet.
import { sse } from 'msw';

import { OPERATIONS } from '../generated/operations.ts';
import { mswPath } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { auth, OWN_CHANNEL, subscribe } from '../state.ts';
import { streamTickets } from '../stream-tickets.ts';

// RealtimeEvent.type in the contract.
type EventMap = {
  [
    K in
      | 'order.updated'
      | 'receipt.issued'
      | 'exit.check_recorded'
      | 'exit.device_status'
      | 'refund.updated'
      | 'ticket.message'
      | 'ticket.updated'
      | 'alert.raised'
      | 'live.counters'
      | 'branch.status'
      | 'catalogue.updated'
  ]: string;
};

/** The channels the API knows (modules/realtime/routes.ts); any other refuses the stream. */
const CHANNEL = /^(?:(order|device|shopper|session|branch|org):[0-9a-f-]{36}|platform)$/i;
const SHOPPERS = /^(order|device|shopper|session):/i;

export const LIVE_COUNTERS_MS = 5_000;

/** MSW needs a global EventSource to build this handler (browsers; Node with --experimental-eventsource). */
export const createStreamHandler = () =>
  sse<EventMap>(mswPath(OPERATIONS.stream.path), ({ client, request }) => {
    if (getScenario() === 'offline' || getScenario() === 'server-error') {
      client.error();
      return;
    }
    const channels = new Set(
      (new URL(request.url).searchParams.get('channels') ?? '')
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c !== ''),
    );
    // As the API checks them: a ticket must be fresh, and a shopper's channels need a ticket or a
    // signed-in shopper, since EventSource cannot send the device token.
    const ticket = new URL(request.url).searchParams.get('ticket');
    const known = ticket !== null || auth.isSignedIn('shopper');
    const own = channels.size === 0;
    if (
      (ticket !== null && !streamTickets.isValid(ticket)) ||
      [...channels].some((c) => !CHANNEL.test(c)) ||
      (!known && (own || [...channels].some((c) => SHOPPERS.test(c))))
    ) {
      client.error();
      return;
    }
    client.send({ retry: 3000 });
    const unsubscribe = subscribe((event) => {
      if (!channels.has(event.channel) && !(own && event.channel === OWN_CHANNEL)) return;
      client.send({
        id: event.id,
        event: event.type as keyof EventMap,
        data: JSON.stringify({ id: event.id, type: event.type, at: event.at, data: event.data }),
      });
    });
    // Dashboards (branch:<id>, org:<id>) get live.counters every 5 s (brief §5).
    const dashboard = [...channels].filter((c) => c.startsWith('branch:') || c.startsWith('org:'));
    const ticker =
      dashboard.length === 0
        ? undefined
        : setInterval(() => {
            // One tick per stream: the page refetches whatever it shows.
            const id = crypto.randomUUID();
            const at = new Date().toISOString();
            client.send({
              id,
              event: 'live.counters',
              data: JSON.stringify({ id, type: 'live.counters', at, data: {} }),
            });
          }, LIVE_COUNTERS_MS);
    request.signal.addEventListener(
      'abort',
      () => {
        unsubscribe();
        if (ticker !== undefined) clearInterval(ticker);
      },
      { once: true },
    );
  });
