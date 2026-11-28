// GET /api/export?kind=trades|journal|holdings|tax: downloads your data as a CSV file.
import { NextRequest, NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/db/session';
import { todaySLT } from '@/lib/dates';
import { loadPerformance, TransactionView } from '@/lib/performance/load';
import { realizedSummary, taxYearOf, taxYearRows } from '@/lib/performance/realized';
import { CsvValue, toCsv } from '@/lib/export/csv';

export const dynamic = 'force-dynamic';

type ExportKind = 'trades' | 'journal' | 'holdings' | 'tax';
const KINDS: ExportKind[] = ['trades', 'journal', 'holdings', 'tax'];
const WHOLE_RUPEES = 0;

function oldestFirst(transactions: TransactionView[]): TransactionView[] {
  return [...transactions].reverse();
}

async function tradesCsv(client: SupabaseClient): Promise<string> {
  const { transactions } = await loadPerformance(client);
  const rows = oldestFirst(transactions);
  const profitById = new Map(realizedSummary(rows).sells.map((sell) => [sell.transactionId, sell.profitRs]));
  const lines: CsvValue[][] = rows.map((row) => {
    const profit = profitById.get(row.id);
    return [row.tradeDate, row.symbol, row.kind, row.quantity, row.price, row.fees, row.amount, row.costBasis, profit ?? null, row.targetPrice, row.stopPrice, row.notes];
  });
  return toCsv(['date', 'symbol', 'kind', 'quantity', 'price', 'fees', 'dividend_rs', 'cost_per_share', 'realized_profit_rs', 'target_price', 'stop_price', 'notes'], lines);
}

async function journalCsv(client: SupabaseClient): Promise<string> {
  const { journal } = await loadPerformance(client);
  const lines: CsvValue[][] = journal.map((entry) => [
    entry.trade.tradeDate,
    entry.trade.symbol,
    entry.trade.kind,
    entry.trade.price,
    entry.trade.notes,
    entry.signalThen,
    ...entry.horizons.map((horizon) => horizon.stockPct),
    entry.nowPct,
    entry.verdict,
  ]);
  return toCsv(['date', 'symbol', 'kind', 'price', 'your_reason', 'ai_signal_then', 'pct_1_month', 'pct_3_months', 'pct_6_months', 'pct_now', 'verdict'], lines);
}

// Same columns the Portfolio CSV import reads, so the file can be imported again.
async function holdingsCsv(client: SupabaseClient): Promise<string> {
  const { data } = await client.from('holdings').select('quantity, avg_cost, target_pct, stocks(symbol)').order('stock_id');
  const lines: CsvValue[][] = (data ?? []).map((row: any) => {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    return [stock?.symbol ?? '?', Number(row.quantity), Number(row.avg_cost), row.target_pct === null ? null : Number(row.target_pct)];
  });
  return toCsv(['symbol', 'quantity', 'avg_cost', 'target_pct'], lines);
}

// One row per Sri Lankan tax year (1 April - 31 March): dividends received, before tax, tax withheld, banked profit, fees.
async function taxCsv(client: SupabaseClient): Promise<string> {
  const { transactions } = await loadPerformance(client);
  const rows = taxYearRows(realizedSummary(oldestFirst(transactions), taxYearOf));
  const round = (value: number) => Number(value.toFixed(WHOLE_RUPEES));
  const lines: CsvValue[][] = rows.map((row) => [row.year, round(row.dividendsRs), round(row.dividendsGrossRs), round(row.dividendTaxRs), round(row.realizedRs), round(row.feesRs), row.sells]);
  return toCsv(['tax_year', 'dividends_received_rs', 'dividends_before_tax_rs', 'tax_withheld_rs', 'realized_profit_rs', 'fees_rs', 'sells'], lines);
}

// /api/export?kind=trades|journal|holdings|tax : a CSV download of the signed-in user's own data (RLS applies).
export async function GET(request: NextRequest) {
  const { client, user } = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const kind = request.nextUrl.searchParams.get('kind') as ExportKind;
  if (!KINDS.includes(kind)) return NextResponse.json({ error: `kind must be one of ${KINDS.join(', ')}` }, { status: 400 });

  let body = '';
  if (kind === 'trades') body = await tradesCsv(client);
  if (kind === 'journal') body = await journalCsv(client);
  if (kind === 'holdings') body = await holdingsCsv(client);
  if (kind === 'tax') body = await taxCsv(client);

  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="stockpulse-${kind}-${todaySLT()}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
