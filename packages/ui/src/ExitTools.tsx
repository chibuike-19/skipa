// ExitTools (canvas C-Exit · ExitTools, EX-App, Exit-F03, EX-04–06, 6.4, 6.5): what the checker uses
// on a flagged basket. ExitBand heads every check screen; ExitChecklist ticks lines ("All match"
// stays locked until every required line is ticked, 6.4); WeightEntry and Keypad take the scale
// reading by hand (EX-05, big keys that work with gloves); WeightCheck shows it against the ±band.
// Fixed exit and status colours, never a store's (BR-06); nothing animates (NF-30).
import { useId, type ReactNode } from 'react';

import { Button } from './Button.tsx';
import { Checkbox } from './Control.tsx';
import { cx } from './cx.ts';
import { Icon, type Glyph } from './Icon.tsx';

// ---------- ExitBand ----------

export interface ExitBandProps {
  tone: 'flagged' | 'mismatch';
  glyph: Glyph;
  title: string;
  /** The receipt number. */
  reference?: string;
}

/** The slim header of a check screen: what is being checked, on which receipt. */
export function ExitBand({ tone, glyph, title, reference }: ExitBandProps) {
  return (
    // Sized by its own width (a 834 px tablet gets wider padding), not the page's. Never a store's
    // brand (BR-06).
    <div
      data-brand="skipa"
      className={cx(
        'sk @container flex-none font-ui',
        tone === 'flagged'
          ? 'bg-exit-flagged text-exit-on-flagged'
          : 'bg-exit-mismatch text-exit-on-mismatch',
      )}
    >
      <div className="flex items-center gap-[10px] px-4 py-[14px] @min-[700px]:px-8">
        <Icon glyph={glyph} size={24} />
        <b className="t-h3 flex-1">{title}</b>
        {reference !== undefined && <span className="t-ref text-[14px]">{reference}</span>}
      </div>
    </div>
  );
}

// ---------- ExitChecklist ----------

export interface ExitChecklistLine {
  id: string;
  name: string;
  /** Why it is on the list: "Alcoholic drinks · extra checks", "Random check". */
  detail?: string | null;
  quantity: number;
  checked: boolean;
}

export interface ExitChecklistProps {
  title: string;
  lines: ExitChecklistLine[];
  onToggle: (id: string, checked: boolean) => void;
  /** The rest of the receipt, for a glance (not on a full check, where every line is above). */
  others?: { title: string; summary: string; items: { name: string; quantity: number }[] };
  /** "I looked for flagged-category items not on the receipt" */
  lookedForExtras?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
  mismatchLabel: string;
  matchLabel: string;
  onMismatch: () => void;
  onMatch: () => void;
  /** True while a required line is unticked (6.4). */
  matchLocked: boolean;
  matchLoading?: boolean;
  /** Under the buttons: why All match is locked, or that the result is logged. */
  note: ReactNode;
}

