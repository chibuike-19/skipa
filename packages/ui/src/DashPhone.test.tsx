// The dashboards' phone pieces: the menu button and the navigation it opens (DashNav), and tables
// whose rows become cards (dashboard-phone.css reads these attributes).
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { NavDrawer, TopBar } from './DashNav.tsx';
import { Table } from './Table.tsx';

function Frame() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <NavDrawer
        open={open}
        onOpenChange={setOpen}
        label="Store dashboard"
        product="for Adunni Mart"
        items={[
          { label: 'Live view', glyph: 'live', href: '#live' },
          { label: 'Receipts', glyph: 'receipt', href: '#receipts' },
        ]}
        currentHref="#live"
      />
      <TopBar
        nav={{
          label: 'Open the menu',
          onOpen: () => {
            setOpen(true);
          },
        }}
        branch={{ name: 'Lekki Phase 1', label: 'Choose branch' }}
        alerts={{ count: 0, label: 'Notifications', onOpen: () => undefined }}
        user={{ name: 'Bisi Kalu', role: 'Store manager' }}
      />
    </>
  );
}

describe('NavDrawer', () => {
  it('opens from the top bar with the same links, and closes on a choice', async () => {
    render(<Frame />);
    expect(screen.queryByRole('navigation', { name: 'Store dashboard' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open the menu' }));
    const drawer = await screen.findByRole('dialog', { name: 'Store dashboard' });
    expect(
      within(drawer).getByRole('link', { name: 'Live view' }).getAttribute('aria-current'),
    ).toBe('page');
    await userEvent.click(within(drawer).getByRole('link', { name: 'Receipts' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('Escape closes it and focus goes back to the menu button', async () => {
    render(<Frame />);
    const button = screen.getByRole('button', { name: 'Open the menu' });
    await userEvent.click(button);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });
});

describe('Table on a phone', () => {
  it('names each value with its column, and says which is the title and which the buttons', () => {
    render(
      <Table
        caption="Receipts"
        rowKey={(r) => r.id}
        rows={[{ id: 'LK-04831', amount: '₦14,900' }]}
        columns={[
          { id: 'receipt', header: 'Receipt', cell: (r) => r.id },
          { id: 'amount', header: 'Amount', cell: (r) => r.amount },
          { id: 'actions', header: 'Actions', cell: () => <button type="button">Open</button> },
        ]}
      />,
    );
    // The roles are explicit: Safari drops them when a row is laid out as a card.
    expect(screen.getByRole('table', { name: 'Receipts' }).getAttribute('role')).toBe('table');
    const cells = screen.getAllByRole('cell');
    expect(cells.map((c) => [c.dataset.label, c.dataset.phone])).toEqual([
      ['Receipt', 'title'],
      ['Amount', 'line'],
      ['Actions', 'full'],
    ]);
  });
});
