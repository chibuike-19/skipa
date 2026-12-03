// Export (SD-05): the button on a list page and its dialog. The person picks what (when the page has
// more than one dataset) and which dates; the branch is the one in view. The API builds the CSV, the
// dialog follows it and then offers the download. Every export is in the audit log.
import { Button, ConfirmDialog, Feedback, SelectField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { useBranchScope } from '../shell/branch.tsx';
import {
  EXPORT_PERIODS,
  exportQuery,
  exportRange,
  useCreateExport,
  useDownloadExport,
  type ExportPeriod,
  type StoreDataset,
} from './exports.ts';

const t = en.exports;

function Progress({ id, onAgain }: { id: string; onAgain: () => void }) {
  const job = useQuery(exportQuery(id));
  const download = useDownloadExport();
  if (job.isError)
    return <Feedback kind="alert" tone="error" title={describeError(job.error).body} />;
  const e = job.data;
  if (e === undefined || e.status === 'queued' || e.status === 'running')
    return (
      <p role="status" className="t-d-body m-0 text-secondary">
        {t.preparing}
      </p>
    );
  if (e.status === 'failed' || e.status === 'expired')
    return (
      <div className="flex flex-col items-start gap-3">
        <Feedback kind="alert" tone="error" title={e.status === 'failed' ? t.failed : t.expired} />
        <Button variant="secondary" size="md" label={t.again} onClick={onAgain} />
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="status" className="t-d-body m-0">
        {t.ready(e.rowCount ?? 0)}
      </p>
      {download.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(download.error).body} />
      )}
      <Button
        size="md"
        icon="download"
        label={t.download}
        loading={download.isPending}
        onClick={() => {
          download.mutate(e.id);
        }}
      />
      {download.data !== undefined && (
        <span role="status" className="t-d-caption text-secondary">
          {t.saved(download.data)}
        </span>
      )}
      <span className="t-d-caption text-muted">{t.linkHint}</span>
    </div>
  );
}

export function ExportButton({
  datasets,
  period: initialPeriod = 'week',
}: {
  /** What the page can export; the first is the default. */
  datasets: readonly StoreDataset[];
  /** The page's own period, when it has one. */
  period?: ExportPeriod;
}) {
  const scope = useBranchScope();
  const create = useCreateExport();
  const [open, setOpen] = useState(false);
  const [dataset, setDataset] = useState<StoreDataset>(datasets[0] ?? 'receipts');
  const [period, setPeriod] = useState<ExportPeriod>(initialPeriod);
  const [id, setId] = useState<string | null>(null);
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;

  const reset = () => {
    setId(null);
    create.reset();
  };
  const close = () => {
    setOpen(false);
    reset();
  };
  const start = () => {
    create.mutate(
      { dataset, ...exportRange(period, new Date()), branchId: scope.branchId },
      {
        onSuccess: (created) => {
          setId(created.id);
        },
      },
    );
  };

  return (
    <>
      <Button
        variant="secondary"
        size="md"
        icon="download"
        label={t.button}
        onClick={() => {
          setDataset(datasets[0] ?? 'receipts');
          setPeriod(initialPeriod);
          setOpen(true);
        }}
      />
      {open && (
        <ConfirmDialog
          open
          alert={false}
          onOpenChange={(next) => {
            if (!next) close();
          }}
          title={t.title(t.datasets[dataset])}
          description={t.body(where)}
          actions={
            id === null ? (
              <>
                <Button variant="tertiary" label={t.cancel} onClick={close} />
                <Button label={t.create} loading={create.isPending} onClick={start} />
              </>
            ) : (
              <Button variant="tertiary" label={t.close} onClick={close} />
            )
          }
        >
          {id === null ? (
            <div className="flex flex-col gap-3">
              {create.error !== null && (
                <Feedback kind="alert" tone="error" title={describeError(create.error).body} />
              )}
              {datasets.length > 1 && (
                <SelectField
                  label={t.what}
                  value={dataset}
                  onChange={(e) => {
                    setDataset(e.target.value as StoreDataset);
                  }}
                >
                  {datasets.map((d) => (
                    <option key={d} value={d}>
                      {t.datasets[d]}
                    </option>
                  ))}
                </SelectField>
              )}
              <SelectField
                label={t.period}
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value as ExportPeriod);
                }}
              >
                {EXPORT_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {t.periods[p]}
                  </option>
                ))}
              </SelectField>
              <span className="t-d-caption text-muted">{t.format}</span>
            </div>
          ) : (
            <Progress id={id} onAgain={reset} />
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
