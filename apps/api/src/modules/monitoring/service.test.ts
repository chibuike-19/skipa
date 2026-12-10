import { describe, expect, it } from 'vitest';

import type { ArchiverState, BackupState, OpsState } from './repo.ts';
import {
  backupProblem,
  diskProblem,
  drillProblem,
  errorRateProblem,
  parseEnvelope,
  paymentProblem,
  receiptProblem,
  walProblem,
} from './service.ts';

const env = (...lines: string[]) => Buffer.from(lines.join('\n'));

describe('parseEnvelope', () => {
  it('reads newline items and length-delimited items (which may contain newlines)', () => {
    const parsed = parseEnvelope(
      env(
        '{"dsn":"https://k@h/1"}',
        '{"type":"event"}',
        '{"message":"x"}',
        '{"type":"attachment","length":5}',
        'a\nb\nc',
        '{"type":"session"}',
        '{"sid":"s"}',
      ),
    );
    expect(parsed?.header).toEqual({ dsn: 'https://k@h/1' });
    expect(parsed?.items.map((i) => [i.header.type, i.payload.toString()])).toEqual([
      ['event', '{"message":"x"}'],
      ['attachment', 'a\nb\nc'],
      ['session', '{"sid":"s"}'],
    ]);
  });

  it('refuses bad JSON, a length past the end, and non-object headers', () => {
    expect(parseEnvelope(env('not json'))).toBeUndefined();
    expect(parseEnvelope(env('{}', '{"type":"attachment","length":99}', 'short'))).toBeUndefined();
    expect(parseEnvelope(env('[1]'))).toBeUndefined();
    expect(parseEnvelope(env('{}', 'oops'))).toBeUndefined();
  });

  it('accepts a header-only envelope', () => {
    expect(parseEnvelope(env('{"dsn":"x"}', ''))?.items).toEqual([]);
  });
});

describe('backup watch rules (AD §12.6)', () => {
  const archiver = (over: Partial<ArchiverState>): ArchiverState => ({
    archive_mode: 'on',
    archived_age_seconds: 30,
    failing_seconds: null,
    segments_behind: 0,
    ...over,
  });
  const backups = (over: Partial<BackupState>): BackupState => ({
    last_ok_backup_hours: 3,
    last_backup_failed: false,
    last_drill_hours: 5,
    last_drill_ok: true,
    last_drill_minutes: 12,
    ...over,
  });

  it('WAL: quiet when archiving is off, idle or keeping up', () => {
    expect(walProblem(archiver({ archive_mode: 'off', failing_seconds: 9_999 }))).toBeNull();
    // An idle database switches no segment: an old last archive with nothing waiting is fine.
    expect(walProblem(archiver({ archived_age_seconds: 7_200, segments_behind: 0 }))).toBeNull();
    expect(walProblem(archiver({ archived_age_seconds: 599, segments_behind: 3 }))).toBeNull();
    expect(walProblem(archiver({ archived_age_seconds: null, failing_seconds: null }))).toBeNull();
  });

  it('WAL: segments waiting for 10 minutes, or archiving failing for 10 minutes', () => {
    expect(walProblem(archiver({ archived_age_seconds: 600, segments_behind: 2 }))).toBe(
      'the last WAL segment archived 10 min ago; 2 waiting',
    );
    expect(walProblem(archiver({ failing_seconds: 900 }))).toBe(
      'WAL archiving has been failing for 15 min',
    );
    expect(walProblem(archiver({ failing_seconds: 120 }))).toBeNull();
    expect(walProblem(archiver({ archived_age_seconds: null, failing_seconds: 60 }))).toBe(
      'no WAL segment has ever been archived',
    );
  });

  it('backups: none recorded yet is quiet; > 26 h or a failed latest is not', () => {
    expect(backupProblem(backups({ last_ok_backup_hours: null }))).toBeNull();
    expect(backupProblem(backups({ last_ok_backup_hours: null, last_backup_failed: true }))).toBe(
      'the first backup failed',
    );
    expect(backupProblem(backups({ last_ok_backup_hours: 26 }))).toBe(
      'the last good backup finished 26 h ago',
    );
    expect(backupProblem(backups({ last_backup_failed: true }))).toBe(
      'the latest backup failed (an older one is still good)',
    );
    expect(backupProblem(backups({}))).toBeNull();
  });

  it('restore drill: failed, over the 1 h RTO, or missing for two nights', () => {
    expect(drillProblem(backups({ last_drill_hours: null }))).toBeNull();
    expect(drillProblem(backups({ last_drill_ok: false }))).toBe('the last restore drill failed');
    expect(drillProblem(backups({ last_drill_minutes: 61 }))).toBe(
      'the last restore drill took 61 min (RTO 1 h)',
    );
    expect(drillProblem(backups({ last_drill_hours: 50 }))).toBe('no restore drill for 50 h');
    expect(drillProblem(backups({}))).toBeNull();
  });
});

describe('critical watch rules (AD §10.5)', () => {
  const ops = (over: Partial<OpsState>): OpsState => ({
    attempts_done: 0,
    attempts_succeeded: 0,
    receipts_unpaid: 0,
    receipt_example: null,
    requests: 0,
    errors_5xx: 0,
    disk_used_pct: 40,
    disk_detail: '/: 40G free',
    disk_age_minutes: 2,
    ...over,
  });

  it('payment success: needs 10 decided attempts, alerts below 80%', () => {
    expect(paymentProblem(ops({ attempts_done: 9, attempts_succeeded: 0 }))).toBeNull();
    expect(paymentProblem(ops({ attempts_done: 10, attempts_succeeded: 8 }))).toBeNull();
    expect(paymentProblem(ops({ attempts_done: 10, attempts_succeeded: 7 }))).toBe(
      '70% of 10 payments succeeded in the last 10 min',
    );
  });

  it('receipt invariant: any receipt without a successful payment', () => {
    expect(receiptProblem(ops({}))).toBeNull();
    expect(receiptProblem(ops({ receipts_unpaid: 2, receipt_example: 'LK-00012' }))).toBe(
      '2 receipt(s) in the last day without a successful payment, e.g. LK-00012',
    );
  });

  it('API errors: over 5% of at least 100 requests in 5 minutes', () => {
    expect(errorRateProblem(ops({ requests: 99, errors_5xx: 99 }))).toBeNull();
    expect(errorRateProblem(ops({ requests: 200, errors_5xx: 10 }))).toBeNull();
    expect(errorRateProblem(ops({ requests: 200, errors_5xx: 11 }))).toBe(
      '11 of 200 API requests answered 5xx in the last 5 min',
    );
  });

  it('disk: over 90%, quiet before the host has reported', () => {
    expect(diskProblem(ops({ disk_used_pct: null }))).toBeNull();
    expect(diskProblem(ops({ disk_used_pct: 90 }))).toBeNull();
    expect(diskProblem(ops({ disk_used_pct: 93, disk_detail: '/: 5G free' }))).toBe(
      'disk 93% used (/: 5G free)',
    );
  });
});
