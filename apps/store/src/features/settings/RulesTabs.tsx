// Flagging rules (6.2, EX-04, EX-07, EX-11) and limits and payments (5.3, PY-08, PY-11) for one
// branch. Head office changes them (settings.flagging/limits/channels.update); store managers see
// them read-only. Each tab saves its own changes with a reason.
import { RANDOM_CHECK_RATES } from '@skipa/domain/settings';
import { Feedback, Segmented, Toggle } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';

import { en } from '../../i18n/en.ts';
import { percent } from '../exit-log/exitLog.ts';
import { liveQuery } from '../live/live.ts';
import { NumberSetting, SaveBar, useSettingsDraft } from './SettingsForm.tsx';
import { paymentChannelsQuery, type BranchSettings, type SettingKey } from './settings.ts';

const s = en.settings;
const fl = s.flagging;
const li = s.limits;

type RuleKey = keyof typeof fl.rules;

/** Each rule's switch, and the value it uses (if any). */
const RULES: { key: RuleKey; value?: { key: SettingKey; kind: 'naira' | 'int' } }[] = [
  { key: 'ruleExtraChecksEnabled' },
  { key: 'rulePriceThresholdEnabled', value: { key: 'priceThresholdKobo', kind: 'naira' } },
  { key: 'ruleItemCountEnabled', value: { key: 'largeBasketItems', kind: 'int' } },
  { key: 'ruleBasketValueEnabled', value: { key: 'basketValueThresholdKobo', kind: 'naira' } },
  { key: 'rulePreviousMismatchEnabled' },
];

const VALUE_LABEL: Partial<Record<SettingKey, string>> = fl.values;

const FLAGGING_LABELS: Partial<Record<SettingKey, string>> = {
  ...Object.fromEntries(RULES.map((r) => [r.key, fl.rules[r.key].title])),
  ...VALUE_LABEL,
  randomCheckRatePct: fl.randomTitle,
  weightToleranceBps: fl.tolerance,
};

/** The contract's channel names for each switch. */
const CHANNEL_OF = {
  channelCardEnabled: 'card',
  channelTransferEnabled: 'bank_transfer',
  channelUssdEnabled: 'ussd',
} as const;

type LimitKey = keyof typeof li.fields;
type ChannelKey = keyof typeof li.channels;
const LIMITS = Object.keys(li.fields) as LimitKey[];
const CHANNELS = Object.keys(li.channels) as ChannelKey[];
const NAIRA_LIMITS = new Set<SettingKey>(['cartMaxValueKobo', 'refundHeadOfficeThresholdKobo']);

const LIMIT_LABELS: Partial<Record<SettingKey, string>> = {
  ...Object.fromEntries(LIMITS.map((k) => [k, li.fields[k][0]])),
  ...Object.fromEntries(CHANNELS.map((k) => [k, li.channels[k][0]])),
};

interface TabProps {
  settings: BranchSettings;
  branchId: string;
  branchName: string;
  mayEdit: boolean;
  onSaved: (message: string) => void;
}

const card = 'flex flex-col gap-4 rounded-lg border border-subtle bg-surface p-5';

