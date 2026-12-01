// Ready to scan (Exit-F02, EX-01): the camera reads the receipt QR with the shared reader
// (@skipa/scan, brief §11.6), or the checker types the receipt number. While the API answers,
// "Checking receipt…"; then the result screen. The camera stops while checks are paused (D-16),
// while the number sheet or the tour is open, and while a lookup is in flight.
import { ApiError } from '@skipa/api-client';
import { QR_CROP, useScanner } from '@skipa/scan/use-scanner';
import { ExitScanner, type ExitScannerState } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { checkStore, useChecks } from '../../features/check/store.ts';
import { useConnection } from '../../features/connection/connection.ts';
import { LastCheckStrip } from '../../features/scan/LastCheckStrip.tsx';
import { ManualEntry } from '../../features/scan/ManualEntry.tsx';
import { useLookup, type Lookup } from '../../features/scan/lookup.ts';
import { shiftQuery } from '../../features/shift/shift.ts';
import { ExitTour } from '../../features/tour/ExitTour.tsx';

const QR = ['qr_code'] as const;

function ReadyToScan() {
  const { staff } = Route.useRouteContext();
  const { tour } = Route.useSearch();
  const online = useConnection().state === 'online';
  useChecks();
  const shift = useQuery(shiftQuery);
  const lookup = useLookup();
  const [manual, setManual] = useState(false);
  const [touring, setTouring] = useState(false);

  const check = (l: Lookup) => {
    if (lookup.isPending) return;
    lookup.reset();
    lookup.mutate(l);
  };

  const { video, camera, torch, resetGate } = useScanner({
    formats: QR,
    crop: QR_CROP,
    enabled: online,
    paused: manual || touring || lookup.isPending,
    onCode: (code) => {
      check({ qrPayload: code });
    },
  });

  // A network failure is the connection controller's to show (it pauses checks); anything else
  // (not a Skipa receipt, a server fault) is said over the frame, with the reference.
  const failure =
    lookup.error instanceof ApiError && lookup.error.kind === 'network' ? null : lookup.error;
  const notice =
    failure === null
      ? undefined
      : (() => {
          const view = describeError(failure);
          return view.reference === null
            ? view.body
            : `${view.body} ${en.common.reference} ${view.reference}`;
        })();

  const state: ExitScannerState = lookup.isPending
    ? 'checking'
    : camera === 'denied'
      ? 'denied'
      : camera === 'none' || camera === 'no-reader'
        ? 'none'
        : camera === 'starting'
          ? 'starting'
          : 'ready';

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">{en.scan.title}</h1>
      <ExitScanner
        state={state}
        video={
          <video
            ref={video}
            muted
            playsInline
            // The video only feeds the reader; it is not shown to assistive tech.
            aria-hidden
          />
        }
        {...(torch === undefined ? {} : { torch })}
        onType={() => {
          setManual(true);
        }}
        {...(notice === undefined ? {} : { notice })}
        copy={en.scan}
      />
      <LastCheckStrip last={checkStore.last()} shift={shift.data} />
      <ManualEntry
        open={manual}
        onOpenChange={(open) => {
          setManual(open);
          if (!open) resetGate();
        }}
        checking={lookup.isPending}
        onSubmit={(receiptNumber) => {
          check({ receiptNumber });
        }}
      />
      <ExitTour
        staffId={staff.id}
        ready={online && camera !== 'starting'}
        replay={tour === true}
        onOpenChange={setTouring}
      />
    </main>
  );
}

export const Route = createFileRoute('/_app/')({
  validateSearch: (search: Record<string, unknown>): { tour?: boolean } =>
    search.tour === true || search.tour === 'true' || search.tour === 1 ? { tour: true } : {},
  component: ReadyToScan,
});
