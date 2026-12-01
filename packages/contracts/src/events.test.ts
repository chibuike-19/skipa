import { describe, expect, it } from 'vitest';

import {
  CLIENT_EVENT_NAMES,
  CLIENT_EVENTS,
  isClientEvent,
  isServerEvent,
  RESERVED_EVENTS,
  SERVER_EVENT_NAMES,
  SERVER_EVENTS,
} from './events.ts';

// AN-06, NF-29: keys that would carry personal data or a location never enter the plan.
// (`qr_location` is the QR's place in the store, "entrance", so keys are matched whole.)
const FORBIDDEN =
  /^(lat|lng|lon|latitude|longitude|coords?|coordinates|location|position|geo|name|full_?name|phone|phone_?number|msisdn|email|card|pan|cvv|ip)$/i;
const SNAKE = /^[a-z]+(_[a-z0-9]+)*$/;
// ClientEvent.name in the contract.
const EVENT_NAME = /^[a-z]+(_[a-z]+)+$/;

describe('tracking plan (AD §9.1)', () => {
  it('every name matches the contract pattern and appears once', () => {
    const all = [...CLIENT_EVENT_NAMES, ...SERVER_EVENT_NAMES, ...RESERVED_EVENTS];
    for (const name of all) expect(name, name).toMatch(EVENT_NAME);
    expect(new Set(all).size).toBe(all.length);
  });

  it('client and server events never share a name (money and state events are server-only, AN-01)', () => {
    for (const name of CLIENT_EVENT_NAMES) expect(isServerEvent(name), name).toBe(false);
    for (const name of SERVER_EVENT_NAMES) expect(isClientEvent(name), name).toBe(false);
    for (const name of ['payment_succeeded', 'receipt_issued', 'exit_check_completed'])
      expect(isClientEvent(name)).toBe(false);
  });

  it('no property carries personal data or a location (AN-06, NF-29)', () => {
    const keys = [
      ...Object.values(CLIENT_EVENTS).flatMap((e) => e.properties),
      ...Object.values(SERVER_EVENTS).flat(),
    ];
    for (const key of keys) {
      expect(key, key).toMatch(SNAKE);
      expect(key, key).not.toMatch(FORBIDDEN);
    }
  });

  it('every client event names at least one app; tours can come from the exit and store apps', () => {
    for (const [name, spec] of Object.entries(CLIENT_EVENTS))
      expect(spec.apps.length, name).toBeGreaterThan(0);
    expect(CLIENT_EVENTS.tour_completed.apps).toEqual(['shopper', 'exit', 'store']);
  });

  it('lists the brief §17 server events', () => {
    const brief = [
      'session_started',
      'registration_completed',
      'returning_sign_in_completed',
      'price_changed_at_checkout',
      'payment_started',
      'payment_succeeded',
      'payment_failed',
      'receipt_issued',
      'exit_check_completed',
      'exit_device_offline',
      'exit_device_online',
      'refund_requested',
      'refund_resolved',
      'session_abandoned',
      'support_ticket_created',
      'support_ticket_resolved',
      'stars_awarded',
      'stars_removed',
      'branch_switched_off',
      'branch_switched_on',
      'branding_published',
      'random_check_rate_changed',
      'staff_invited',
      'staff_invite_accepted',
    ];
    expect([...SERVER_EVENT_NAMES].sort()).toEqual([...brief].sort());
  });
});