export function FlaggingTab({ settings, branchId, branchName, mayEdit, onSaved }: TabProps) {
  const draft = useSettingsDraft(settings);
  const rate = Number(draft.value('randomCheckRatePct'));
  // Last week's random checks at this branch (gap 34), from the live snapshot.
  const live = useQuery(liveQuery(branchId));
  const week = live.data?.branches?.find((b) => b.id === branchId)?.randomChecks7d;
  return (
    <div className="flex flex-col gap-4">
      <p className="t-d-body m-0 text-secondary">{fl.intro(branchName)}</p>
      {!mayEdit && <Feedback kind="alert" tone="info" title={s.readOnly} />}
      <section aria-label={fl.rulesLabel} className={card}>
        {RULES.map((rule) => {
          const on = draft.value(rule.key) === true;
          const copy = fl.rules[rule.key];
          return (
            <div
              key={rule.key}
              className="grid items-center gap-3 border-b border-subtle pb-4 last:border-b-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_200px_220px]"
            >
              <Toggle
                label={copy.title}
                description={copy.body}
                checked={on}
                disabled={!mayEdit}
                onCheckedChange={(next) => {
                  draft.set(rule.key, next);
                }}
              />
              {rule.value === undefined ? (
                <span />
              ) : (
                <NumberSetting
                  draft={draft}
                  name={rule.value.key}
                  label={VALUE_LABEL[rule.value.key]}
                  kind={rule.value.kind}
                  disabled={!mayEdit || !on}
                />
              )}
              <span className="t-d-caption text-secondary">{copy.action}</span>
            </div>
          );
        })}
      </section>
      <section className={card}>
        <h2 className="t-d-h3 m-0">{fl.randomTitle}</h2>
        <span className="t-d-caption text-secondary">{fl.randomBody}</span>
        {week !== undefined && (
          <span className="t-d-label">
            {fl.lastWeek(
              branchName,
              week.checked,
              week.baskets,
              percent(week.baskets === 0 ? 0 : week.checked / week.baskets),
            )}
          </span>
        )}
        <Segmented
          label={fl.randomLabel(branchName)}
          items={RANDOM_CHECK_RATES.map((r) => ({ value: String(r), label: fl.rate(r) }))}
          value={String(rate)}
          onValueChange={(v) => {
            if (mayEdit) draft.set('randomCheckRatePct', v);
          }}
        />
        {rate > 0 && <span className="t-d-caption text-secondary">{fl.rateHint(rate)}</span>}
        <Feedback kind="alert" tone="info" title={fl.randomNote} />
        <NumberSetting
          draft={draft}
          name="weightToleranceBps"
          label={fl.tolerance}
          hint={fl.toleranceHint}
          kind="percent"
          disabled={!mayEdit}
          className="max-w-[320px]"
        />
      </section>
      {mayEdit && (
        <SaveBar
          draft={draft}
          branchId={branchId}
          branchName={branchName}
          labels={FLAGGING_LABELS}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

export function LimitsTab({ settings, branchId, branchName, mayEdit, onSaved }: TabProps) {
  const draft = useSettingsDraft(settings);
  // Each channel's success rate and share of payments, last 7 days (gap 35).
  const stats = useQuery(paymentChannelsQuery(branchId));
  const figures = (k: ChannelKey) => {
    const c = stats.data?.channels.find((x) => x.channel === CHANNEL_OF[k]);
    return c === undefined ? null : li.channelFigures(c.successPct, c.sharePct);
  };
  return (
    <div className="flex flex-col gap-4">
      {!mayEdit && <Feedback kind="alert" tone="info" title={s.readOnly} />}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className={card}>
          <h2 className="t-d-h3 m-0">{li.title}</h2>
          {LIMITS.map((k) => (
            <NumberSetting
              key={k}
              draft={draft}
              name={k}
              label={li.fields[k][0]}
              hint={li.fields[k][1]}
              kind={NAIRA_LIMITS.has(k) ? 'naira' : 'int'}
              disabled={!mayEdit}
            />
          ))}
        </section>
        <section className={card}>
          <h2 className="t-d-h3 m-0">{li.channelsTitle}</h2>
          {CHANNELS.map((k) => (
            <Toggle
              key={k}
              label={li.channels[k][0]}
              description={
                figures(k) === null
                  ? li.channels[k][1]
                  : `${String(figures(k))} · ${li.channels[k][1]}`
              }
              checked={draft.value(k) === true}
              disabled={!mayEdit}
              onCheckedChange={(next) => {
                draft.set(k, next);
              }}
            />
          ))}
          {stats.data !== undefined && (
            <span className="t-d-caption text-secondary">{li.channelsFigures}</span>
          )}
          <span className="t-d-caption text-secondary">{li.channelsNote}</span>
        </section>
      </div>
      {mayEdit && (
        <SaveBar
          draft={draft}
          branchId={branchId}
          branchName={branchName}
          labels={LIMIT_LABELS}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}
