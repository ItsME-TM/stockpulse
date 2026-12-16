'use client';
// Signal accuracy as bars: for each signal, how often it was right after 5 and 20 days, and its average 5-day return
// next to the ASPI's over the same days. Used on the Accuracy page (all signals) and the stock page (this stock only).
// The full view can narrow it to some signals, one measure and one time span.
import { useState } from 'react';
import type { GroupStats } from '@/lib/scoring/accuracy';
import { ChartFullView, ChoiceChips, FilterChip, FilterGroup } from './ChartFullView';

// Categorical slots 1 and 2 of the dataviz palette, checked on the dark card (#111724).
const FIRST_COLOR = '#338ced';
const SECOND_COLOR = '#e76624';

const SIGNAL_LABELS: Record<string, string> = {
  STRONG_BUY: 'Strong buy',
  BUY: 'Buy',
  HOLD: 'Hold',
  SELL: 'Sell',
  STRONG_SELL: 'Strong sell',
};

function labelOf(label: string): string {
  return SIGNAL_LABELS[label] ?? label;
}

function pct(value: number | null, signed = false): string {
  if (value === null) return '-';
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

function Key({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs" aria-hidden="true">
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

// One bar from 0 to 100 %, with a mark at 50 % (a coin flip).
function RateBar({ value, color, title }: { value: number | null; color: string; title: string }) {
  return (
    <div className="flex items-center gap-2" title={title}>
      <div className="relative h-2.5 flex-1 rounded-sm" style={{ background: 'var(--line-soft)' }}>
        {value !== null && <div className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />}
        <div className="absolute inset-y-[-3px] left-1/2 w-px" style={{ background: 'var(--muted)' }} />
      </div>
      <span className="w-12 text-right text-xs tabular-nums">{pct(value)}</span>
    </div>
  );
}

// A bar that grows left (loss) or right (gain) from a middle zero line; `scale` is the % that fills one half.
function ReturnBar({ value, color, scale, title }: { value: number | null; color: string; scale: number; title: string }) {
  const share = value === null ? 0 : Math.min(1, Math.abs(value) / scale) * 50;
  return (
    <div className="flex items-center gap-2" title={title}>
      <div className="relative h-2.5 flex-1 rounded-sm" style={{ background: 'var(--line-soft)' }}>
        {value !== null && (
          <div
            className={`absolute inset-y-0 ${value >= 0 ? 'rounded-r' : 'rounded-l'}`}
            style={value >= 0 ? { left: '50%', width: `${share}%`, background: color } : { right: '50%', width: `${share}%`, background: color }}
          />
        )}
        <div className="absolute inset-y-[-3px] left-1/2 w-px" style={{ background: 'var(--muted)' }} />
      </div>
      <span className="w-14 text-right text-xs tabular-nums">{pct(value, true)}</span>
    </div>
  );
}

// The scale under a group of bars: what the left end, the middle line and the right end stand for.
function Scale({ labels, valueWidth }: { labels: [string, string, string]; valueWidth: string }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-x-3" aria-hidden="true">
      <span />
      <div className="flex items-center gap-2">
        <div className="flex flex-1 justify-between text-[10px] leading-none tabular-nums muted">
          {labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <span className={valueWidth} />
      </div>
    </div>
  );
}

type Horizon = 'both' | '5' | '20';
type Measure = 'both' | 'right' | 'move';

function RightSection({ shown, horizon }: { shown: GroupStats[]; horizon: Horizon }) {
  const keys = [
    ...(horizon !== '20' ? [{ label: 'After 5 days', color: FIRST_COLOR }] : []),
    ...(horizon !== '5' ? [{ label: 'After 20 days', color: SECOND_COLOR }] : []),
  ];
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">How often each signal was right</h3>
      <Key items={keys} />
      <div className="space-y-3">
        {shown.map((row) => (
          <div key={row.label} className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3">
            <div className="text-sm">
              {labelOf(row.label)}
              <div className="text-xs muted">{row.count} signals</div>
            </div>
            <div className="space-y-1">
              {horizon !== '20' && <RateBar value={row.hitRate5d} color={FIRST_COLOR} title={`${labelOf(row.label)}: right ${pct(row.hitRate5d)} of the time after 5 days`} />}
              {horizon !== '5' && <RateBar value={row.hitRate20d} color={SECOND_COLOR} title={`${labelOf(row.label)}: right ${pct(row.hitRate20d)} of the time after 20 days`} />}
            </div>
          </div>
        ))}
        <Scale labels={['0%', '50%', '100%']} valueWidth="w-12" />
      </div>
    </div>
  );
}

function MoveSection({ shown }: { shown: GroupStats[] }) {
  const returnScale = Math.max(1, ...shown.flatMap((row) => [Math.abs(row.avgReturn5d ?? 0), Math.abs(row.avgAspi5d ?? 0)]));
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Average 5-day move after the signal vs the ASPI</h3>
      <Key
        items={[
          { label: 'The stock', color: FIRST_COLOR },
          { label: 'ASPI, same days', color: SECOND_COLOR },
        ]}
      />
      <div className="space-y-3">
        {shown.map((row) => (
          <div key={row.label} className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3">
            <div className="text-sm">{labelOf(row.label)}</div>
            <div className="space-y-1">
              <ReturnBar value={row.avgReturn5d} color={FIRST_COLOR} scale={returnScale} title={`${labelOf(row.label)}: stock moved ${pct(row.avgReturn5d, true)} on average in 5 days`} />
              <ReturnBar value={row.avgAspi5d} color={SECOND_COLOR} scale={returnScale} title={`${labelOf(row.label)}: ASPI moved ${pct(row.avgAspi5d, true)} over the same days`} />
            </div>
          </div>
        ))}
        <Scale labels={[pct(-returnScale), '0%', pct(returnScale, true)]} valueWidth="w-14" />
      </div>
      <p className="text-xs muted">A Buy should sit right of the ASPI bar and a Sell left of it.</p>
    </div>
  );
}

function AccuracyFullView({ title, shown }: { title: string; shown: GroupStats[] }) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [measure, setMeasure] = useState<Measure>('right');
  const [horizon, setHorizon] = useState<Horizon>('both');
  const rows = shown.filter((row) => !hidden[row.label]);
  return (
    <ChartFullView
      title={title}
      controls={
        <>
          <ChoiceChips<Measure>
            label="Show"
            options={[
              { key: 'right', label: 'How often right' },
              { key: 'move', label: 'Average move' },
              { key: 'both', label: 'Both' },
            ]}
            value={measure}
            onChange={setMeasure}
          />
          {measure !== 'move' && (
            <ChoiceChips<Horizon>
              label="After"
              options={[
                { key: 'both', label: '5 and 20 days' },
                { key: '5', label: '5 days' },
                { key: '20', label: '20 days' },
              ]}
              value={horizon}
              onChange={setHorizon}
            />
          )}
          {shown.length > 1 && (
            <FilterGroup label="Signals">
              {shown.map((row) => (
                <FilterChip
                  key={row.label}
                  on={!hidden[row.label]}
                  onClick={() => {
                    if (!hidden[row.label] && rows.length <= 1) return; // keep one signal on
                    setHidden((current) => ({ ...current, [row.label]: !current[row.label] }));
                  }}
                >
                  {labelOf(row.label)}
                </FilterChip>
              ))}
            </FilterGroup>
          )}
        </>
      }
    >
      {measure !== 'move' && <RightSection shown={rows} horizon={horizon} />}
      {measure !== 'right' && <MoveSection shown={rows} />}
    </ChartFullView>
  );
}

export function AccuracyChart({ rows, title = 'Signal accuracy' }: { rows: GroupStats[]; title?: string }) {
  const shown = rows.filter((row) => row.count > 0);
  if (shown.length === 0) return null;

  return (
    <section className="card space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs muted">
            Right = the price went the way the signal said. The line in the middle of each bar is 50%: bars past it beat a coin flip.
          </p>
        </div>
        <AccuracyFullView title={title} shown={shown} />
      </div>
      <RightSection shown={shown} horizon="both" />
      <MoveSection shown={shown} />
    </section>
  );
}
