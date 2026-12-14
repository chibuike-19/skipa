// TEMPORARY, never in production: "Add a test product" (lead, 14 Dec 2026; docs/progress/backend.md).
// Built for a phone: scan, fill in three fields, save, and the camera is ready for the next one. The
// category stays; what was added in this sitting is listed, and tapping one corrects it.
// To remove: delete features/staging, routes/test-products.tsx, i18n/staging.ts, the nav line,
// testProducts.test.tsx, VITE_STAGING_TOOLS, and the mocks' stagingProducts.ts.
import { asBarcodeFormat, BARCODE_FORMATS } from '@skipa/scan/barcode';
import { useScanner } from '@skipa/scan/use-scanner';
import { Feedback, Icon, Scanner, type ScannerState } from '@skipa/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { staging } from '../../i18n/staging.ts';
import { naira } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';
import { TestProductForm } from './TestProductForm.tsx';
import { toBarcode, type SavedProduct } from './testProducts.ts';

/** Back at the camera, the product just handled is often still in view: don't reopen it. */
const STILL_IN_VIEW_MS = 2_000;

interface Filling {
  barcode: string;
  saved: SavedProduct | null;
}

function savedNote(readiness: SavedProduct['product']['readiness']): string {
  if (readiness === 'ready') return staging.saved.ready;
  if (readiness === 'category_off') return staging.saved.categoryOff;
  if (readiness === 'till_only') return staging.saved.tillOnly;
  return staging.saved.other;
}

export function TestProductsPage() {
  const staff = useStaff();
  const router = useRouter();
  const [filling, setFilling] = useState<Filling | null>(null);
  const [added, setAdded] = useState<SavedProduct[]>([]);
  const [last, setLast] = useState<SavedProduct | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const handled = useRef({ barcode: '', until: 0 });
  const title = useRef<HTMLHeadingElement>(null);

  // Session ended: the route's guard sends them to sign in and back here.
  useEffect(() => {
    if (staff === null) void router.invalidate();
  }, [staff, router]);

  const open = (barcode: string) => {
    setLast(null);
    setFilling({ barcode, saved: added.find((x) => x.input.barcode === barcode) ?? null });
  };
  const backToCamera = (barcode: string) => {
    handled.current = { barcode, until: performance.now() + STILL_IN_VIEW_MS };
    setFilling(null);
    title.current?.focus();
  };

  const { video, camera, torch, reading } = useScanner({
    formats: BARCODE_FORMATS,
    enabled: true,
    paused: filling !== null,
    onCode: (code, format) => {
      const barcode = toBarcode(code, asBarcodeFormat(format));
      if (barcode === null) return;
      if (barcode === handled.current.barcode && performance.now() < handled.current.until) return;
      if ('vibrate' in navigator) navigator.vibrate(30);
      open(barcode);
    },
  });
  const state: ScannerState =
    camera === 'no-reader' ? 'none' : camera !== 'ready' ? camera : reading ? 'reading' : 'ready';

  return (
    <div className="sk flex h-dvh justify-center bg-page font-ui text-primary">
      <div className="flex w-full max-w-[520px] flex-col">
        <header className="flex items-center gap-2 border-b border-subtle bg-surface px-2 py-2">
          <Link
            to="/live"
            aria-label={staging.back}
            className="flex size-[48px] flex-none items-center justify-center rounded-full text-primary outline-none focus-visible:shadow-focus"
          >
            <Icon glyph="arrow-left" size={24} />
          </Link>
          <h1 ref={title} tabIndex={-1} className="t-h3 m-0 flex-1 outline-none">
            {staging.title}
          </h1>
          <span className="t-caption mr-2 rounded-pill border border-status-warning bg-status-warning-bg px-3 py-1 font-semibold whitespace-nowrap text-status-warning-text">
            {staging.chip}
          </span>
        </header>

        {/* The camera stays on under the form, so the next scan starts at once. */}
        <div className="relative min-h-0 flex-1">
          <main inert={filling !== null} className="flex h-full flex-col">
            <div className="flex h-[380px] flex-none flex-col">
              <Scanner
                state={state}
                video={<video ref={video} muted playsInline />}
                hint={camera === 'starting' ? staging.scanner.starting : staging.scanner.point}
                {...(torch === undefined ? {} : { torch })}
                onType={() => {
                  open('');
                }}
                copy={staging.scanner}
              />
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
              {last !== null ? (
                <Feedback
                  kind="alert"
                  tone={last.product.readiness === 'ready' ? 'success' : 'warning'}
                  title={staging.saved.title(last.input.name, naira(last.input.priceKobo))}
                  body={savedNote(last.product.readiness)}
                />
              ) : (
                added.length === 0 && <p className="t-body m-0 text-secondary">{staging.intro}</p>
              )}
              {added.length > 0 && (
                <section aria-labelledby="added-title" className="flex flex-col gap-2">
                  <h2 id="added-title" className="t-label m-0">
                    {staging.list.title(added.length)}
                  </h2>
                  <p className="t-caption m-0 text-muted">{staging.list.hint}</p>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {added.map((x) => (
                      <li key={x.input.barcode}>
                        <button
                          type="button"
                          onClick={() => {
                            open(x.input.barcode);
                          }}
                          className="flex min-h-[56px] w-full cursor-pointer items-center gap-3 rounded-md border border-subtle bg-surface px-4 py-2 text-left text-primary outline-none focus-visible:shadow-focus"
                        >
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="t-body-strong">{x.input.name}</span>
                            <span className="t-caption text-muted">{x.input.barcode}</span>
                          </span>
                          <span className="t-money-sm">{naira(x.input.priceKobo)}</span>
                          <Icon glyph="edit" size={20} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </main>

          {filling !== null && (
            <div className="absolute inset-0 z-10 overflow-y-auto bg-page">
              <TestProductForm
                barcode={filling.barcode}
                saved={filling.saved}
                categoryId={categoryId}
                onCancel={() => {
                  backToCamera(filling.barcode);
                }}
                onSaved={(saved) => {
                  setCategoryId(saved.input.categoryId);
                  setAdded((all) => [
                    saved,
                    ...all.filter((x) => x.input.barcode !== saved.input.barcode),
                  ]);
                  setLast(saved);
                  backToCamera(saved.input.barcode);
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
