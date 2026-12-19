// Screener page (/screener): every CSE stock with its key numbers; search, filter and sort through the URL.
import Link from 'next/link';
import Form from 'next/form';
import FilterSubmitButton from '@/components/FilterSubmitButton';
import AutoSubmitCheckbox from '@/components/AutoSubmitCheckbox';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { todaySLT } from '@/lib/dates';
import { ValuationScatter } from '@/components/ValuationScatter';
import ClearableSearch from '@/components/ClearableSearch';
import { loadScreenerSourcesCached } from '@/lib/fundamentals/load';
import { buildScreenerRow, filterRows, hiddenByDefault, GLOSSARY, parseFilters, ScreenerFilters, ScreenerRow, SIZE_BANDS, SortKey, sortRows } from '@/lib/fundamentals/screener';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Screener' };

const UNKNOWN = 'Unknown';

// Quick starting points for a learner; each is just a set of filters.
const PRESETS = [
  { label: 'Profitable and P/E 10 or less', query: 'profitable=1&maxPe=10&sort=pe&dir=asc' },
  { label: 'Below book value (P/BV 1 or less)', query: 'maxPbv=1&sort=pbv&dir=asc' },
  { label: 'High ROE (15%+)', query: 'minRoe=15&sort=roePct&dir=desc' },
  { label: 'Dividend yield 5%+', query: 'minDy=5&sort=dividendYieldPct&dir=desc' },
  { label: 'Largest companies', query: 'size=large&sort=marketCap&dir=desc' },
  { label: 'Furthest below 52-week high', query: 'sort=fromHighPct&dir=asc' },
];

// hint: shown when you point at a column header (the full explanations are in the glossary below the table).
const COLUMNS: { key: SortKey; label: string; numeric: boolean; hint: string }[] = [
  { key: 'symbol', label: 'Stock', numeric: false, hint: 'Click a symbol for the stock page' },
  { key: 'price', label: 'Price', numeric: true, hint: 'Latest closing price (Rs)' },
  { key: 'changePct', label: 'Today', numeric: true, hint: 'Change on the latest trading day' },
  { key: 'marketCap', label: 'Market cap', numeric: true, hint: 'Price x shares: what the market says the company is worth' },
  { key: 'pe', label: 'P/E', numeric: true, hint: 'Price / yearly earnings per share. Lower can mean cheaper; compare within a sector' },
  { key: 'pbv', label: 'P/BV', numeric: true, hint: 'Price / book value per share. Below 1 = less than the accounting value' },
  { key: 'epsTtm', label: 'EPS', numeric: true, hint: 'Earnings per share over the last 12 months (Rs). Negative = loss' },
  { key: 'navPerShare', label: 'Book/share', numeric: true, hint: 'What the company owns minus what it owes, per share (Rs)' },
  { key: 'roePct', label: 'ROE', numeric: true, hint: 'Profit / the shareholders’ money. 15%+ is generally good' },
  { key: 'profitGrowthPct', label: 'Profit growth', numeric: true, hint: 'Profit vs a year earlier' },
  { key: 'dividendYieldPct', label: 'Div. yield', numeric: true, hint: 'Dividends over the last year / price' },
  { key: 'betaAspi', label: 'Beta', numeric: true, hint: 'Swing vs the ASPI: 1 = same, above 1 = bigger swings' },
  { key: 'fromHighPct', label: 'From 52w high', numeric: true, hint: 'How far below its highest price of the last 12 months' },
  { key: 'turnoverYtd', label: 'Turnover (yr)', numeric: true, hint: 'Rupees traded this year: low = hard to buy or sell' },
];

