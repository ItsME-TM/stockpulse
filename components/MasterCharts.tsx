'use client';

// Dashboard master charts: five views of the market with world prices, foreign buying and your stocks, one shared time
// range, and an "i" button on each that explains what it shows and how to read it.
import { useState } from 'react';
import {
  correlationWords,
  dailyReturns,
  heatmap,
  HEATMAP_COLUMNS,
  MasterData,
  ratio,
  rebase,
  sliceWindow,
  WORLD_CODES,
  WORLD_LABELS,
  WorldCode,
} from '@/lib/market/master-charts';
import { TimeChart, TimeLegend, TimePanel, TimePlot, TimePoint } from './TimeChart';
import { ChartFill, ChartFullView, ChoiceChips } from './ChartFullView';

const RANGES = [
  { label: '1M', days: 21 },
  { label: '3M', days: 63 },
  { label: '6M', days: 126 },
  { label: '1Y', days: 250 },
] as const;

// Dataviz palette, dark steps in fixed slot order, checked with the validator on the card colour (#111724).
// Colour follows the thing (oil is always orange), so turning lines on and off never repaints the others.
const ASPI_COLOR = '#338ced';
const STOCK_COLOR = '#0aac23';
const WORLD_COLORS: Record<WorldCode, string> = { brent: '#e76624', usd_lkr: '#00a888', gold: '#d28e05', wheat: '#e24d8b', coal: '#9887ef' };
const WORLD_DASH: Partial<Record<WorldCode, string>> = { usd_lkr: '6 4' };
const BUY_COLOR = '#338ced';
const SELL_COLOR = '#eb6263';

type ViewKey = 'world' | 'drivers' | 'stock' | 'real' | 'links';

const VIEWS: { key: ViewKey; tab: string; title: string; shows: string; read: string[] }[] = [
  {
    key: 'world',
    tab: 'World prices',
    title: 'ASPI vs world prices',
    shows: 'The ASPI next to world prices that matter for Sri Lanka (oil, the US dollar, gold, wheat, coal), each as % change since the start of the range, so very different prices fit on one scale.',
    read: [
      'Every line starts at 0%. Above 0 means it went up since then, below 0 means it went down.',
      'Compare the shapes: if the ASPI dips when oil jumps, dearer oil is weighing on local shares.',
      'USD/LKR going up means the rupee got weaker (more rupees for one dollar).',
      'Use the buttons to show or hide lines. Tap the chart to see every value on one day.',
    ],
  },
  {
    key: 'drivers',
    tab: 'Drivers',
    title: 'Market drivers, stacked',
    shows: 'Four things that move the CSE, stacked on one shared date line: the ASPI, oil and gold, rupees per US dollar, and foreign investors’ net buying.',
    read: [
      'Look straight down from a rise or fall in the ASPI to see what the others did at the same time.',
      'Each panel has its own scale (on the right), so compare directions, not heights.',
      'Blue bars: foreigners bought more shares than they sold that day. Red bars: they sold more.',
      'Tap the chart to see every value on one day.',
    ],
  },
  {
    key: 'stock',
    tab: 'Your stock',
    title: 'Your stock vs what drives it',
    shows: 'One of your stocks next to the ASPI and the world price that affects its business most. You can pick another stock or price.',
    read: [
      'All lines start at 0%. If your stock is above the ASPI line, it beat the market over this range.',
      'If your stock follows the world price closely (or moves as its mirror image), that price is likely moving it.',
      'The note under the pickers says why that world price matters for this company.',
    ],
  },
  {
    key: 'real',
    tab: 'ASPI in $ and gold',
    title: 'ASPI in rupees, dollars and gold',
    shows: 'The same ASPI measured three ways: in rupees, in US dollars (divided by USD/LKR), and in gold (divided by the gold price in rupees).',
    read: [
      'If the rupee line rises but the dollar line stays flat, the gain came from a weaker rupee, not real growth.',
      'The gold line above 0% means shares did better than gold over this range; below 0% means gold did better.',
      'This is useful when the rupee is moving a lot.',
    ],
  },
  {
    key: 'links',
    tab: 'What moves with what',
    title: 'What moves with what',
    shows: 'How closely the ASPI, the S&P SL20 and each of your stocks moved day by day with oil, gold and the US dollar, and with foreign net buying, over the chosen range.',
    read: [
      'Each number runs from -1 to +1. Deep blue near +1: they usually moved together. Deep red near -1: they usually moved in opposite directions. Grey near 0: no clear link.',
      'Numbers above +0.3 or below -0.3 are worth noticing.',
      'It shows past links, not cause and effect, and links can change. Try other ranges.',
      'Tap a cell to read it in words.',
    ],
  },
];

