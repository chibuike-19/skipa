// Branding against the MSW mocks (SD-Branding, P8; BR-01–09): head office edits the draft with a live
// preview, sees which colours can't be read and the suggested shade, saves, and publishes only a
// saved draft whose server contrast report passes (BR-04); uploads images (BR-05); restores an old
// version from the history (BR-03). Store managers see it read only.
import { darkenUntil, WHITE } from '@skipa/domain/contrast';
import { HEAD_OFFICE, resetState, STAFF } from '@skipa/mocks';
import { createMockServer } from '@skipa/mocks/node';
import { setScenario } from '@skipa/mocks/scenarios';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createQueryClient } from './api.ts';
import { createAppRouter } from './router.tsx';

const server = createMockServer();
const requests: { method: string; path: string; body: unknown; headers: Headers }[] = [];
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    const multipart = request.headers.get('content-type')?.startsWith('multipart/') === true;
    void request
      .clone()
      .text()
      .then((text) => {
        requests.push({
          method: request.method,
          path,
          headers: request.headers,
          body: text === '' || multipart ? text : (JSON.parse(text) as unknown),
        });
      });
  });
});
beforeEach(() => {
  requests.length = 0;
  setScenario('default');
  for (const id of [STAFF.store.id, HEAD_OFFICE.id])
    localStorage.setItem(`skipa.tour.dashboard.${id}`, 'completed');
});
afterEach(() => {
  cleanup();
  resetState();
  localStorage.clear();
});
afterAll(() => {
  server.close();
});

async function openBranding(email: string = HEAD_OFFICE.email) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: ['/'] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Work email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await screen.findByLabelText('Digit 1'), { target: { value: '482913' } });
  await screen.findByRole('heading', { name: 'Live view' });
  await router.navigate({ to: '/branding' });
  await screen.findByRole('heading', { name: 'Branding' });
  await screen.findByLabelText('Store display name');
  return router;
}

const sent = (method: string, suffix: string) =>
  requests.filter((r) => r.method === method && r.path.endsWith(suffix));
const publishButton = () => screen.getByRole('button', { name: 'Publish to both branches' });
const saveButton = () => screen.getByRole('button', { name: 'Save draft' });
const preview = () => screen.getByRole('figure', { name: /Live preview/ });

