// The tracking plan's names and properties (AD §9.1, brief §17): the allow-list shared by the apps
// (`@skipa/analytics` track()), the ingest endpoint (`POST /v1/events`) and the API's own server
// events. An event or property that is not listed here is dropped and logged, never stored.
//
// Owned by the backend agent; changes need the frontend agent's review (like the contract).
// Never list a property that carries names, phone numbers, emails, card data or locations
// (AN-06, NF-29): `events.test.ts` refuses such keys.
//
// Standard properties (AN-02: device, shopper, user, session, organisation, branch, app, version,
// platform, network type, screen, request ID) are added by the API and are not listed per event.

export type App = 'shopper' | 'exit' | 'store' | 'admin';

interface ClientEventSpec {
  /** Which apps may send it. The ingest endpoint refuses it from any other app. */
  readonly apps: readonly App[];
  /** Extra properties it may carry. */
  readonly properties: readonly string[];
}

const client = <const T extends Record<string, ClientEventSpec>>(plan: T) => plan;
const server = <const T extends Record<string, readonly string[]>>(plan: T) => plan;

const CART_CHANGE = ['product_id', 'price_kobo', 'quantity', 'cart_value_kobo'] as const;
const TOUR = ['tour', 'step_reached', 'replay'] as const;

/** Events the apps send through `POST /v1/events` (AD §9.1, "client" rows). */
export const CLIENT_EVENTS = client({
  qr_code_scanned: { apps: ['shopper'], properties: ['qr_location', 'entry_point'] },
  skipa_home_viewed: { apps: ['shopper'], properties: ['tab'] },
  /** query_type only: never the search text's location or the shopper's position. */
  store_search_performed: { apps: ['shopper'], properties: ['query_type', 'result_count'] },
  store_switched: { apps: ['shopper'], properties: ['from_org', 'to_org'] },
  web_app_loaded: { apps: ['shopper'], properties: ['load_ms', 'cached'] },
  registration_started: { apps: ['shopper'], properties: ['entry'] },
  continued_as_guest: { apps: ['shopper'], properties: [] },
  avatar_changed: { apps: ['shopper'], properties: ['avatar'] },
  product_scanned: {
    apps: ['shopper'],
    properties: ['barcode', 'product_id', 'category_id', 'found', 'scan_ms'],
  },
  product_not_included: { apps: ['shopper'], properties: ['barcode', 'reason'] },
  product_not_found: { apps: ['shopper'], properties: ['barcode', 'typed'] },
  cart_item_added: { apps: ['shopper'], properties: CART_CHANGE },
  cart_item_removed: { apps: ['shopper'], properties: CART_CHANGE },
  cart_quantity_changed: { apps: ['shopper'], properties: CART_CHANGE },
  checkout_started: { apps: ['shopper'], properties: ['cart_value_kobo', 'item_count'] },
  rating_submitted: { apps: ['shopper'], properties: ['score'] },
  help_opened: { apps: ['shopper'], properties: ['screen'] },
  help_chat_question_asked: { apps: ['shopper'], properties: ['screen'] },
  help_chat_resolved: { apps: ['shopper'], properties: ['matched_faq_id', 'confidence'] },
  dashboard_viewed: { apps: ['store', 'admin'], properties: ['screen', 'role'] },
  tour_started: { apps: ['shopper', 'exit', 'store'], properties: TOUR },
  tour_skipped: { apps: ['shopper', 'exit', 'store'], properties: TOUR },
  tour_completed: { apps: ['shopper', 'exit', 'store'], properties: TOUR },
});

/**
 * Events only the API records (AD §9.1 "server" rows; money and state events are never taken from
 * a phone, AN-01). Their names are refused by the ingest endpoint.
 */
export const SERVER_EVENTS = server({
  session_started: ['new_device'],
  registration_completed: ['marketing_consent', 'email_given', 'duration_ms'],
  returning_sign_in_completed: ['duration_ms'],
  price_changed_at_checkout: ['product_id', 'old_price_kobo', 'new_price_kobo'],
  payment_started: ['channel'],
  payment_succeeded: ['channel', 'amount_kobo', 'time_to_confirm_ms', 'verified_via'],
  payment_failed: ['channel', 'amount_kobo', 'reason'],
  receipt_issued: ['receipt_id', 'value_kobo', 'item_count', 'flagged'],
  exit_check_completed: ['result', 'flag_reasons', 'checker_id', 'time_from_payment_s', 'random'],
  exit_device_offline: ['device_id', 'seconds_offline'],
  exit_device_online: ['device_id', 'seconds_offline'],
  refund_requested: ['reason', 'amount_kobo', 'needed_head_office'],
  refund_resolved: ['outcome', 'amount_kobo', 'needed_head_office', 'method', 'hours_to_record'],
  session_abandoned: ['cart_value_kobo', 'last_screen'],
  support_ticket_created: ['category', 'order_state'],
  support_ticket_resolved: ['first_reply_s', 'resolve_s'],
  stars_awarded: ['stars', 'reason', 'rule_version'],
  stars_removed: ['stars', 'reason', 'rule_version'],
  /** by_role only: the reason typed by the store stays out of analytics. */
  branch_switched_off: ['by_role'],
  branch_switched_on: ['by_role'],
  branding_published: ['fields_changed'],
  random_check_rate_changed: ['old_rate', 'new_rate'],
  staff_invited: ['role', 'channel'],
  staff_invite_accepted: ['role', 'channel'],
});

/** Reserved for Phase 2/3 (AD §9.1); refused until they are built. */
export const RESERVED_EVENTS = [
  'referral_link_shared',
  'referral_confirmed',
  'wallet_topped_up',
  'wallet_payment_made',
] as const;

export type ClientEventName = keyof typeof CLIENT_EVENTS;
export type ServerEventName = keyof typeof SERVER_EVENTS;
export type EventName = ClientEventName | ServerEventName;

/** The extra properties a server event may carry. */
export type ServerEventProperty<N extends ServerEventName> = (typeof SERVER_EVENTS)[N][number];
/** The extra properties a client event may carry. */
export type ClientEventProperty<N extends ClientEventName> =
  (typeof CLIENT_EVENTS)[N]['properties'][number];

export const CLIENT_EVENT_NAMES = Object.keys(CLIENT_EVENTS) as ClientEventName[];
export const SERVER_EVENT_NAMES = Object.keys(SERVER_EVENTS) as ServerEventName[];

export function isClientEvent(name: string): name is ClientEventName {
  return Object.hasOwn(CLIENT_EVENTS, name);
}

export function isServerEvent(name: string): name is ServerEventName {
  return Object.hasOwn(SERVER_EVENTS, name);
}