function Chip({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: React.ReactNode; color?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`btn !min-h-0 shrink-0 !gap-1.5 !rounded-lg !px-2.5 !py-1 text-xs ${on ? '' : 'opacity-50'}`}
      style={on ? { borderColor: color ?? 'var(--accent)' } : undefined}
    >
      {color && <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />}
      {children}
    </button>
  );
}

function hasValues(values: (number | null)[]): boolean {
  return values.filter((value) => value !== null).length >= 2;
}

function pointsFrom(dates: string[], columns: Record<string, (number | null)[]>): TimePoint[] {
  return dates.map((date, index) => {
    const point: TimePoint = { date };
    for (const [key, values] of Object.entries(columns)) point[key] = values[index];
    return point;
  });
}

// full: in the full view, the legend goes on top and the chart fills the height left.
function LineChart({ dates, panels, columns, label, full = false }: { dates: string[]; panels: TimePanel[]; columns: Record<string, (number | null)[]>; label: string; full?: boolean }) {
  if (panels.length === 0) return <p className="text-sm muted">No data for this chart yet.</p>;
  if (full)
    return (
      <>
        <TimeLegend panels={panels} />
        <ChartFill>{(height) => <TimePlot points={pointsFrom(dates, columns)} panels={panels} ariaLabel={label} fillHeight={height} />}</ChartFill>
      </>
    );
  return (
    <>
      <TimeChart points={pointsFrom(dates, columns)} panels={panels} ariaLabel={label} />
      <TimeLegend panels={panels} />
    </>
  );
}

function WorldView({ data, full = false }: { data: MasterData; full?: boolean }) {
  const [shown, setShown] = useState<Record<string, boolean>>({ aspi: true, brent: true, usd_lkr: true, gold: true, wheat: false, coal: false });
  const available = WORLD_CODES.filter((code) => hasValues(data.world[code]));
  const columns: Record<string, (number | null)[]> = { aspi: rebase(data.aspi) };
  for (const code of available) columns[code] = rebase(data.world[code]);
  const series = [
    ...(shown.aspi ? [{ key: 'aspi', label: 'ASPI', color: ASPI_COLOR }] : []),
    ...available.filter((code) => shown[code]).map((code) => ({ key: code, label: WORLD_LABELS[code], color: WORLD_COLORS[code], dash: WORLD_DASH[code] })),
  ];
  const panels: TimePanel[] = series.length ? [{ title: '% change over the range', kind: 'lines', format: 'pctSigned', height: 190, zeroLine: true, series }] : [];
  const toggle = (key: string) => setShown((current) => ({ ...current, [key]: !current[key] }));
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lines to show">
        <Chip on={shown.aspi} onClick={() => toggle('aspi')} color={ASPI_COLOR}>
          ASPI
        </Chip>
        {available.map((code) => (
          <Chip key={code} on={shown[code]} onClick={() => toggle(code)} color={WORLD_COLORS[code]}>
            {WORLD_LABELS[code]}
          </Chip>
        ))}
      </div>
      {series.length === 0 ? <p className="text-sm muted">Pick at least one line to show.</p> : <LineChart dates={data.dates} panels={panels} columns={columns} label="ASPI vs world prices" full={full} />}
    </>
  );
}