describe('draft and publish (P8)', () => {
  it('shows the draft against the live version and publishes it to both branches', async () => {
    await openBranding();
    expect(
      screen.getByText(
        'How the Skipa web app looks at Adunni Mart · screens and steps stay the same at every store',
      ),
    ).toBeTruthy();
    // Who saved the draft, and when (gap 48).
    expect(
      screen.getByText(
        'Draft · 2 changes since the version published on 9 Nov 2026 · edited by Femi, 10 min ago',
      ),
    ).toBeTruthy();
    // Saved images keep their file name and size after a reload (gap 49).
    expect(screen.getByText('adunni-square.svg · 9 KB · also the receipt mark')).toBeTruthy();
    expect(
      screen.getByText('adunni-wide.png · 32 KB · in the header of every store screen'),
    ).toBeTruthy();
    expect(
      screen.getByText('adire-cover.jpg · 135 KB · at the top of the check-in screen'),
    ).toBeTruthy();
    // The preview wears the draft: its welcome message on the check-in screen.
    expect(
      within(preview()).getByRole('heading', {
        name: 'Welcome to Adunni Mart Lekki! Skip the queue on your everyday shopping.',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Readable. You can publish #7A1F4A.')).toBeTruthy();

    fireEvent.click(publishButton());
    expect(await screen.findByText('Published. Version 4 is live at both branches.')).toBeTruthy();
    expect(
      await screen.findByText(/^Published · version 4 is live at both branches · /),
    ).toBeTruthy();
    const [publish] = sent('POST', '/v1/store/branding/publish');
    expect(publish?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    // Nothing left to publish.
    expect(publishButton().hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByText('Nothing to publish: change something and save the draft.'),
    ).toBeTruthy();
  });

  it('follows the form in the preview and asks for a save before publishing', async () => {
    await openBranding();
    fireEvent.change(screen.getByLabelText('Welcome message (check-in screen)'), {
      target: { value: 'Shop fast at Adunni.' },
    });
    expect(within(preview()).getByRole('heading', { name: 'Shop fast at Adunni.' })).toBeTruthy();
    expect(screen.getByText('20 of 140 characters')).toBeTruthy();
    expect(screen.getByText('· Unsaved changes')).toBeTruthy();
    expect(publishButton().hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Save the draft to publish it.')).toBeTruthy();

    fireEvent.click(saveButton());
    expect(
      await screen.findByText(
        'Draft saved. Shoppers still see the published version until you publish.',
      ),
    ).toBeTruthy();
    const [put] = sent('PUT', '/v1/store/branding/draft');
    expect(put?.body).toMatchObject({
      displayName: 'Adunni Mart',
      primaryColor: '#7A1F4A',
      accentColor: '#F2B705',
      welcomeMessage: 'Shop fast at Adunni.',
      socialLinks: { instagram: 'https://instagram.com/adunnimart' },
    });
    await waitFor(() => {
      expect(publishButton().hasAttribute('disabled')).toBe(false);
    });
  });

  it('discards unsaved changes', async () => {
    await openBranding();
    fireEvent.change(screen.getByLabelText('Receipt footer'), { target: { value: 'Bye' } });
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByLabelText<HTMLInputElement>('Receipt footer').value).toBe(
      'Thank you for shopping with us. Returns at the service desk within 7 days.',
    );
    expect(screen.queryByText('· Unsaved changes')).toBeNull();
  });
});

describe('colours that can’t be read (BR-04)', () => {
  it('blocks publishing until the suggested shade is used and saved', async () => {
    await openBranding();
    fireEvent.change(screen.getByLabelText('Primary'), { target: { value: '#f2c94c' } });
    expect(screen.getByText('Draft can’t be published: fix 1 colour')).toBeTruthy();
    expect(
      screen.getByText(
        'White text on #F2C94C is hard to read. You can’t publish until this is fixed.',
      ),
    ).toBeTruthy();
    const shade = darkenUntil('#F2C94C', WHITE);
    expect(screen.getByText(new RegExp(`^The nearest readable shade is ${shade} `))).toBeTruthy();
    // The preview keeps the published colours while the draft can't be read.
    expect(
      screen.getByText('Live preview · showing the published colours until the draft is readable'),
    ).toBeTruthy();

    // The server saves it, reports it and refuses to have it published.
    fireEvent.click(saveButton());
    await screen.findByText(
      'Draft saved. Shoppers still see the published version until you publish.',
    );
    expect(sent('PUT', '/v1/store/branding/draft')[0]?.body).toMatchObject({
      primaryColor: '#F2C94C',
    });
    await screen.findByText('Fix the colours that are hard to read before publishing.');
    expect(publishButton().hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Use this shade' }));
    expect(screen.getByLabelText<HTMLInputElement>('Primary').value).toBe(shade);
    expect(screen.getByText('Live preview · draft, as shoppers will see it')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(publishButton().hasAttribute('disabled')).toBe(false);
    });
    fireEvent.click(publishButton());
    expect(await screen.findByText('Published. Version 4 is live at both branches.')).toBeTruthy();
  });

  it('says what a colour should look like and sends nothing until it is one', async () => {
    await openBranding();
    fireEvent.change(screen.getByLabelText('Accent'), { target: { value: '#F2B7' } });
    expect(screen.getByText('Type a colour like #7A1F4A.')).toBeTruthy();
    expect(screen.getByText('Draft can’t be published: fix 1 colour')).toBeTruthy();
    fireEvent.click(saveButton());
    expect(sent('PUT', '/v1/store/branding/draft')).toHaveLength(0);
  });

  it('checks the API’s text limits first', async () => {
    await openBranding();
    fireEvent.change(screen.getByLabelText('Welcome message (check-in screen)'), {
      target: { value: 'x'.repeat(141) },
    });
    expect(screen.getByText('Use 140 characters at most.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Store display name'), { target: { value: 'A' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText('Use 2 to 60 characters.')).toBeTruthy();
    expect(sent('PUT', '/v1/store/branding/draft')).toHaveLength(0);
  });
});

describe('images (BR-05)', () => {
  it('uploads a square logo and saves it in the draft', async () => {
    await openBranding();
    const group = screen.getByRole('group', { name: 'Square logo' });
    const input = group.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('no file input');
    const file = new File([new Uint8Array(2_400)], 'adunni-square.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('adunni-square.png · 2 KB (limit 50 KB)')).toBeTruthy();
    const [upload] = sent('POST', '/v1/store/branding/assets');
    expect(upload?.headers.get('content-type')).toMatch(/^multipart\/form-data/);

    fireEvent.click(saveButton());
    await screen.findByText(
      'Draft saved. Shoppers still see the published version until you publish.',
    );
    const body = sent('PUT', '/v1/store/branding/draft')[0]?.body as { logoSquareAssetId: string };
    expect(body.logoSquareAssetId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.logoSquareAssetId).not.toBe('0193a1f2-7777-7000-8000-000000000001');
  });

  it('refuses a file that isn’t an image before sending it, and removes an image', async () => {
    await openBranding();
    const group = screen.getByRole('group', { name: 'Wide logo' });
    const input = group.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['hi'], 'notes.txt', { type: 'text/plain' })] },
    });
    expect(await screen.findByText('Use a PNG, JPG, WebP or SVG image.')).toBeTruthy();
    expect(sent('POST', '/v1/store/branding/assets')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Remove cover image' }));
    fireEvent.click(saveButton());
    await screen.findByText(
      'Draft saved. Shoppers still see the published version until you publish.',
    );
    expect(sent('PUT', '/v1/store/branding/draft')[0]?.body).toMatchObject({ coverAssetId: null });
  });
});

describe('version history (BR-03)', () => {
  it('lists what changed in each version and restores one into the draft', async () => {
    await openBranding();
    fireEvent.click(screen.getByRole('button', { name: 'Version history' }));
    const panel = await screen.findByRole('dialog', { name: 'Version history' });
    const items = within(panel).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(
        /^DraftSaved \d+ \w+ \d{4}, \d\d:\d\dWelcome message, cover imageEdited by Femi Ogunleye/,
      ),
      expect.stringMatching(
        /^Version 3 · live9 Nov 2026, 16:40Wide logo, receipt textPublished by Femi Ogunleye/,
      ),
      expect.stringMatching(/^Version 228 Oct 2026, 10:12ColoursPublished by Femi Ogunleye/),
      expect.stringMatching(/^Version 120 Oct 2026, 09:03First brandingPublished by Tolu Adebayo/),
    ]);

    fireEvent.click(within(panel).getByRole('button', { name: 'Restore version 2' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Copy version 2 into the draft?',
    });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Copy into the draft' }));
    expect(
      await screen.findByText('Version 2 copied into the draft. Publish it when you’re ready.'),
    ).toBeTruthy();
    expect(sent('POST', '/restore')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>('Receipt footer').value).toBe(
        'Thank you for shopping with us.',
      );
    });
  });
});

describe('store managers', () => {
  it('see the branding read only', async () => {
    await openBranding(STAFF.store.email);
    expect(
      screen.getByText('Head office changes the branding. You can see what shoppers see.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Publish/ })).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Store display name').disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Primary').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Version history' }));
    const panel = await screen.findByRole('dialog', { name: 'Version history' });
    expect(within(panel).queryByRole('button', { name: /^Restore/ })).toBeNull();
  });
});
