// Scanner (SH-F03 03.1–03.4, SH-09–13): camera permission explained first (01.6), then the camera
// reads barcodes against the catalogue on the phone, so scanning works with data off (SH-11) and an
// item lands in the cart in well under a second (SH-10). Items the store doesn't sell through Skipa
// are never added (SH-12); unknown barcodes can be typed, then go to a till (SH-13) and are queued
// for the store. The cart bar below keeps the running total and Pay.
import { Button, Icon, ScanToast, Scanner, State, type ScannerState } from '@skipa/ui';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { track } from '../analytics.ts';
import { CartFooter } from '../features/cart/CartFooter.tsx';
import { totals } from '../features/cart/cart-model.ts';
import { cart, savedItems } from '../features/cart/cart-store.ts';
import { TimedOut } from '../features/cart/TimedOut.tsx';
import { useVisit, type Visit } from '../features/cart/useVisit.ts';
import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { StoreFrame } from '../features/home/StoreFrame.tsx';
import { findProduct, type Catalogue } from '../features/scan/catalogue.ts';
import { ScanSheets, type OpenSheet } from '../features/scan/ScanSheets.tsx';
import type { StoredProduct, UnknownBarcodeItem } from '../features/scan/shop-db.ts';
import { queueUnknownBarcode } from '../features/scan/unknown-outbox.ts';
import { useScanner } from '@skipa/scan/use-scanner';
import {
  asBarcodeFormat,
  BARCODE_FORMATS,
  isValidBarcode,
  type BarcodeFormat,
} from '@skipa/scan/barcode';
import { StoreTour } from '../features/tours/StoreTour.tsx';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import type { ShoppingSession } from '../lib/visits.ts';

/** The "Added" toast and its Undo stay this long (brief §11.5). */
export const UNDO_MS = 5_000;
const EXPLAINED = 'skipa.cameraExplained';

const explained = (): boolean => {
  try {
    return localStorage.getItem(EXPLAINED) === '1';
  } catch {
    return false;
  }
};

interface Added {
  product: StoredProduct;
  before: number;
  detail: string;
}

type Reason = UnknownBarcodeItem['reason'];
const REASON: Record<'till_only' | 'category_off' | 'not_ready', Reason> = {
  till_only: 'till_only',
  category_off: 'category_off',
  // Not ready = sold by weight, variable price or no weight on file (CT-05).
  not_ready: 'missing_weight',
};

function CameraAsk({ onAllow }: { onAllow: () => void }) {
  return (
    <>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="flex size-[96px] items-center justify-center rounded-[28px] bg-brand-primary-subtle text-brand-primary-text">
          <Icon glyph="camera" size={48} />
        </span>
        <h1 className="t-h1 m-0">{en.checkIn.cameraTitle}</h1>
        <p className="t-body-lg m-0 text-secondary">{en.checkIn.cameraBody}</p>
      </main>
      <div className="flex flex-col gap-2 p-4">
        <Button size="lg" full label={en.checkIn.allowCamera} onClick={onAllow} />
      </div>
    </>
  );
}

