import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Avatar, AVATARS } from './Brand.tsx';
import { BrandScope } from './BrandScope.tsx';
import { Button } from './Button.tsx';
import { CartBar } from './CartBar.tsx';
import { ExitQr } from './ExitQr.tsx';
import { ExitResult } from './ExitResult.tsx';
import { ExitScanner } from './ExitScanner.tsx';
import { TopBar } from './DashNav.tsx';
import { applyKey, ExitChecklist, Keypad, WeightEntry } from './ExitTools.tsx';
import { FullScreen } from './FullScreen.tsx';
import { ChatBubble, QuestionChips } from './Help.tsx';
import { PayMethod } from './PayMethod.tsx';
import { PayStatus } from './PayStatus.tsx';
import { Stepper } from './Control.tsx';
import { OtpField, TextField } from './Field.tsx';
import { GLYPHS } from './Icon.tsx';
import { HOLD_MS, HoldButton } from './Overlay.tsx';
import { ProductRow } from './ProductRow.tsx';
import { Scanner } from './Scanner.tsx';
import { StarRating } from './StarRating.tsx';
import { Sheet } from './Sheet.tsx';
import { STATUSES, StatusChip, type Status } from './StatusChip.tsx';

describe('Icon', () => {
  it('has the 63 glyphs of the canvas Icon source', () => {
    expect(Object.keys(GLYPHS)).toHaveLength(63);
  });
});