function filtersToQuery(filters: ScreenerFilters, overrides: Partial<Record<string, string>> = {}): string {
  const values: Record<string, string> = {
    q: filters.q,
    sector: filters.sector,
    board: filters.board,
    size: filters.size,
    maxPe: filters.maxPe === null ? '' : String(filters.maxPe),
    maxPbv: filters.maxPbv === null ? '' : String(filters.maxPbv),
    minRoe: filters.minRoe === null ? '' : String(filters.minRoe),
    minDy: filters.minDy === null ? '' : String(filters.minDy),
    profitable: filters.profitable ? '1' : '',
    all: filters.showAll ? '1' : '',
    mine: filters.mine ? '1' : '',
    sort: filters.sort,
    dir: filters.dir,
    ...overrides,
  };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

// Clicking the sorted column again flips the direction; a new column starts with the biggest values first.
function sortLink(filters: ScreenerFilters, key: SortKey): string {
  const firstDirection = key === 'symbol' ? 'asc' : 'desc';
  const flipped = filters.dir === 'asc' ? 'desc' : 'asc';
  const dir = filters.sort === key ? flipped : firstDirection;
  return `/screener?${filtersToQuery(filters, { sort: key, dir })}`;
}

function sortArrow(filters: ScreenerFilters, key: SortKey): string {
  if (filters.sort !== key) return '';
  return filters.dir === 'asc' ? ' ▲' : ' ▼';
}

function billions(value: number | null): string {
  if (value === null) return '-';
  if (value >= 1e9) return `${formatNumber(value / 1e9, 1)} bn`;
  return `${formatNumber(value / 1e6, 0)} mn`;
}

function times(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}x`;
}

function changeClass(value: number | null): string {
  if (value === null || value === 0) return '';
  return value > 0 ? 'text-up' : 'text-down';
}

function Cell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <td className={`table-cell whitespace-nowrap text-right ${className}`}>{children}</td>;
}

function RowView({ row, owned }: { row: ScreenerRow; owned: boolean }) {
  const epsNote = row.epsBasis === 'annualised' ? 'Part-year profit scaled up to 12 months (less exact)' : undefined;
  const staleNote = row.stale ? `Latest report read is for ${row.periodEnd}, so earnings figures may be out of date` : undefined;
  return (
    <tr className="row-hover border-t" style={{ borderColor: 'var(--line)' }}>
      <td className="table-cell">
        <Link href={`/stocks/${encodeURIComponent(row.symbol)}`} className="font-semibold hover:underline">
          {row.symbol}
        </Link>
        {owned && (
          <span className="ml-1.5 rounded-full bg-blue-600 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-white" title="In your portfolio">
            Yours
          </span>
        )}
        <div className="max-w-[14rem] truncate text-xs muted" title={row.name}>
          {row.name}
          {row.sector && row.sector !== UNKNOWN ? ` · ${row.sector}` : ''}
        </div>
      </td>
      <Cell>{formatNumber(row.price)}</Cell>
      <Cell className={changeClass(row.changePct)}>{formatPercent(row.changePct)}</Cell>
      <Cell>{billions(row.marketCap)}</Cell>
      <Cell className={row.stale ? 'muted' : ''}>
        <span title={staleNote ?? epsNote}>
          {times(row.pe)}
          {row.pe !== null && (row.stale || epsNote) ? '*' : ''}
        </span>
      </Cell>
      <Cell>{times(row.pbv)}</Cell>
      <Cell className={row.epsTtm !== null && row.epsTtm < 0 ? 'text-down' : ''}>{formatNumber(row.epsTtm)}</Cell>
      <Cell>{formatNumber(row.navPerShare)}</Cell>
      <Cell>{row.roePct === null ? '-' : `${formatNumber(row.roePct, 1)}%`}</Cell>
      <Cell className={changeClass(row.profitGrowthPct)}>{row.profitGrowthPct === null ? '-' : formatPercent(row.profitGrowthPct)}</Cell>
      <Cell>{row.dividendYieldPct === null ? '-' : `${formatNumber(row.dividendYieldPct, 1)}%`}</Cell>
      <Cell>{formatNumber(row.betaAspi)}</Cell>
      <Cell>{row.fromHighPct === null ? '-' : formatPercent(row.fromHighPct)}</Cell>
      <Cell>{billions(row.turnoverYtd)}</Cell>
    </tr>
  );
}

export default async function ScreenerPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const filters = parseFilters(params);
  const { client } = await getCurrentUser();
  const today = todaySLT();

  const [sources, { data: holdings }] = await Promise.all([loadScreenerSourcesCached(), client.from('holdings').select('stock_id')]);
  const myStockIds = new Set((holdings ?? []).map((holding) => holding.stock_id as number)); // RLS: only this user's holdings
  const allRows = sources.map((source) => buildScreenerRow(source, today));
  const rows = sortRows(filterRows(allRows, filters, myStockIds), filters.sort, filters.dir);

  const sectors = Array.from(new Set(allRows.map((row) => row.sector).filter((sector): sector is string => Boolean(sector) && sector !== UNKNOWN))).sort();
  const boards = Array.from(new Set(allRows.map((row) => row.board).filter((board): board is string => Boolean(board) && board !== UNKNOWN))).sort();
  const withStats = allRows.filter((row) => row.price !== null).length;
  const fromTradingView = allRows.filter((row) => row.figuresSource === 'tradingview').length;
  const fromReports = allRows.filter((row) => row.figuresSource === 'report').length;
  const hiddenCount = hiddenByDefault(allRows).length;
  const lastUpdate = allRows.map((row) => row.figuresUpdated ?? '').sort().at(-1) || null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Screener</h1>
        <p className="mt-1 text-sm muted">
          Every CSE stock with its key numbers. Search, filter and click a column to sort. Prices come from CSE; P/E, P/BV, EPS, book value,
          ROE and dividend yield come from TradingView once a day after the close. Stocks TradingView does not cover use figures we read
          from the company&apos;s own quarterly report.
        </p>
        <p className="mt-1 text-xs muted">
          {allRows.length} stocks · price data for {withStats} · earnings from TradingView for {fromTradingView}
          {lastUpdate ? ` (updated ${lastUpdate})` : ''} · from quarterly reports for {fromReports} ·{' '}
          <Link href="/compare" className="underline">
            compare two stocks
          </Link>
        </p>
        {fromTradingView === 0 && (
          <p className="mt-1 text-xs muted">
            P/E, P/BV, EPS, book value and dividend yield are empty until the ratios job runs (Admin → TradingView ratios, or daily after
            the close).
          </p>
        )}
      </div>

      {/* next/form: filtering updates the page in place (no full reload) and keeps the scroll position */}
      <Form action="/screener" scroll={false} className="card grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <ClearableSearch name="q" placeholder="Search symbol or name" defaultValue={filters.q} />
        <select name="sector" className="input" defaultValue={filters.sector}>
          <option value="">All sectors</option>
          {sectors.map((sector) => (
            <option key={sector} value={sector}>
              {sector}
            </option>
          ))}
        </select>
        <select name="board" className="input" defaultValue={filters.board}>
          <option value="">All boards</option>
          {boards.map((board) => (
            <option key={board} value={board}>
              {board}
            </option>
          ))}
        </select>
        <select name="size" className="input" defaultValue={filters.size}>
          <option value="">Any size</option>
          {SIZE_BANDS.map((band) => (
            <option key={band.key} value={band.key}>
              {band.label}
            </option>
          ))}
        </select>
        <input name="maxPe" type="number" step="any" min="0" className="input" placeholder="Max P/E" defaultValue={filters.maxPe ?? ''} />
        <input name="maxPbv" type="number" step="any" min="0" className="input" placeholder="Max P/BV" defaultValue={filters.maxPbv ?? ''} />
        <input name="minRoe" type="number" step="any" className="input" placeholder="Min ROE %" defaultValue={filters.minRoe ?? ''} />
        <input name="minDy" type="number" step="any" min="0" className="input" placeholder="Min dividend yield %" defaultValue={filters.minDy ?? ''} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="profitable" value="1" defaultChecked={filters.profitable} />
          Profitable only (EPS above 0)
        </label>
        {myStockIds.size > 0 && (
          <AutoSubmitCheckbox name="mine" defaultChecked={filters.mine}>
            Only my portfolio ({myStockIds.size} stocks)
          </AutoSubmitCheckbox>
        )}
        {hiddenCount > 0 && (
          <AutoSubmitCheckbox name="all" defaultChecked={filters.showAll}>
            Show all CSE securities (+{hiddenCount} preference shares, rights and others not on TradingView)
          </AutoSubmitCheckbox>
        )}
        <input type="hidden" name="sort" value={filters.sort} />
        <input type="hidden" name="dir" value={filters.dir} />
        <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
          <FilterSubmitButton>
            Apply filters
          </FilterSubmitButton>
          <Link href="/screener" className="btn">
            Reset
          </Link>
        </div>
      </Form>

      <div className="flex flex-wrap gap-2 text-sm">
        <span className="self-center muted">Try:</span>
        {PRESETS.map((preset) => (
          <Link key={preset.label} href={`/screener?${preset.query}`} className="btn">
            {preset.label}
          </Link>
        ))}
      </div>

      <ValuationScatter
        rows={rows.map((row) => ({
          symbol: row.symbol,
          name: row.name,
          sector: row.sector,
          pe: row.pe,
          pbv: row.pbv,
          roePct: row.roePct,
          dividendYieldPct: row.dividendYieldPct,
          marketCap: row.marketCap,
          mine: myStockIds.has(row.id),
        }))}
      />

      {/* Scrolls inside the card so the column headers can stay visible. */}
      <section className="card max-h-[75vh] overflow-auto p-0">
        <table className="sticky-head table-pinned w-full">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.key} title={column.hint} className={`table-cell whitespace-nowrap font-semibold ${column.numeric ? 'text-right' : ''}`}>
                  <Link href={sortLink(filters, column.key)} className="hover:underline">
                    {column.label}
                    {sortArrow(filters, column.key)}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <RowView key={row.id} row={row} owned={myStockIds.has(row.id)} />
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm muted">No stocks match these filters.</p>}
      </section>
      <p className="text-xs muted">
        {rows.length} shown. * = less exact: the latest report is old, or part-year profit was scaled up to 12 months (hover for details).
        Figures from TradingView or read by an AI from PDF reports can be wrong; check the company&apos;s quarterly report (linked on the
        stock page) before you rely on them.
      </p>

      <section className="card">
        <h2 className="mb-2 font-semibold">What these numbers mean</h2>
        <dl className="grid gap-3 text-sm md:grid-cols-2">
          {GLOSSARY.map((entry) => (
            <div key={entry.term}>
              <dt className="font-medium">{entry.term}</dt>
              <dd className="muted">{entry.meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
