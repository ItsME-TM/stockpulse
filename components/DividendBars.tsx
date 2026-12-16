'use client';
// Monthly dividend bars (received and coming) for the Portfolio page's dividend card, and their full view: received,
// coming or both, and the coming months with or without the expected amounts (last year's dividend, repeated).
import { useState } from 'react';
import type { MonthIncome } from '@/lib/events/income';
import type { ReceivedMonth } from '@/lib/events/received';
import { niceScale, NiceScale, rupeeTick } from './chartAxis';
import { ChartFill, ChartFullView, ChoiceChips, FilterChip, FilterGroup } from './ChartFullView';

export const RECEIVED_COLOR = '#00a888'; // dataviz slot 3: kept apart from the blue of the months ahead

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
}

function rupees(value: number): string {
  return `Rs ${value.toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;
}

export const BAR_AREA_PX = 88; // height of the bars' plot area (on the card)

// A row of monthly bars with a rupee scale on the right: grid lines at round steps behind the bars, month names under them.
export interface MonthBar {
  key: string;
  label: string;
  title: string;
  parts: { px: number; className?: string; color?: string; round: boolean }[];
}

// barArea: height of the bars' plot area (taller in the full view); each part's px is worked out for that height.
export function MonthBars({ months, scale, ariaLabel, barArea = BAR_AREA_PX }: { months: MonthBar[]; scale: NiceScale; ariaLabel: string; barArea?: number }) {
  const biggest = scale.high;
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1" role="img" aria-label={ariaLabel}>
        <div className="relative flex items-end gap-1" style={{ height: barArea }}>
          {scale.ticks.map((value) => (
            <div
              key={value}
              className="pointer-events-none absolute inset-x-0"
              style={{ bottom: (value / biggest) * barArea, height: 1, background: value === 0 ? 'var(--muted)' : 'var(--line)' }}
              aria-hidden="true"
            />
          ))}
          {months.map((month) => (
            <div key={month.key} className="relative flex h-full flex-1 flex-col justify-end" title={month.title}>
              {month.parts.map((part, index) =>
                part.px > 0 ? <div key={index} className={`w-full ${part.round ? 'rounded-t' : ''} ${part.className ?? ''}`} style={{ height: part.px, background: part.color }} /> : null,
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1">
          {months.map((month) => (
            <span key={month.key} className="flex-1 truncate text-center text-[10px] muted">
              {month.label}
            </span>
          ))}
        </div>
      </div>
      <div className="relative w-16 shrink-0 text-[10px] leading-none tabular-nums muted" style={{ height: barArea }} aria-hidden="true">
        {scale.ticks.map((value) => (
          <span key={value} className="absolute left-0 whitespace-nowrap" style={{ top: Math.min(barArea - 10, Math.max(0, barArea - (value / biggest) * barArea - 5)) }}>
            {value === 0 ? 'Rs 0' : rupeeTick(value, scale.step, biggest)}
          </span>
        ))}
      </div>
    </div>
  );
}

type Which = 'both' | 'received' | 'coming';
const ROW_ROOM = 48; // a row's title, month names and gap, besides its bars

export function DividendFullView({ months, received }: { months: MonthIncome[]; received: ReceivedMonth[] }) {
  const hasReceived = received.some((month) => month.amountRs > 0);
  const [which, setWhich] = useState<Which>('both');
  const [withExpected, setWithExpected] = useState(true);
  const showReceived = hasReceived && which !== 'coming';
  const showComing = !hasReceived || which !== 'received';
  const comingOf = (month: MonthIncome) => month.announcedRs + (withExpected ? month.expectedRs : 0);
  const largest = Math.max(1, ...(showComing ? months.map(comingOf) : []), ...(showReceived ? received.map((month) => month.amountRs) : []));
  const scale = niceScale(0, largest, 5);
  const rows = (showReceived ? 1 : 0) + (showComing ? 1 : 0);
  return (
    <ChartFullView
      title="Dividend income"
      controls={
        <>
          {hasReceived && (
            <ChoiceChips<Which>
              label="Show"
              options={[
                { key: 'both', label: 'Received and coming' },
                { key: 'received', label: 'Received' },
                { key: 'coming', label: 'Coming' },
              ]}
              value={which}
              onChange={setWhich}
            />
          )}
          {showComing && (
            <FilterGroup label="Coming">
              <FilterChip on={withExpected} onClick={() => setWithExpected((on) => !on)}>
                Expected (last year repeated)
              </FilterChip>
            </FilterGroup>
          )}
        </>
      }
    >
      <div className="flex flex-wrap gap-4 text-xs muted" aria-label="Legend">
        {showReceived && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm" style={{ background: RECEIVED_COLOR }} /> received
          </span>
        )}
        {showComing && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-blue-600" /> declared by the company
          </span>
        )}
        {showComing && withExpected && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-3 rounded-sm bg-blue-500/40" /> expected: last year&apos;s dividend, repeated
          </span>
        )}
      </div>
      <ChartFill>
        {(height) => {
          const barArea = Math.max(60, Math.floor((height - ROW_ROOM * rows) / rows));
          const px = (value: number) => (value > 0 ? Math.max(2, (value / scale.high) * barArea) : 0);
          return (
            <div className="space-y-3">
              {showReceived && (
                <div className="space-y-1">
                  <div className="text-sm font-medium">Received, last 12 months (after tax)</div>
                  <MonthBars
                    ariaLabel="Dividends received per month"
                    scale={scale}
                    barArea={barArea}
                    months={received.map((month) => ({
                      key: month.month,
                      label: monthLabel(month.month),
                      title: `${monthLabel(month.month)}: ${rupees(month.amountRs)} received`,
                      parts: [{ px: px(month.amountRs), color: RECEIVED_COLOR, round: true }],
                    }))}
                  />
                </div>
              )}
              {showComing && (
                <div className="space-y-1">
                  <div className="text-sm font-medium">Coming, next 12 months</div>
                  <MonthBars
                    ariaLabel="Expected dividend income per month"
                    scale={scale}
                    barArea={barArea}
                    months={months.map((month) => ({
                      key: month.month,
                      label: monthLabel(month.month),
                      title: `${monthLabel(month.month)}: ${rupees(month.announcedRs)} declared${withExpected ? `, ${rupees(month.expectedRs)} expected` : ''}`,
                      parts: [
                        ...(withExpected ? [{ px: px(month.expectedRs), className: 'bg-blue-500/40', round: true }] : []),
                        { px: px(month.announcedRs), className: 'bg-blue-600', round: !withExpected || month.expectedRs <= 0 },
                      ],
                    }))}
                  />
                </div>
              )}
            </div>
          );
        }}
      </ChartFill>
    </ChartFullView>
  );
}
