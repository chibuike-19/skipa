// No connection · checks paused (Exit-F04, D-16, EX-10). Exit checks need the internet, so nothing
// is cleared until Skipa answers again; the screen returns to the scanner by itself.
import { Button, Icon } from '@skipa/ui';
import { useEffect, useState } from 'react';

import { en } from '../../i18n/en.ts';
import { watTime } from '../../lib/format.ts';
import { connection } from './connection.ts';
import type { ConnectionSnapshot } from './controller.ts';

/** The API alerts the manager after a minute offline (AD §6.5, EXIT-004). */
const ALERT_AFTER_MS = 60_000;

export function NoConnection({ snapshot }: { snapshot: ConnectionSnapshot }) {
  const reconnecting = snapshot.state === 'reconnecting';
  const since = snapshot.offlineSince;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 5_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  const alerted = since !== null && now - since.getTime() >= ALERT_AFTER_MS;
  const note = reconnecting
    ? en.offline.reconnectingNote
    : since === null
      ? ''
      : alerted
        ? en.offline.alerted(watTime(since))
        : en.offline.since(watTime(since));

  return (
    <main className="flex flex-1 flex-col gap-4 bg-page px-6 py-6 md:px-24">
      <span className="flex size-[72px] items-center justify-center rounded-full bg-status-error-bg text-status-error">
        <Icon glyph="offline" size={36} />
      </span>
      <h1 className="t-h1 m-0 md:text-[32px]/[36px]" aria-live="polite">
        {reconnecting ? en.offline.reconnectingTitle : en.offline.title}
      </h1>
      <p className="t-body-lg m-0 text-secondary">
        {reconnecting ? en.offline.reconnectingBody : en.offline.body}
      </p>
      <section className="flex flex-col gap-[10px] rounded-lg border border-subtle bg-surface p-4">
        <h2 className="t-label m-0">{en.offline.untilTitle}</h2>
        <ol className="t-body m-0 flex flex-col gap-[6px] pl-5">
          {en.offline.until.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </section>
      <p className="t-caption m-0 text-muted">{note}</p>
      <div className="mt-auto flex flex-col gap-2">
        <Button
          size="lg"
          full
          icon="refresh"
          label={en.offline.retry}
          loading={reconnecting}
          loadingLabel={en.offline.reconnectingTitle}
          onClick={() => {
            connection.retry();
          }}
        />
      </div>
    </main>
  );
}