export function ExitChecklist({
  title,
  lines,
  onToggle,
  others,
  lookedForExtras,
  mismatchLabel,
  matchLabel,
  onMismatch,
  onMatch,
  matchLocked,
  matchLoading = false,
  note,
}: ExitChecklistProps) {
  const noteId = useId();
  return (
    // data-brand="skipa": exit mode is never a store's brand, whatever wraps it (BR-06).
    <div data-brand="skipa" className="@container">
      <section className="sk flex flex-col gap-4 bg-surface p-5 font-ui text-primary @min-[700px]:px-8">
        <h2 className="t-h2 m-0">{title}</h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {lines.map((line) => (
            <li key={line.id}>
              <label
                className={cx(
                  'flex min-h-[72px] cursor-pointer items-center gap-4 rounded-md border-2 px-4 py-3 has-focus-visible:shadow-focus',
                  line.checked
                    ? 'border-status-success bg-status-success-bg'
                    : 'border-default bg-surface',
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={line.checked}
                  onChange={(e) => {
                    onToggle(line.id, e.target.checked);
                  }}
                />
                <span
                  aria-hidden
                  className={cx(
                    'flex size-[32px] flex-none items-center justify-center rounded-[8px] border-2',
                    line.checked
                      ? 'border-status-success bg-status-success text-status-on-success'
                      : 'border-strong bg-(--white)',
                  )}
                >
                  {line.checked && <Icon glyph="check" size={22} />}
                </span>
                <span className="flex flex-1 flex-col gap-[2px]">
                  <span className="t-h3">{line.name}</span>
                  {(line.detail ?? '') !== '' && (
                    <span className="t-caption text-secondary">{line.detail}</span>
                  )}
                </span>
                <span className="t-money">×{line.quantity}</span>
              </label>
            </li>
          ))}
        </ul>

        {others !== undefined && others.items.length > 0 && (
          <div className="flex flex-col rounded-md border border-subtle">
            <div className="flex justify-between gap-3 border-b border-subtle px-[14px] py-[10px]">
              <b className="t-label">{others.title}</b>
              <span className="t-caption text-muted">{others.summary}</span>
            </div>
            <ul className="m-0 list-none p-0">
              {others.items.map((o, i) => (
                <li
                  key={`${String(i)}-${o.name}`}
                  className="flex min-h-[40px] items-center gap-[10px] border-b border-subtle px-[14px] py-1 last:border-b-0"
                >
                  <span className="t-money-sm min-w-[28px] text-secondary">×{o.quantity}</span>
                  <span className="t-body min-w-0 flex-1">{o.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {lookedForExtras !== undefined && (
          <Checkbox
            label={lookedForExtras.label}
            checked={lookedForExtras.checked}
            onCheckedChange={lookedForExtras.onChange}
          />
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" full label={mismatchLabel} onClick={onMismatch} />
          <Button
            variant="success"
            size="lg"
            full
            label={matchLabel}
            disabled={matchLocked}
            loading={matchLoading}
            aria-describedby={noteId}
            onClick={onMatch}
          />
        </div>
        <p id={noteId} className="t-caption m-0 text-muted">
          {note}
        </p>
      </section>
    </div>
  );
}

// ---------- WeightEntry and Keypad ----------

export const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'] as const;
export type KeypadKey = (typeof KEYPAD_KEYS)[number];

/** The typed reading after a key: one decimal point, up to two decimals (10 g), up to 999.99. */
export function applyKey(value: string, key: KeypadKey): string {
  if (key === 'del') return value.slice(0, -1);
  if (key === '.') return value.includes('.') ? value : value === '' ? '0.' : `${value}.`;
  const [whole = '', fraction] = value.split('.');
  if (fraction !== undefined) return fraction.length >= 2 ? value : value + key;
  if (whole === '0') return key;
  return whole.length >= 3 ? value : value + key;
}

export interface KeypadProps {
  onKey: (key: KeypadKey) => void;
  labels: { delete: string; decimal: string };
}

/** 56 px keys on a phone, 72 px on a tablet (EX-05: works with gloves). */
export function Keypad({ onKey, labels }: KeypadProps) {
  return (
    // 72 px keys when the keypad has room (a tablet), 56 px on a phone. Never a store's brand.
    <div data-brand="skipa" className="@container w-full self-center">
      <div className="mx-auto grid w-full max-w-[520px] grid-cols-3 gap-2">
        {KEYPAD_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === 'del' ? labels.delete : k === '.' ? labels.decimal : undefined}
            onClick={() => {
              onKey(k);
            }}
            className="flex h-[56px] cursor-pointer items-center justify-center rounded-md border border-default bg-surface text-[24px]/[1] font-semibold text-primary outline-none focus-visible:shadow-focus active:bg-sunken @min-[480px]:h-[72px]"
          >
            {k === 'del' ? <Icon glyph="arrow-left" size={28} /> : k}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface WeightEntryProps {
  /** "Weight on the scale in kilograms" */
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit: string;
}

/** The reading in large type. A real input, so a hardware keyboard works as well as the keypad. */
export function WeightEntry({ label, value, onChange, unit }: WeightEntryProps) {
  const id = useId();
  return (
    <div className="flex items-baseline justify-center gap-2 rounded-md border-2 border-(--color-focus) p-4 shadow-focus">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder="0.00"
        onChange={(e) => {
          onChange(e.target.value.replace(/[^0-9.]/g, ''));
        }}
        className="w-[5ch] min-w-0 border-0 bg-transparent text-right text-[56px]/[64px] font-bold text-primary tabular-nums outline-none placeholder:text-muted"
      />
      <span aria-hidden className="t-h2 text-muted">
        {unit}
      </span>
    </div>
  );
}

// ---------- WeightCheck ----------

export interface WeightCheckProps {
  expectedLabel: string;
  /** "9.42 kg" */
  expected: string;
  /** "Allowed 9.14 – 9.70 kg (±3%)" */
  allowed: string;
  actualLabel: string;
  /** "9.51 kg" */
  actual: string;
  /** "Typed in by hand" */
  actualNote: string;
  within: boolean;
  /** "Within tolerance (+1.0%)" */
  result: string;
  /** Where the reading sits on the bar, 0–1; the allowed band is 35–65% of the bar. */
  position: number;
}

/** The reading against the expected weight (ExitTools weight-ok / weight-out). */
export function WeightCheck({
  expectedLabel,
  expected,
  allowed,
  actualLabel,
  actual,
  actualNote,
  within,
  result,
  position,
}: WeightCheckProps) {
  const left = `${String(Math.round(Math.min(1, Math.max(0, position)) * 1000) / 10)}%`;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1 rounded-md bg-sunken p-[14px]">
          <span className="t-caption text-secondary">{expectedLabel}</span>
          <span className="text-[24px]/[32px] font-bold whitespace-nowrap tabular-nums">
            {expected}
          </span>
          <span className="t-micro text-muted">{allowed}</span>
        </div>
        <div
          className={cx(
            'flex flex-col gap-1 rounded-md border-2 p-[14px]',
            within ? 'border-status-success' : 'border-status-error',
          )}
        >
          <span className="t-caption text-secondary">{actualLabel}</span>
          <span className="text-[24px]/[32px] font-bold whitespace-nowrap tabular-nums">
            {actual}
          </span>
          <span className="t-micro text-muted">{actualNote}</span>
        </div>
      </div>
      <div aria-hidden className="relative h-[32px]">
        <span className="absolute inset-x-0 top-[13px] h-[6px] rounded-[3px] bg-(--sand-200)" />
        <span className="absolute top-[13px] left-[35%] h-[6px] w-[30%] bg-status-success" />
        <span
          className="absolute top-[4px] -ml-[2px] h-[24px] w-[4px] rounded-[2px] bg-(--ink)"
          style={{ left }}
        />
      </div>
      <div
        role="status"
        className={cx(
          'flex items-center gap-[10px] rounded-md px-[14px] py-3',
          within
            ? 'bg-status-success-bg text-status-success-text'
            : 'bg-status-error-bg text-status-error-text',
        )}
      >
        <Icon glyph={within ? 'check-circle' : 'x-circle'} size={24} />
        <span className="t-body-strong">{result}</span>
      </div>
    </div>
  );
}
