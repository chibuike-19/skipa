// The editor's live preview (BR-02): the shopper app's own components (StoreHeader, ProductRow,
// CartBar, PayMethod, ReceiptCard) in a phone frame, wearing the draft's brand slots. Pay keeps
// Skipa's look below the store's header (Q05, BR-06) and the exit QR is never branded. Sample
// items only; nothing here can be tapped.
import { addKobo, formatNaira, kobo, multiplyKobo } from '@skipa/domain/money';
import {
  BrandScope,
  Button,
  CartBar,
  Icon,
  PayMethod,
  ProductRow,
  ReceiptCard,
  Segmented,
  StoreHeader,
  Wordmark,
  type BrandColours,
  type Glyph,
} from '@skipa/ui';
import { useState } from 'react';

import { en } from '../../i18n/en.ts';

const p = en.branding.preview;

export type PreviewScreen = 'checkIn' | 'cart' | 'payment' | 'receipt';
const SCREENS: readonly PreviewScreen[] = ['checkIn', 'cart', 'payment', 'receipt'];
const STEP_GLYPHS: readonly Glyph[] = ['scan', 'card', 'receipt'];

export interface PreviewContent {
  displayName: string;
  logoWideUrl: string | null;
  coverUrl: string | null;
  welcomeMessage: string;
  receiptHeader: string;
  receiptFooter: string;
  branchName: string;
}

const noop = () => undefined;

function Footer() {
  return (
    <footer className="t-caption flex items-center justify-center gap-[6px] py-3 text-muted">
      {p.poweredBy} <Wordmark height={14} />
    </footer>
  );
}

function CheckIn({ content }: { content: PreviewContent }) {
  return (
    <>
      {content.coverUrl === null ? (
        <div aria-hidden className="h-[120px] flex-none bg-brand-primary-subtle" />
      ) : (
        <img
          src={content.coverUrl}
          alt=""
          className="block h-[120px] w-full flex-none object-cover"
        />
      )}
      <div className="flex flex-1 flex-col gap-4 p-4">
        <h2 className="t-h1 m-0">
          {content.welcomeMessage === '' ? p.welcome(content.displayName) : content.welcomeMessage}
        </h2>
        <ol className="m-0 flex list-none flex-col gap-[10px] p-0">
          {p.steps.map((st, i) => (
            <li key={st.title} className="flex items-center gap-3">
              <span className="flex size-[40px] flex-none items-center justify-center rounded-full bg-brand-primary-subtle text-brand-primary-text">
                <Icon glyph={STEP_GLYPHS[i] ?? 'scan'} size={20} />
              </span>
              <span className="t-body">
                <b>{st.title}</b> {st.body}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="px-4 pb-2">
        <Button size="lg" full label={p.startShopping} iconRight="arrow-right" tabIndex={-1} />
      </div>
      <Footer />
    </>
  );
}

const items = p.items.map((i) => ({ ...i, total: multiplyKobo(kobo(i.unitKobo), i.quantity) }));
const total = addKobo(...items.map((i) => i.total));
const count = items.reduce((n, i) => n + i.quantity, 0);

function Cart() {
  return (
    <>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h2 className="t-h2 m-0">{p.cartTitle}</h2>
        {items.map((i) => (
          <ProductRow
            key={i.name}
            name={i.name}
            unit={formatNaira(kobo(i.unitKobo))}
            total={formatNaira(i.total)}
            quantity={i.quantity}
            onQuantity={noop}
            copy={p.product}
          />
        ))}
      </div>
      <CartBar
        countLabel={p.count(count)}
        total={formatNaira(total)}
        payLabel={p.pay(formatNaira(total))}
        checkingLabel={p.checking}
        onPay={noop}
        secondary={{ glyph: 'scan', label: p.scan, onClick: noop }}
        footer={
          <span className="flex items-center justify-center gap-[6px]">
            {p.poweredBy} <Wordmark height={14} />
          </span>
        }
      />
    </>
  );
}

function Payment() {
  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <PayMethod
        value="card"
        onChange={noop}
        legend={p.howToPay}
        note={p.payNote}
        options={[
          { value: 'card', ...p.card },
          { value: 'bank_transfer', ...p.transfer },
          { value: 'ussd', ...p.ussd },
        ]}
      />
      <div className="mt-auto">
        <Button variant="pay" size="lg" full label={p.pay(formatNaira(total))} tabIndex={-1} />
      </div>
    </div>
  );
}

function Receipt({ content }: { content: PreviewContent }) {
  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      {content.receiptHeader !== '' && (
        <p className="t-body m-0 text-center font-semibold">{content.receiptHeader}</p>
      )}
      <ReceiptCard
        state="valid"
        band={p.receiptBand}
        bandRight={p.receiptUntil}
        receiptNumber="LK-04822"
        qrPayload="skipa-preview"
        qrLabel={p.receiptQr}
        instruction={p.receiptShow}
        rows={items.map((i) => ({
          label: `${String(i.quantity)} × ${i.name}`,
          value: formatNaira(i.total),
        }))}
        totalLabel={p.total}
        total={formatNaira(total)}
      />
      {content.receiptFooter !== '' && (
        <p className="t-caption m-0 text-center text-secondary">{content.receiptFooter}</p>
      )}
      <Footer />
    </div>
  );
}

export function BrandPreview({
  colours,
  content,
  note,
}: {
  colours: BrandColours;
  content: PreviewContent;
  note: string;
}) {
  const [screen, setScreen] = useState<PreviewScreen>('checkIn');
  const name = p[screen];
  return (
    <aside className="flex flex-col items-center gap-3">
      <Segmented
        label={p.tabs}
        items={SCREENS.map((s) => ({ value: s, label: p[s] }))}
        value={screen}
        onValueChange={(v) => {
          setScreen(v as PreviewScreen);
        }}
      />
      {/* A picture of the shopper's screen: inert, so nothing in it takes focus or clicks. */}
      <figure
        aria-label={p.label(name)}
        className="relative m-0 h-[640px] w-[288px] overflow-hidden rounded-[28px] shadow-4 ring-8 ring-(--ink)"
      >
        <div inert className="h-[800px] w-[360px] origin-top-left scale-[0.8]">
          <BrandScope brand={colours} className="flex h-full flex-col overflow-hidden bg-page">
            <StoreHeader
              storeName={content.displayName}
              logoUrl={content.logoWideUrl}
              variant={screen === 'payment' ? 'pay' : 'brand'}
              branch={content.branchName}
            />
            {screen === 'checkIn' && <CheckIn content={content} />}
            {screen === 'cart' && <Cart />}
            {screen === 'payment' && <Payment />}
            {screen === 'receipt' && <Receipt content={content} />}
          </BrandScope>
        </div>
      </figure>
      <span className="t-d-caption text-center text-muted">{note}</span>
    </aside>
  );
}
