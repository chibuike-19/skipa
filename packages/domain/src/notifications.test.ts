import { describe, expect, it } from 'vitest';

import {
  alertKeyForCode,
  alertKeyForTemplate,
  effectivePreference,
  switchesOffCritical,
  placeholdersOf,
  sendsToTelegramAtOnce,
  telegramLine,
  templateProblem,
} from './notifications.ts';

describe('alert preferences (NT-04)', () => {
  it('keeps critical alerts on whatever was saved', () => {
    expect(effectivePreference('pos_failing', { inApp: false, email: false })).toEqual({
      inApp: true,
      email: true,
    });
    expect(effectivePreference('daily_summary', { inApp: true, email: false })).toEqual({
      inApp: true,
      email: false,
    });
    expect(effectivePreference('ticket_late', undefined)).toEqual({ inApp: true, email: true });
    expect(switchesOffCritical({ alertKey: 'exit_offline', inApp: true, email: false })).toBe(
      false,
    );
    expect(switchesOffCritical({ alertKey: 'exit_offline', inApp: false, email: false })).toBe(
      true,
    );
    expect(switchesOffCritical({ alertKey: 'pos_failing', inApp: true, email: false })).toBe(true);
    expect(switchesOffCritical({ alertKey: 'daily_summary', inApp: false, email: false })).toBe(
      false,
    );
    // Exit phone offline: on the dashboard only, never by email.
    expect(effectivePreference('exit_offline', undefined)).toEqual({ inApp: true, email: false });
    expect(effectivePreference('exit_offline', { inApp: false, email: true })).toEqual({
      inApp: true,
      email: false,
    });
  });

  it('maps templates and codes to their preference', () => {
    expect(alertKeyForTemplate('pos_posting_failing')).toBe('pos_failing');
    expect(alertKeyForTemplate('receipt')).toBeUndefined();
    expect(alertKeyForCode('POS-012')).toBe('pos_failing');
    expect(alertKeyForCode('RECON-003')).toBe('payout_mismatch');
    expect(alertKeyForCode('SYS-001')).toBeUndefined();
  });
});

describe('Telegram (AD §6.9)', () => {
  it('writes one line with the severity marker, store, count and link', () => {
    expect(
      telegramLine({
        severity: 'critical',
        code: 'PAY-007',
        title: 'Payment verification timed out',
        storeName: 'Harbour Grocers',
        occurrences: 212,
        link: 'https://admin.skipa.ng/errors/PAY-007',
      }),
    ).toBe(
      '🔴 CRITICAL PAY-007 · Payment verification timed out · Harbour Grocers · 212 events · https://admin.skipa.ng/errors/PAY-007',
    );
    expect(
      telegramLine({
        severity: 'high',
        code: 'X-1',
        title: 'T',
        storeName: null,
        occurrences: 1,
        link: null,
      }),
    ).toBe('🟠 HIGH X-1 · T · 1 event');
    expect(sendsToTelegramAtOnce('medium')).toBe(false);
    expect(sendsToTelegramAtOnce('high')).toBe(true);
  });
});

describe('templates (NT-03)', () => {
  it('only allows the placeholders the code fills', () => {
    expect(placeholdersOf('Hi {{name}}, {{ link }} {{name}}')).toEqual(['link', 'name']);
    const base = { channel: 'email', subject: 'Hello {{name}}', allowed: ['name', 'link'] };
    expect(templateProblem({ ...base, body: 'See {{link}}' })).toBeNull();
    expect(templateProblem({ ...base, body: 'See {{code}}' })).toBe('unknown placeholders: code');
    expect(templateProblem({ ...base, subject: '', body: 'x' })).toBe('email needs a subject');
    expect(
      templateProblem({ channel: 'sms', subject: null, body: 'x'.repeat(141), allowed: [] }),
    ).toBe('an SMS must stay within 160 characters once filled');
  });
});