function DriversView({ data, full = false }: { data: MasterData; full?: boolean }) {
  const columns = { aspi: data.aspi, brent: rebase(data.world.brent), gold: rebase(data.world.gold), usd_lkr: data.world.usd_lkr, foreignNet: data.foreignNet };
  const panels: TimePanel[] = [];
  if (hasValues(data.aspi)) panels.push({ title: 'ASPI', kind: 'lines', format: 'integer', height: 80, series: [{ key: 'aspi', label: 'ASPI', color: ASPI_COLOR }] });
  const metals = (['brent', 'gold'] as const).filter((code) => hasValues(data.world[code]));
  if (metals.length)
    panels.push({
      title: 'Oil and gold, % change',
      kind: 'lines',
      format: 'pctSigned',
      height: 80,
      zeroLine: true,
      series: metals.map((code) => ({ key: code, label: WORLD_LABELS[code], color: WORLD_COLORS[code] })),
    });
  if (hasValues(data.world.usd_lkr))
    panels.push({ title: 'Rupees per US dollar', kind: 'lines', format: 'number', height: 60, series: [{ key: 'usd_lkr', label: 'USD/LKR', color: WORLD_COLORS.usd_lkr }] });
  if (hasValues(data.foreignNet))
    panels.push({
      title: 'Foreign investors, net buying',
      kind: 'bars',
      format: 'rupeesShort',
      height: 60,
      series: [{ key: 'foreignNet', label: 'Foreign net', color: BUY_COLOR }],
      signColors: { positive: BUY_COLOR, negative: SELL_COLOR, positiveLabel: 'Foreign net buying', negativeLabel: 'Foreign net selling' },
    });
  return <LineChart dates={data.dates} panels={panels} columns={columns} label="Market drivers" full={full} />;
}

