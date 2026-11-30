// The client side of the tracking plan (AD §9.1, brief §14): every event the apps may send, with
// the extra properties each one carries. track() accepts only these names and these properties,
// so nothing else can leave the phone. Standard properties (device, app, version, network…) are
// added by the API (AN-02); server events (payments, receipts, refunds…) are never sent from here.
//
// Never in any property: names, phone numbers, emails, card data or locations (AN-06, NF-29).
// `assertSafeProperties` enforces that at runtime as a second line of defence.

type Value = string | number | boolean | null;

/** Event name → its extra properties (AD §9.1 table, client rows). */
export interface ClientEventPlan {
  qr_code_scanned: { qr_location: string; entry_point: 'store_qr' | 'skipa_home_scan' | 'resume' };
  skipa_home_viewed: { tab: 'home' | 'stores' | 'support' | 'profile' };
  /** query_type: what the shopper searched by; never the location itself. */
  store_search_performed: { query_type: 'name_or_area' | 'near_me'; result_count: number };
  store_switched: { from_org: string | null; to_org: string };
  web_app_loaded: { load_ms: number; cached: boolean };
  registration_started: { entry: 'store' | 'home' };
  continued_as_guest: Record<string, never>;
  avatar_changed: { avatar: 'tomi' | 'mimi' | 'ata' | 'lubo' | 'sardi' };
  product_scanned: {
    barcode: string;
    product_id: string | null;
    category_id: string | null;
    found: boolean;
    scan_ms: number;
  };
  product_not_included: { barcode: string; reason: 'till_only' | 'category_off' };
  product_not_found: { barcode: string; typed: boolean };
  cart_item_added: CartChange;
  cart_item_removed: CartChange;
  cart_quantity_changed: CartChange;
  checkout_started: { cart_value_kobo: number; item_count: number };
  rating_submitted: { score: number };
  help_opened: { screen: string };
  help_chat_question_asked: { screen: string };
  help_chat_resolved: { matched_faq_id: string | null; confidence: number };
  dashboard_viewed: { screen: string; role: string };
  tour_started: TourProps;
  tour_skipped: TourProps;
  tour_completed: TourProps;
}

interface CartChange {
  product_id: string;
  price_kobo: number;
  quantity: number;
  cart_value_kobo: number;
}

interface TourProps {
  tour: 'skipa_home' | 'store_first_visit' | 'exit_first_shift' | 'dashboard';
  step_reached: number;
  replay: boolean;
}

export type ClientEventName = keyof ClientEventPlan;
export type EventProperties<N extends ClientEventName> = ClientEventPlan[N];

/** Property keys per event, for the runtime allow-list (kept in step with the interface by tests). */
export const PLAN: { readonly [N in ClientEventName]: readonly (keyof ClientEventPlan[N])[] } = {
  qr_code_scanned: ['qr_location', 'entry_point'],
  skipa_home_viewed: ['tab'],
  store_search_performed: ['query_type', 'result_count'],
  store_switched: ['from_org', 'to_org'],
  web_app_loaded: ['load_ms', 'cached'],
  registration_started: ['entry'],
  continued_as_guest: [],
  avatar_changed: ['avatar'],
  product_scanned: ['barcode', 'product_id', 'category_id', 'found', 'scan_ms'],
  product_not_included: ['barcode', 'reason'],
  product_not_found: ['barcode', 'typed'],
  cart_item_added: ['product_id', 'price_kobo', 'quantity', 'cart_value_kobo'],
  cart_item_removed: ['product_id', 'price_kobo', 'quantity', 'cart_value_kobo'],
  cart_quantity_changed: ['product_id', 'price_kobo', 'quantity', 'cart_value_kobo'],
  checkout_started: ['cart_value_kobo', 'item_count'],
  rating_submitted: ['score'],
  help_opened: ['screen'],
  help_chat_question_asked: ['screen'],
  help_chat_resolved: ['matched_faq_id', 'confidence'],
  dashboard_viewed: ['screen', 'role'],
  tour_started: ['tour', 'step_reached', 'replay'],
  tour_skipped: ['tour', 'step_reached', 'replay'],
  tour_completed: ['tour', 'step_reached', 'replay'],
};

export const CLIENT_EVENT_NAMES = Object.keys(PLAN) as ClientEventName[];

// Keys and values that must never leave the phone (AN-06, NF-29). `qr_location` is the QR's place in
// the store (e.g. "entrance"), not a position, so keys are matched whole, not by substring.
const FORBIDDEN_KEYS =
  /^(lat|lng|lon|latitude|longitude|coords?|coordinates|location|position|geo|name|full_?name|phone|phone_?number|msisdn|email|card|pan|cvv)$/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(\+?234|\b0)[789][01]\d{8}\b/;
const CARD = /\b(?:\d[ -]?){13,19}\b/;
/** IDs are UUIDs; their hex groups can hold long digit runs that look like a card number. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Drop anything not in the plan and refuse personal data. Returns the cleaned properties, or throws
 * (in tests and development) when a value looks like personal data.
 */
export function assertSafeProperties<N extends ClientEventName>(
  name: N,
  properties: EventProperties<N>,
): Record<string, Value> {
  const allowed = PLAN[name] as readonly string[];
  const out: Record<string, Value> = {};
  for (const [key, value] of Object.entries(properties as Record<string, Value>)) {
    if (!allowed.includes(key)) continue;
    if (FORBIDDEN_KEYS.test(key)) throw new Error(`analytics: ${name}.${key} is personal data`);
    // Barcodes are 8–14 digits and may look like a phone or card number; they are product codes.
    // UUIDs (product, category, FAQ IDs) are identifiers, never personal data.
    if (typeof value === 'string' && key !== 'barcode' && !UUID.test(value)) {
      if (EMAIL.test(value) || PHONE.test(value) || CARD.test(value))
        throw new Error(`analytics: ${name}.${key} looks like personal data`);
    }
    out[key] = value;
  }
  return out;
}
