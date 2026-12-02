import { describe, expect, it } from 'vitest';

import { parseEnvelope } from './service.ts';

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
