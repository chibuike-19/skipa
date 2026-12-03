// Chart (SD-Analytics): bars mark the peak with its value, every chart can be read as a table, and
// row charts are a table already, with bad rows called out.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Chart, niceMax } from './Chart.tsx';

const points = [
  { x: 'a', label: 'Mon', y: 3 },
  { x: 'b', label: 'Tue', y: 12 },
  { x: 'c', label: 'Wed', y: 7 },
];

describe('Chart', () => {
  it('marks the peak and switches to a table', () => {
    render(
      <Chart
        kind="bar"
        title="Check-ins by day"
        summary="Busiest Tue, 12 check-ins"
        series={[{ key: 'sessions', name: 'Check-ins', points }]}
        toggleLabels={{ table: 'View as table', chart: 'View as chart' }}
        xHeader="Day"
      />,
    );
    const figure = screen.getByRole('figure', { name: 'Check-ins by day' });
    expect(within(figure).getByRole('img', { name: 'Busiest Tue, 12 check-ins' })).toBeTruthy();
    expect(within(figure).getByText('12')).toBeTruthy();
    fireEvent.click(within(figure).getByRole('button', { name: 'View as table' }));
    const table = within(figure).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByRole('columnheader', { name: 'Check-ins' })).toBeTruthy();
  });

  it('draws rows as a table, bad ones included', () => {
    render(
      <Chart
        kind="rows"
        title="By payment method"
        summary="By payment method"
        rows={[
          { label: 'Card', value: 97, display: '97%' },
          { label: 'Transfer', value: 82, display: '82%', bad: true },
        ]}
        labelHeader="Method"
        valueHeader="Success"
        max={100}
      />,
    );
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('82%')).toBeTruthy();
  });

  it('rounds the axis up to a readable top', () => {
    expect(niceMax(0)).toBeGreaterThan(0);
    expect(niceMax(346)).toBeGreaterThanOrEqual(346);
    expect(niceMax(7)).toBeGreaterThanOrEqual(7);
  });
});