describe('Button', () => {
  it('locks while loading: disabled, aria-busy, loading label, no click (PY-01)', async () => {
    const onClick = vi.fn();
    render(<Button variant="pay" label="Pay ₦31,300" loading onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Opening Paystack…' });
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('icon-only buttons have an accessible name', () => {
    render(<Button icon="scan" iconOnly label="Scan another item" />);
    expect(screen.getByRole('button', { name: 'Scan another item' })).toBeTruthy();
  });

  it('pay never uses the brand slots (BR-06)', () => {
    render(<Button variant="pay" label="Pay" />);
    expect(screen.getByRole('button').className).not.toMatch(/brand/);
  });
});

describe('StatusChip', () => {
  it.each(Object.keys(STATUSES) as Status[])(
    '%s shows a word and an icon or pulse, never colour alone',
    (status) => {
      const { container } = render(<StatusChip status={status} />);
      expect(container.textContent).toBe(STATUSES[status][2]);
      expect(container.querySelector('svg, .sk-pulse')).not.toBeNull();
      expect(container.innerHTML).not.toMatch(/brand/);
    },
  );
});

describe('Field', () => {
  it('links the error to the input and announces it (brief §13)', () => {
    render(
      <TextField
        kind="phone"
        label="Phone number"
        error="Enter a Nigerian mobile number, like 803 123 4567."
      />,
    );
    const input = screen.getByLabelText('Phone number');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    const msg = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(msg?.textContent).toContain('Enter a Nigerian mobile number');
    expect(msg?.getAttribute('aria-live')).toBe('polite');
  });

  it('OTP: numeric, one-time-code, a pasted code fills every box and completes', () => {
    const onComplete = vi.fn();
    function Harness() {
      const [v, setV] = useState('');
      return (
        <OtpField
          label="Enter the 6-digit code"
          value={v}
          onChange={setV}
          onComplete={onComplete}
        />
      );
    }
    render(<Harness />);
    const first = screen.getByLabelText('Digit 1');
    expect(first.getAttribute('autocomplete')).toBe('one-time-code');
    expect(first.getAttribute('inputmode')).toBe('numeric');
    fireEvent.paste(first, { clipboardData: { getData: () => '482 913' } });
    expect(onComplete).toHaveBeenCalledWith('482913');
    expect(screen.getByLabelText<HTMLInputElement>('Digit 6').value).toBe('3');
  });
});

describe('Stepper', () => {
  it('at quantity 1 the minus button becomes "Remove item"', () => {
    render(<Stepper value={1} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Remove item' })).toBeTruthy();
  });

  it('at the cart limit the plus button is disabled', () => {
    render(<Stepper value={3} onChange={vi.fn()} atMax />);
    expect(screen.getByRole('button', { name: 'Add one more' })).toHaveProperty('disabled', true);
  });
});

describe('Sheet', () => {
  it('moves focus into the sheet and closes on Escape (NF-30)', async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet
        open
        onOpenChange={onOpenChange}
        glyph="info"
        tone="info"
        title="Not sold through Skipa here yet"
        body="Please pay for it at the till."
        primary={{ label: 'OK, keep scanning', onClick: vi.fn() }}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Not sold through Skipa here yet' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('HoldButton (SD-03)', () => {
  it('confirms only after a 1.5 s hold; releasing early cancels', () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <HoldButton label="Hold to switch off" holdingLabel="Keep holding…" onConfirm={onConfirm} />,
    );
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button);
    act(() => {
      vi.advanceTimersByTime(HOLD_MS - 100);
    });
    fireEvent.pointerUp(button);
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.keyDown(button, { key: 'Enter' });
    expect(button.textContent).toContain('Keep holding…');
    act(() => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(onConfirm).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

describe('Avatar', () => {
  it.each(Object.keys(AVATARS) as (keyof typeof AVATARS)[])(
    '%s has its character name as the accessible name',
    (id) => {
      render(<Avatar avatar={id} />);
      expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
        `Avatar: ${AVATARS[id].name} the ${AVATARS[id].what}`,
      );
    },
  );
});

describe('BrandScope (brief §9)', () => {
  const adunni = {
    primary: '#7A1F4A',
    primaryHover: '#691B40',
    primaryPressed: '#581635',
    onPrimary: '#FFFFFF',
    primaryText: '#7A1F4A',
    primarySubtle: '#F2E9ED',
    accent: '#F2B705',
    onAccent: '#23190F',
    accentSubtle: '#FEF8E6',
  };

  it('sets the nine brand slots from BrandTokens on one container', () => {
    const { container } = render(<BrandScope brand={adunni}>x</BrandScope>);
    const scope = container.firstElementChild as HTMLElement;
    expect(scope.dataset.brand).toBe('store');
    expect(scope.style.getPropertyValue('--color-brand-primary')).toBe('#7A1F4A');
    expect(scope.style.getPropertyValue('--color-brand-accent-subtle')).toBe('#FEF8E6');
  });

  it('keeps sheets inside the brand scope (portals would otherwise lose the store colours)', () => {
    render(
      <BrandScope brand={adunni}>
        <Sheet
          open
          onOpenChange={vi.fn()}
          glyph="tag"
          title="A price changed"
          body="Check the new total."
          primary={{ label: 'Pay ₦31,800', onClick: vi.fn() }}
        />
      </BrandScope>,
    );
    expect(screen.getByRole('dialog').closest('[data-brand]')?.getAttribute('data-brand')).toBe(
      'store',
    );
  });
});

describe('CartBar (SH-F03)', () => {
  const bar = (state: Parameters<typeof CartBar>[0]['state'], onPay = vi.fn()) => {
    render(
      <CartBar
        state={state}
        countLabel="2 items"
        total="₦1,900"
        payLabel="Pay ₦1,900"
        checkingLabel="Checking prices…"
        onPay={onPay}
        secondary={{ glyph: 'scan', label: 'Scan another item', onClick: vi.fn() }}
        notice="Notice"
      />,
    );
    return onPay;
  };

  it.each(['empty', 'limit', 'offline', 'off'] as const)('Pay is off when %s', (state) => {
    bar(state);
    expect(screen.getByRole('button', { name: 'Pay ₦1,900' })).toHaveProperty('disabled', true);
  });

  it('locks Pay while prices are checked (PY-01)', async () => {
    const onPay = bar('checking');
    const pay = screen.getByRole('button', { name: 'Checking prices…' });
    await userEvent.click(pay);
    expect(onPay).not.toHaveBeenCalled();
  });

  it('shows the limit as an alert', () => {
    bar('limit');
    expect(screen.getByRole('alert').textContent).toBe('Notice');
  });
});

describe('ProductRow', () => {
  const copy = {
    each: (u: string) => `${u} each`,
    removed: (n: string) => `${n} removed`,
    undo: 'Undo',
    remove: 'Remove',
    quantity: (n: string) => `Quantity of ${n}`,
    removeItem: 'Remove item',
    oneFewer: 'One fewer',
    oneMore: 'Add one more',
  };

  it('price changed: new total, old one struck through, the change named', () => {
    render(
      <ProductRow
        state="price-changed"
        name="Vegetable oil 1 L"
        unit="₦3,450"
        total="₦6,900"
        oldTotal="₦6,400"
        note="Price went up ₦250"
        quantity={2}
        onQuantity={vi.fn()}
        copy={copy}
      />,
    );
    expect(screen.getByText('₦6,400').tagName).toBe('S');
    expect(screen.getByText('Price went up ₦250')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Quantity of Vegetable oil 1 L' })).toBeTruthy();
  });

  it('paused: no stepper, Remove instead; removed: Undo', async () => {
    const onRemove = vi.fn();
    const onUndo = vi.fn();
    const { rerender } = render(
      <ProductRow
        state="paused"
        name="Groundnut paste"
        unit="₦2,100"
        total="₦2,100"
        quantity={1}
        onQuantity={vi.fn()}
        onRemove={onRemove}
        copy={copy}
      />,
    );
    expect(screen.queryByRole('group')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledOnce();
    rerender(
      <ProductRow
        state="removed"
        name="Groundnut paste"
        unit=""
        total=""
        quantity={0}
        onQuantity={vi.fn()}
        onUndo={onUndo}
        copy={copy}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('Groundnut paste removed');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
  });
});

describe('Scanner', () => {
  const copy = {
    label: 'Barcode scanner',
    offline: 'No connection.',
    torchOn: 'Turn on torch',
    torchOff: 'Turn off torch',
    typeBarcode: 'Type the barcode',
    deniedTitle: 'Your camera is off for this site',
    deniedBody: 'Allow camera access.',
    noCameraTitle: 'We can’t find a camera',
    noCameraBody: 'Type instead.',
    typeInstead: 'Type the barcode instead',
  };

  it('denied camera: explains and offers typing (SCAN-001)', async () => {
    const onType = vi.fn();
    render(<Scanner state="denied" onType={onType} copy={copy} />);
    expect(screen.getByRole('heading', { name: 'Your camera is off for this site' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Type the barcode instead' }));
    expect(onType).toHaveBeenCalledOnce();
  });

  it('torch button says what it will do and reports its state', async () => {
    const onToggle = vi.fn();
    render(
      <Scanner
        state="ready"
        offline
        torch={{ on: false, onToggle }}
        onType={vi.fn()}
        copy={copy}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('No connection.');
    const torch = screen.getByRole('button', { name: 'Turn on torch' });
    expect(torch.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(torch);
    expect(onToggle).toHaveBeenCalledOnce();
  });
});

describe('PayMethod (SH-17, PY-11)', () => {
  it('a channel off at the store is shown but cannot be chosen', async () => {
    const onChange = vi.fn();
    render(
      <PayMethod
        value="card"
        onChange={onChange}
        legend="How do you want to pay?"
        note="Paid securely through Paystack."
        options={[
          { value: 'card', title: 'Card', description: 'Verve, Visa or Mastercard' },
          {
            value: 'ussd',
            title: 'USSD',
            description: 'Not available at this store',
            disabled: true,
          },
        ]}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'How do you want to pay?' })).toBeTruthy();
    const ussd = screen.getByRole('radio', { name: /USSD/ });
    expect(ussd).toHaveProperty('disabled', true);
    await userEvent.click(ussd);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Card/ }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('PayStatus', () => {
  it('announces the state and keeps the "don’t pay again" note while confirming', () => {
    render(
      <PayStatus
        state="pending"
        chip="Confirming"
        title="Confirming your payment"
        amount="₦31,300"
        body="Keep this screen open."
        dontPayAgain="Please don’t pay again."
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Confirming your payment' }).closest('[aria-live]'),
    ).not.toBeNull();
    expect(screen.getByRole('note').textContent).toBe('Please don’t pay again.');
    // Never in a store's brand (BR-06).
    expect(screen.getByRole('note').closest('[data-brand]')?.getAttribute('data-brand')).toBe(
      'skipa',
    );
  });
});

describe('ExitQr (NF-10)', () => {
  it('draws the payload as a scannable matrix with an accessible name', () => {
    render(<ExitQr value="v1.k1.payload" label="Exit code for receipt LK-04822" />);
    const img = screen.getByRole('img', { name: 'Exit code for receipt LK-04822' });
    const path = img.querySelector('path');
    expect(path?.getAttribute('d')?.length ?? 0).toBeGreaterThan(500);
  });
});

describe('StarRating (SH-24)', () => {
  it('is a radio group of five named stars', async () => {
    const onChange = vi.fn();
    render(
      <StarRating
        value={null}
        onChange={onChange}
        legend="How was your visit?"
        words={['Poor', 'Not great', 'OK', 'Good', 'Excellent']}
        caption="Tap a star"
        starLabel={(n, w) => `${String(n)} of 5, ${w}`}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'How was your visit?' })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    await userEvent.click(screen.getByRole('radio', { name: '4 of 5, Good' }));
    expect(onChange).toHaveBeenCalledWith(4);
  });
});

describe('Help chat', () => {
  it('names who answered, and chips ask their question', async () => {
    const onAsk = vi.fn();
    render(
      <>
        <ChatBubble from="them" who="Skipa help" bot status="Order SKP-LK-04822 · Confirming">
          Please don’t pay again.
        </ChatBubble>
        <QuestionChips label="Other questions" questions={['How do I pay?']} onAsk={onAsk} />
      </>,
    );
    expect(screen.getByText('Skipa help')).toBeTruthy();
    // The mark beside "Skipa help" is decorative: no unnamed image (axe svg-img-alt).
    expect(document.querySelector('svg[role="img"][aria-label=""]')).toBeNull();
    expect(screen.getByText('Order SKP-LK-04822 · Confirming')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'How do I pay?' }));
    expect(onAsk).toHaveBeenCalledWith('How do I pay?');
  });
});

describe('FullScreen', () => {
  it('is a named dialog that closes on Escape and from Close', async () => {
    const onOpenChange = vi.fn();
    render(
      <FullScreen
        open
        onOpenChange={onOpenChange}
        title="Help"
        subtitle="Adunni Mart · on Cart"
        closeLabel="Close help"
      >
        <p>Body</p>
      </FullScreen>,
    );
    expect(screen.getByRole('dialog', { name: 'Help' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await userEvent.click(screen.getByRole('button', { name: 'Close help' }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });
});

describe('ExitResult (EX-02, EX-03, 6.2)', () => {
  it('announces the result with a word and a reason, flagged lines first', () => {
    render(
      <ExitResult
        kind="flagged"
        tag="Flagged"
        title="Check 1 item"
        detail="Tick the flagged items, then glance over the rest."
        facts={['3 items', 'Paid 14:36']}
        reference="LK-04812"
        listTitle="All items on this receipt"
        listSummary="1 flagged · 2 lines"
        items={[
          { name: 'Parboiled rice 5 kg', quantity: 2, total: '₦19,600' },
          {
            name: 'Baby formula 900 g',
            quantity: 1,
            flagReason: 'Extra-checks category: Baby care',
            total: '₦18,500',
          },
        ]}
        action={{ label: 'Start check', onClick: () => undefined }}
      />,
    );
    // Colour is never the only signal: the band is a live region with the word and the reason.
    const band = screen.getByRole('status');
    expect(band.getAttribute('aria-live')).toBe('assertive');
    expect(band.textContent).toContain('Check 1 item');
    expect(band.textContent).toContain('Tick the flagged items');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('Baby formula 900 g');
    expect(rows[0]).toContain('Extra-checks category: Baby care');
    expect(rows[0]).toContain('₦18,500');
    expect(rows[1]).toContain('₦19,600');
    expect(screen.getByRole('button', { name: 'Start check' })).toBeTruthy();
  });

  it('never animates: no transition or animation classes on the result', () => {
    const { container } = render(
      <ExitResult
        kind="mismatch"
        tag="Mismatch recorded"
        title="Mismatch"
        detail="Send the shopper to a till. Manager alerted."
        listTitle="All items on this receipt"
        listSummary="2 lines"
        items={[]}
      />,
    );
    expect(container.innerHTML).not.toMatch(/\b(transition|animate-)/);
  });
});

describe('ExitChecklist (6.4)', () => {
  it('ticks lines as real checkboxes; All match stays locked while one is unticked', async () => {
    function Harness() {
      const [ticked, setTicked] = useState<Set<string>>(new Set());
      const lines = [
        { id: 'a', name: 'Red wine 75 cl', detail: 'Alcoholic drinks', quantity: 1 },
        { id: 'b', name: 'Hair dryer 1800 W', detail: 'Over ₦25,000', quantity: 1 },
      ].map((l) => ({ ...l, checked: ticked.has(l.id) }));
      return (
        <ExitChecklist
          title="Check these items"
          lines={lines}
          onToggle={(id, on) => {
            setTicked((t) => {
              const next = new Set(t);
              if (on) next.add(id);
              else next.delete(id);
              return next;
            });
          }}
          mismatchLabel="Mismatch"
          matchLabel="All match"
          onMismatch={() => undefined}
          onMatch={() => undefined}
          matchLocked={lines.some((l) => !l.checked)}
          note="All match unlocks when every flagged item is ticked."
        />
      );
    }
    render(<Harness />);
    const match = screen.getByRole('button', { name: 'All match' });
    expect((match as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: /Red wine/ }));
    expect((match as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: /Hair dryer/ }));
    expect((match as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Weight keypad (EX-04, EX-05)', () => {
  it('builds a reading: one point, two decimals, three whole digits, delete', () => {
    const typed = (keys: string[]) =>
      keys.reduce((v, k) => applyKey(v, k as Parameters<typeof applyKey>[1]), '');
    expect(typed(['9', '.', '5', '1'])).toBe('9.51');
    expect(typed(['9', '.', '5', '1', '7'])).toBe('9.51');
    expect(typed(['.', '5'])).toBe('0.5');
    expect(typed(['0', '7'])).toBe('7');
    expect(typed(['1', '2', '3', '4'])).toBe('123');
    expect(typed(['9', '.', '.', '5'])).toBe('9.5');
    expect(typed(['9', '.', '5', 'del'])).toBe('9.');
  });

  it('keys are named buttons and the reading is a labelled input', async () => {
    const onKey = vi.fn();
    render(
      <>
        <WeightEntry
          label="Weight on the scale in kilograms"
          value="9.5"
          onChange={() => undefined}
          unit="kg"
        />
        <Keypad onKey={onKey} labels={{ delete: 'Delete', decimal: 'Decimal point' }} />
      </>,
    );
    expect(screen.getByLabelText<HTMLInputElement>('Weight on the scale in kilograms').value).toBe(
      '9.5',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Decimal point' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: '7' }));
    expect(onKey.mock.calls).toEqual([['.'], ['del'], ['7']]);
  });
});

describe('ExitScanner (EX-01)', () => {
  const copy = {
    label: 'Receipt scanner',
    title: 'Scan the receipt QR',
    hint: 'On the shopper’s phone or printed receipt',
    checking: 'Checking receipt…',
    typeNumber: 'Type receipt number',
    torchOn: 'Turn torch on',
    torchOff: 'Turn torch off',
    deniedTitle: 'Camera is off',
    deniedBody: 'Allow the camera, or type the receipt number.',
    noCameraTitle: 'No camera',
    noCameraBody: 'Type the receipt number instead.',
  };

  it('says it is checking while the API answers, and always offers typing', () => {
    render(<ExitScanner state="checking" onType={() => undefined} copy={copy} />);
    expect(screen.getByRole('status').textContent).toBe('Checking receipt…');
    expect(screen.getByRole('button', { name: 'Type receipt number' })).toBeTruthy();
  });

  it('without a camera it explains and still offers typing', () => {
    render(<ExitScanner state="denied" onType={() => undefined} copy={copy} />);
    expect(screen.getByRole('heading', { name: 'Camera is off' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type receipt number' })).toBeTruthy();
  });
});

describe('exit components are never branded (BR-06)', () => {
  it('stay in the Skipa brand inside a store brand scope', () => {
    const { container } = render(
      <BrandScope brand="adunni">
        <ExitChecklist
          title="Check these items"
          lines={[]}
          onToggle={() => undefined}
          mismatchLabel="Mismatch"
          matchLabel="All match"
          onMismatch={() => undefined}
          onMatch={() => undefined}
          matchLocked
          note=""
        />
      </BrandScope>,
    );
    const button = screen.getByRole('button', { name: 'Mismatch' });
    expect(button.closest('[data-brand]')?.getAttribute('data-brand')).toBe('skipa');
    expect(container.querySelector('[data-brand="adunni"]')).not.toBeNull();
  });
});

describe('TopBar (DashNav, SD-22)', () => {
  const base = {
    alerts: { count: 2, label: 'Notifications, 2 need action', onOpen: () => undefined },
  };

  it('one branch is a plain label; several open a radio menu named by its trigger', async () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <TopBar
        {...base}
        branch={{ name: 'Lekki Phase 1', label: 'Choose branch' }}
        user={{ name: 'Bisi Kalu', role: 'Store manager' }}
      />,
    );
    expect(screen.getByText('Lekki Phase 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lekki Phase 1/ })).toBeNull();
    rerender(
      <TopBar
        {...base}
        branch={{
          name: 'All branches',
          label: 'Choose branch',
          options: [
            { id: 'all', name: 'All branches' },
            { id: 'ik', name: 'Ikeja GRA' },
          ],
          selectedId: 'all',
          onSelect,
        }}
        user={{ name: 'Femi Ogunleye', role: 'Head office admin' }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Choose branch, All branches' }));
    const menu = await screen.findByRole('menu', { name: 'Choose branch, All branches' });
    expect(
      screen.getByRole('menuitemradio', { name: 'All branches' }).getAttribute('aria-checked'),
    ).toBe('true');
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Ikeja GRA' }));
    expect(onSelect).toHaveBeenCalledWith('ik');
    expect(menu.isConnected).toBe(false);
  });

  it('the name menu lists its actions; Escape closes it and focus returns', async () => {
    const signOut = vi.fn();
    render(
      <TopBar
        {...base}
        branch={{ name: 'Lekki Phase 1', label: 'Choose branch' }}
        user={{
          name: 'Bisi Kalu',
          role: 'Store manager',
          menuHint: 'account menu',
          menu: [{ label: 'Sign out', glyph: 'power', onSelect: signOut }],
        }}
      />,
    );
    // The visible name and role are the label, then the hint (axe label-content-name-mismatch).
    const trigger = screen.getByRole('button', {
      name: /^Bisi Kalu Store manager\s*, account menu$/,
    });
    await userEvent.click(trigger);
    await screen.findByRole('menu');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledOnce();
  });
});