function ScanView({ visit, catalogue }: { visit: Visit; catalogue: Catalogue | undefined }) {
  const navigate = useNavigate();
  const { session } = visit;
  const sessionId = session.sessionId;
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [added, setAdded] = useState<Added | null>(null);
  const [touring, setTouring] = useState(false);
  const reported = useRef(new Set<string>());

  useEffect(() => {
    if (added === null) return;
    const t = setTimeout(() => {
      setAdded(null);
    }, UNDO_MS);
    return () => {
      clearTimeout(t);
    };
  }, [added]);

  const report = useCallback(
    (barcode: string, reason: Reason, typed: boolean) => {
      const key = `${barcode}:${reason}`;
      if (reported.current.has(key)) return;
      reported.current.add(key);
      void queueUnknownBarcode(sessionId, { barcode, reason, typed }).catch(() => undefined);
    },
    [sessionId],
  );

  /** Returns an error for the typed field, or null when handled. */
  const handle = useCallback(
    (code: string, format: BarcodeFormat | undefined, readAt: number, typed: boolean) => {
      if (catalogue === undefined) return null;
      const result = findProduct(catalogue, code, format);
      const scanMs = Math.round(performance.now() - readAt);
      if (result.kind === 'not-found') {
        if (typed && !isValidBarcode(result.barcode)) return en.scan.barcodeTypo;
        track('product_scanned', {
          barcode: result.barcode,
          product_id: null,
          category_id: null,
          found: false,
          scan_ms: scanMs,
        });
        track('product_not_found', { barcode: result.barcode, typed });
        report(result.barcode, 'not_found', typed);
        setSheet(
          typed
            ? { kind: 'not-listed', barcode: result.barcode }
            : { kind: 'type', read: result.barcode },
        );
        return null;
      }
      const { product } = result;
      track('product_scanned', {
        barcode: product.barcode,
        product_id: product.id,
        category_id: product.categoryId,
        found: true,
        scan_ms: scanMs,
      });
      if (result.kind === 'not-included') {
        track('product_not_included', {
          barcode: product.barcode,
          reason: result.reason === 'category_off' ? 'category_off' : 'till_only',
        });
        report(product.barcode, REASON[result.reason], typed);
        setSheet({ kind: 'not-included', product: product.name, reason: result.reason });
        return null;
      }
      if (result.kind === 'price-updating') {
        report(product.barcode, 'price_stale', typed);
        setSheet({ kind: 'price-updating', product: product.name });
        return null;
      }
      const before =
        cart.state(sessionId).lines.find((l) => l.productId === product.id)?.quantity ?? 0;
      const lines = cart.add(sessionId, product);
      if ('vibrate' in navigator) navigator.vibrate(30);
      const t = totals(lines, cart.state(sessionId).quote);
      track('cart_item_added', {
        product_id: product.id,
        price_kobo: product.priceKobo,
        quantity: before + 1,
        cart_value_kobo: t.totalKobo,
      });
      setSheet(null);
      setAdded({
        product,
        before,
        detail: en.scan.addedDetail(
          naira(product.priceKobo),
          en.cart.items(t.itemCount),
          naira(t.totalKobo),
        ),
      });
      return null;
    },
    [catalogue, sessionId, report],
  );

  const { video, camera, torch, reading, resetGate } = useScanner({
    formats: BARCODE_FORMATS,
    enabled: catalogue !== undefined,
    paused: sheet !== null || touring,
    onCode: (code, format, readAt) => {
      handle(code, asBarcodeFormat(format), readAt, false);
    },
  });

  const undo = () => {
    if (added === null) return;
    cart.setQuantity(sessionId, added.product.id, added.before);
    const { lines, quote } = cart.state(sessionId);
    const props = {
      product_id: added.product.id,
      price_kobo: added.product.priceKobo,
      quantity: added.before,
      cart_value_kobo: totals(lines, quote).totalKobo,
    };
    if (added.before === 0) track('cart_item_removed', props);
    else track('cart_quantity_changed', props);
    setAdded(null);
    resetGate();
  };

  const state: ScannerState =
    catalogue === undefined || camera === 'starting'
      ? 'starting'
      : camera === 'denied' || camera === 'none' || camera === 'no-reader'
        ? camera === 'denied'
          ? 'denied'
          : 'none'
        : added !== null
          ? 'added'
          : reading
            ? 'reading'
            : 'ready';
  const toCart = () => void navigate({ to: '/s/$sessionId/cart', params: { sessionId } });

  return (
    <>
      <Scanner
        state={state}
        video={<video ref={video} muted playsInline />}
        hint={
          catalogue === undefined
            ? en.scan.loadingProducts
            : camera === 'starting'
              ? en.scan.starting
              : en.scan.point
        }
        offline={!visit.online}
        {...(torch === undefined ? {} : { torch })}
        onType={() => {
          setSheet({ kind: 'type' });
        }}
        {...(added === null
          ? {}
          : {
              toast: (
                <ScanToast
                  title={en.scan.added(added.product.name)}
                  detail={added.detail}
                  undoLabel={en.scan.undo}
                  onUndo={undo}
                />
              ),
            })}
        copy={
          camera === 'no-reader'
            ? {
                ...en.scan,
                noCameraTitle: en.scan.noReaderTitle,
                noCameraBody: en.scan.noReaderBody,
              }
            : en.scan
        }
      />
      <CartFooter
        visit={visit}
        secondary={{ glyph: 'cart', label: en.cart.open, onClick: toCart }}
        onSummary={toCart}
      />
      <StoreTour
        ready={catalogue !== undefined && camera !== 'starting'}
        storeName={session.branch.storeName}
        onOpenChange={setTouring}
      />
      <ScanSheets
        sheet={sheet}
        storeName={session.branch.storeName}
        onClose={() => {
          setSheet(null);
          resetGate();
        }}
        onTyped={(digits) => handle(digits, undefined, performance.now(), true)}
      />
    </>
  );
}

function ScanScreen({ session }: { session: ShoppingSession }) {
  const visit = useVisit(session);
  const [asked, setAsked] = useState(explained);
  const { branch } = session;

  if (visit.cart.problem === 'timed_out')
    return <TimedOut session={session} itemCount={savedItems(visit.cart.lines)} />;

  let body;
  if (visit.cart.problem === 'switched_off')
    body = (
      <main className="flex flex-1 flex-col justify-center">
        <State art="off" title={en.cart.offTitle} body={en.cart.offBody} />
      </main>
    );
  else if (visit.catalogue === undefined && visit.catalogueError !== null)
    body = (
      <main className="flex flex-1 flex-col justify-center">
        <State
          art="error"
          title={en.scan.catalogueFailed}
          body={en.scan.catalogueFailedBody}
          action={{ label: en.common.tryAgain, icon: 'refresh', onClick: visit.retryCatalogue }}
        />
      </main>
    );
  else if (!asked)
    body = (
      <CameraAsk
        onAllow={() => {
          try {
            localStorage.setItem(EXPLAINED, '1');
          } catch {
            // ignore: the explanation shows again next time
          }
          setAsked(true);
        }}
      />
    );
  else body = <ScanView visit={visit} catalogue={visit.catalogue} />;

  return (
    <StoreFrame
      brand={branch.brand}
      branchName={branch.branchName}
      footer={false}
      help={{
        screen: 'scan',
        store: {
          branchId: branch.branchId,
          storeName: branch.storeName,
          branchName: branch.branchName,
        },
      }}
    >
      {body}
    </StoreFrame>
  );
}

function Scan() {
  const session = useStoreSession();
  if (session === null) return <Navigate to="/" replace />;
  return <ScanScreen session={session} />;
}

export const Route = createFileRoute('/s/$sessionId/scan')({ component: Scan });
