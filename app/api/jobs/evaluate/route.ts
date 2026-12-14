// Job: checks old signals against what the price did vs the ASPI (5 and 20 days) -> prediction_outcomes, then re-learns the score weights and the AI nudge.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { loadCloseBars } from '@/lib/db/history';
import { addDays, todaySLT } from '@/lib/dates';
import { gradeSignal, holdBandPct } from '@/lib/scoring/scores';
import { refreshCalibration } from '@/lib/scoring/calibration-store';

export const maxDuration = 60;

const LOOKBACK_DAYS = 45;
const ANALYSIS_PAGE_SIZE = 1000;
const MAX_ANALYSIS_PAGES = 20;
const HORIZONS = { oneDay: 1, fiveDay: 5, twentyDay: 20 };

interface CloseRow {
  trade_date: string;
  close: number;
}

// Return from the analysis date's close to the close N trading days later (null if not there yet).
function returnAfter(closes: CloseRow[], analysisDate: string, tradingDays: number): number | null {
  const startIndex = closes.findIndex((row) => row.trade_date >= analysisDate);
  if (startIndex === -1) return null;
  const endRow = closes[startIndex + tradingDays];
  if (!endRow || !closes[startIndex].close) return null;
  return Math.round(((endRow.close - closes[startIndex].close) / closes[startIndex].close) * 10000) / 100;
}

// Scores analyses that are 1, 5 and 20 trading days old. Re-checks until the 20-day result exists.
const handler = createJobRoute('evaluate', async () => {
  const db = getServiceClient();
  const since = addDays(todaySLT(), -LOOKBACK_DAYS);

  // Paged: 45 days of signals passes Supabase's 1000-row limit once about 30 stocks are tracked.
  const analyses: any[] = [];
  for (let page = 0; page < MAX_ANALYSIS_PAGES; page++) {
    const { data } = await db
      .from('stock_analysis')
      .select('id, stock_id, analysis_date, signal, atr:inputs_snapshot->indicators->atr14, close:inputs_snapshot->price->last_close, prediction_outcomes(ret_20d)')
      .gte('analysis_date', since)
      .order('id', { ascending: true })
      .range(page * ANALYSIS_PAGE_SIZE, (page + 1) * ANALYSIS_PAGE_SIZE - 1);
    analyses.push(...(data ?? []));
    if (!data || data.length < ANALYSIS_PAGE_SIZE) break;
  }

  const open = analyses.filter((analysis: any) => {
    const outcome = Array.isArray(analysis.prediction_outcomes) ? analysis.prediction_outcomes[0] : analysis.prediction_outcomes;
    return !outcome || outcome.ret_20d === null;
  });
  if (open.length === 0) return { processed: 0 };

  const stockIds = Array.from(new Set(open.map((analysis: any) => analysis.stock_id as number)));
  // One paged read for every stock instead of one request per stock.
  const bars = await loadCloseBars(db, stockIds, since);
  const closesByStock = new Map<number, CloseRow[]>();
  for (const [stockId, stockBars] of bars) closesByStock.set(stockId, stockBars.map((bar) => ({ trade_date: bar.trade_date, close: bar.close })));
  const { data: aspiData } = await db.from('index_daily').select('trade_date, value').eq('index_code', 'ASPI').gte('trade_date', since).order('trade_date', { ascending: true });
  const aspiCloses = (aspiData ?? []).map((row) => ({ trade_date: row.trade_date, close: Number(row.value) }));

  const outcomes = [];
  for (const analysis of open as any[]) {
    const closes = closesByStock.get(analysis.stock_id) ?? [];
    const ret1 = returnAfter(closes, analysis.analysis_date, HORIZONS.oneDay);
    if (ret1 === null) continue; // too early to score anything

    const ret5 = returnAfter(closes, analysis.analysis_date, HORIZONS.fiveDay);
    const ret20 = returnAfter(closes, analysis.analysis_date, HORIZONS.twentyDay);
    const aspi5 = returnAfter(aspiCloses, analysis.analysis_date, HORIZONS.fiveDay);
    const aspi20 = returnAfter(aspiCloses, analysis.analysis_date, HORIZONS.twentyDay);
    // A HOLD counts as right if the stock stayed within a band set by its own volatility (ATR on the analysis day).
    const atr = analysis.atr === null || analysis.atr === undefined ? null : Number(analysis.atr);
    const close = analysis.close === null || analysis.close === undefined ? null : Number(analysis.close);
    outcomes.push({
      analysis_id: analysis.id,
      ret_1d: ret1,
      ret_5d: ret5,
      ret_20d: ret20,
      aspi_ret_5d: aspi5,
      // Graded on the return beyond the ASPI, so a rising market does not make every BUY look right.
      hit_5d: gradeSignal(analysis.signal, ret5, aspi5, holdBandPct(atr, close, HORIZONS.fiveDay)),
      hit_20d: gradeSignal(analysis.signal, ret20, aspi20, holdBandPct(atr, close, HORIZONS.twentyDay)),
      evaluated_at: new Date().toISOString(),
    });
  }
  // One write for all outcomes instead of one per analysis.
  const { error } = outcomes.length > 0 ? await db.from('prediction_outcomes').upsert(outcomes) : { error: null };
  if (error) throw new Error(`Saving outcomes failed: ${error.message}`);

  // Re-learn the weights and confidence from all scored signals. An extra: never fails the job (e.g. before migration 0014).
  let note = `${outcomes.length} outcomes saved`;
  try {
    const calibration = await refreshCalibration(db);
    note += `; calibration from ${calibration.samples} signals`;
  } catch (calibrationError) {
    console.error('calibration', calibrationError);
  }
  return { processed: outcomes.length, note };
});

export { handler as GET, handler as POST };
