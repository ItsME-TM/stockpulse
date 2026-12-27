// Job: checks old signals against what the price did vs the ASPI (5 and 20 days, dividends and splits counted) -> prediction_outcomes, then re-learns the score weights and the AI nudge.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { addDays, todaySLT } from '@/lib/dates';
import { gradeSignal, holdBandPct } from '@/lib/scoring/scores';
import { refreshCalibration } from '@/lib/scoring/calibration-store';
import { DatedPrices, marketWindow, returnOver } from '@/lib/scoring/total-return';
import { loadTotalReturns } from '@/lib/scoring/total-return-load';

export const maxDuration = 60;

const LOOKBACK_DAYS = 90;
const PRICE_LEAD_DAYS = 30; // finds the last price of a stock that did not trade on the signal's day
const ANALYSIS_PAGE_SIZE = 1000;
const MAX_ANALYSIS_PAGES = 20;
const HORIZONS = { oneDay: 1, fiveDay: 5, twentyDay: 20 };

// Scores analyses that are 1, 5 and 20 trading days old. Splits and dividends are undone first (total-return.ts).
const handler = createJobRoute('evaluate', async () => {
  const db = getServiceClient();
  const since = addDays(todaySLT(), -LOOKBACK_DAYS);

  // Paged: 90 days of signals pass Supabase's 1000-row limit once about 16 stocks are tracked.
  const analyses: any[] = [];
  for (let page = 0; page < MAX_ANALYSIS_PAGES; page++) {
    const { data, error: analysesError } = await db
      .from('stock_analysis')
      .select('id, stock_id, analysis_date, signal, atr:inputs_snapshot->indicators->atr14, close:inputs_snapshot->price->last_close')
      .gte('analysis_date', since)
      .order('id', { ascending: true })
      .range(page * ANALYSIS_PAGE_SIZE, (page + 1) * ANALYSIS_PAGE_SIZE - 1);
    if (analysesError) throw new Error(`Loading signals failed: ${analysesError.message}`);
    analyses.push(...(data ?? []));
    if (!data || data.length < ANALYSIS_PAGE_SIZE) break;
  }

  if (analyses.length === 0) return { processed: 0 };

  // Every signal in the window is scored again, not only new ones: a split or dividend recorded late then corrects
  // results that were already saved.
  const pricesSince = addDays(since, -PRICE_LEAD_DAYS);
  const stockIds = Array.from(new Set(analyses.map((analysis: any) => analysis.stock_id as number)));
  const [returnsByStock, { data: aspiData, error: aspiError }] = await Promise.all([
    loadTotalReturns(db, stockIds, pricesSince),
    db.from('index_daily').select('trade_date, value').eq('index_code', 'ASPI').gte('trade_date', since).order('trade_date', { ascending: true }),
  ]);
  if (aspiError) throw new Error(`Loading the ASPI failed: ${aspiError.message}`);
  const aspi: DatedPrices = (aspiData ?? []).filter((row) => row.value !== null).map((row) => [row.trade_date, Number(row.value)]);
  const calendar = aspi.map(([date]) => date);

  const outcomes = [];
  for (const analysis of analyses) {
    const prices = returnsByStock.get(analysis.stock_id) ?? [];
    const windowOf = (tradingDays: number) => marketWindow(calendar, analysis.analysis_date, tradingDays);
    if (!windowOf(HORIZONS.oneDay)) continue; // too early to score anything

    // Stock and ASPI over exactly the same days, also for shares that do not trade every day.
    const ret1 = returnOver(prices, windowOf(HORIZONS.oneDay));
    const ret5 = returnOver(prices, windowOf(HORIZONS.fiveDay));
    const ret20 = returnOver(prices, windowOf(HORIZONS.twentyDay));
    const aspi5 = returnOver(aspi, windowOf(HORIZONS.fiveDay));
    const aspi20 = returnOver(aspi, windowOf(HORIZONS.twentyDay));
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