function StockView({ data, full = false }: { data: MasterData; full?: boolean }) {
  const [stockId, setStockId] = useState<number | null>(data.stocks[0]?.stockId ?? null);
  const [driverChoice, setDriverChoice] = useState<WorldCode | null>(null); // null = the suggested one
  const stock = data.stocks.find((item) => item.stockId === stockId) ?? data.stocks[0];
  if (!stock) return <p className="text-sm muted">Add your holdings on the Portfolio page to use this chart.</p>;
  const driver = driverChoice ?? stock.driver;
  const name = stock.symbol.split('.')[0];
  const columns = { stock: rebase(stock.closes), aspi: rebase(data.aspi), driver: rebase(data.world[driver]) };
  const series = [
    { key: 'stock', label: name, color: STOCK_COLOR },
    { key: 'aspi', label: 'ASPI', color: ASPI_COLOR },
    ...(hasValues(data.world[driver]) ? [{ key: 'driver', label: WORLD_LABELS[driver], color: WORLD_COLORS[driver], dash: WORLD_DASH[driver] }] : []),
  ];
  const panels: TimePanel[] = [{ title: '% change over the range', kind: 'lines', format: 'pctSigned', height: 190, zeroLine: true, series }];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1.5">
          <span className="muted">Stock</span>
          <select
            className="input !w-auto !py-1"
            value={stock.stockId}
            onChange={(event) => {
              setStockId(Number(event.target.value));
              setDriverChoice(null);
            }}
          >
            {data.stocks.map((item) => (
              <option key={item.stockId} value={item.stockId}>
                {item.symbol.split('.')[0]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="muted">Compare with</span>
          <select className="input !w-auto !py-1" value={driver} onChange={(event) => setDriverChoice(event.target.value as WorldCode)}>
            {WORLD_CODES.map((code) => (
              <option key={code} value={code}>
                {WORLD_LABELS[code]}
                {code === stock.driver ? ' (suggested)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      {driver === stock.driver && (
        <p className="text-xs muted">
          {stock.driverWhy
            ? `${WORLD_LABELS[driver]} matters for ${name}: ${stock.driverWhy}.`
            : `No world price is known to drive ${name}'s sector, so the US dollar is shown: the rupee affects every company.`}
        </p>
      )}
      <LineChart dates={data.dates} panels={panels} columns={columns} label={`${name} vs the ASPI and ${WORLD_LABELS[driver]}`} full={full} />
    </>
  );
}

function RealView({ data, full = false }: { data: MasterData; full?: boolean }) {
  const inUsd = ratio(data.aspi, data.world.usd_lkr);
  const goldInRupees = data.world.gold.map((gold, index) => {
    const rate = data.world.usd_lkr[index];
    return gold === null || rate === null ? null : gold * rate;
  });
  const inGold = ratio(data.aspi, goldInRupees);
  const columns = { aspi: rebase(data.aspi), usd: rebase(inUsd), gold: rebase(inGold) };
  const series = [
    { key: 'aspi', label: 'ASPI in rupees', color: ASPI_COLOR },
    ...(hasValues(inUsd) ? [{ key: 'usd', label: 'ASPI in US dollars', color: WORLD_COLORS.coal, dash: '6 4' }] : []),
    ...(hasValues(inGold) ? [{ key: 'gold', label: 'ASPI in gold', color: WORLD_COLORS.gold }] : []),
  ];
  const panels: TimePanel[] = [{ title: '% change over the range', kind: 'lines', format: 'pctSigned', height: 190, zeroLine: true, series }];
  return <LineChart dates={data.dates} panels={panels} columns={columns} label="ASPI in rupees, dollars and gold" full={full} />;
}

// Diverging blue (together) - grey (no link) - red (opposite), stepped on the card's dark surface.
function cellColor(value: number | null): string {
  if (value === null) return 'var(--card-raised)';
  const grey = [56, 56, 56];
  const pole = value >= 0 ? [51, 140, 237] : [235, 98, 99];
  const amount = Math.min(1, Math.abs(value) / 0.7);
  return `rgb(${grey.map((channel, index) => Math.round(channel + (pole[index] - channel) * amount)).join(',')})`;
}

function LinksView({ data }: { data: MasterData }) {
  const rows = heatmap(data);
  const [picked, setPicked] = useState<{ row: string; column: string } | null>(null);
  const pickedCell = picked ? rows.find((row) => row.label === picked.row)?.cells.find((cell) => cell.column === picked.column) : undefined;
  const enoughDays = dailyReturns(data.aspi).filter((value) => value !== null).length;
  return (
    <>
      <div className="grid gap-[2px] text-xs" style={{ gridTemplateColumns: `auto repeat(${HEATMAP_COLUMNS.length}, minmax(0, 1fr))` }} role="table" aria-label="What moves with what">
        <span />
        {HEATMAP_COLUMNS.map((column) => (
          <span key={column} className="pb-1 text-center muted" role="columnheader">
            {column}
          </span>
        ))}
        {rows.map((row) => [
          <span key={row.label} className="self-center pr-2" role="rowheader">
            {row.label}
          </span>,
          ...row.cells.map((cell) => {
            const isPicked = picked?.row === row.label && picked.column === cell.column;
            return (
              <button
                type="button"
                key={`${row.label}-${cell.column}`}
                role="cell"
                onClick={() => setPicked(isPicked ? null : { row: row.label, column: cell.column })}
                className="rounded py-2 text-center font-medium"
                style={{ background: cellColor(cell.value), color: cell.value === null ? 'var(--muted)' : '#fff', outline: isPicked ? '2px solid var(--ink)' : undefined }}
                title={`${row.label} and ${cell.column}: ${correlationWords(cell.value)}`}
              >
                {cell.value === null ? '-' : `${cell.value > 0 ? '+' : ''}${cell.value.toFixed(2)}`}
              </button>
            );
          }),
        ])}
      </div>
      <div className="flex items-center gap-2 text-[11px] muted" aria-hidden="true">
        <span>Opposite</span>
        <span className="h-2 flex-1 rounded-full" style={{ background: `linear-gradient(90deg, ${cellColor(-0.7)}, ${cellColor(0)}, ${cellColor(0.7)})` }} />
        <span>Together</span>
      </div>
      <p className="text-sm">
        {pickedCell && picked
          ? `${picked.row} and ${picked.column} ${correlationWords(pickedCell.value)} over this range (${pickedCell.value === null ? '-' : pickedCell.value.toFixed(2)}, ${pickedCell.days} days).`
          : <span className="muted">Tap a cell to read it in words. Based on {enoughDays} trading days.</span>}
      </p>
    </>
  );
}

function ViewContent({ data, view, full = false }: { data: MasterData; view: ViewKey; full?: boolean }) {
  return (
    <>
      {view === 'world' && <WorldView data={data} full={full} />}
      {view === 'drivers' && <DriversView data={data} full={full} />}
      {view === 'stock' && <StockView data={data} full={full} />}
      {view === 'real' && <RealView data={data} full={full} />}
      {view === 'links' && <LinksView data={data} />}
    </>
  );
}

export function MasterCharts({ data }: { data: MasterData }) {
  const [view, setView] = useState<ViewKey>('world');
  const [rangeDays, setRangeDays] = useState<number>(RANGES[1].days);
  const [infoOpen, setInfoOpen] = useState(false);
  const current = VIEWS.find((item) => item.key === view) ?? VIEWS[0];
  const windowed = sliceWindow(data, rangeDays);
  const rangeChips = (
    <div className="flex gap-1" role="group" aria-label="Time range">
      {RANGES.map((range) => (
        <Chip key={range.label} on={rangeDays === range.days} onClick={() => setRangeDays(range.days)}>
          {range.label}
        </Chip>
      ))}
    </div>
  );

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Market and world</h2>
        <div className="flex flex-wrap items-center gap-2">
          {rangeChips}
          <ChartFullView
            title={`Market and world: ${current.title}`}
            hint={view === 'links' ? 'Tap a cell to read it in words.' : 'Drag along the chart to read each day.'}
            controls={
              <>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="mr-0.5 text-xs muted">Range</span>
                  {rangeChips}
                </div>
                <ChoiceChips<ViewKey> label="Chart" options={VIEWS.map((item) => ({ key: item.key, label: item.tab }))} value={view} onChange={setView} />
              </>
            }
          >
            {windowed.dates.length < 2 ? <p className="text-sm muted">Not enough history yet.</p> : <ViewContent data={windowed} view={view} full />}
          </ChartFullView>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Chart">
        {VIEWS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={view === item.key}
            onClick={() => {
              setView(item.key);
              setInfoOpen(false);
            }}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition ${view === item.key ? 'text-white' : 'muted'}`}
            style={view === item.key ? { background: 'var(--accent-strong, #2f6fe6)' } : { background: 'var(--card-raised)' }}
          >
            {item.tab}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">{current.title}</h3>
        <button
          type="button"
          aria-expanded={infoOpen}
          aria-label={`How to read: ${current.title}`}
          onClick={() => setInfoOpen((open) => !open)}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold italic"
          style={{ borderColor: infoOpen ? 'var(--accent)' : 'var(--line)', color: infoOpen ? 'var(--accent)' : 'var(--muted)', fontFamily: 'Georgia, serif' }}
        >
          i
        </button>
      </div>
      {infoOpen && (
        <div className="space-y-2 rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--line)', background: 'var(--field)' }}>
          <p>
            <span className="font-semibold">What it shows: </span>
            {current.shows}
          </p>
          <div>
            <span className="font-semibold">How to read it:</span>
            <ul className="mt-1 list-disc space-y-1 pl-5 muted">
              {current.read.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {windowed.dates.length < 2 ? (
        <p className="text-sm muted">Not enough history yet.</p>
      ) : (
        <ViewContent data={windowed} view={view} />
      )}
    </section>
  );
}
