// Job: scores each tracked stock (technical + news + mood + company facts, learned weights) and asks the LLM for a signal and reasons -> stock_analysis.
import { createJobRoute } from '@/lib/jobs/runner';
import { clearCache, ANALYSIS_TAG } from '@/lib/db/cache';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStocks } from '@/lib/db/tracked';
import { todaySLT } from '@/lib/dates';
import { dailyBudget } from '@/lib/llm/budget';
import { BudgetExhaustedError, askJsonRace } from '@/lib/llm/openrouter';
import { Deadline, OutOfTimeError } from '@/lib/jobs/deadline';
import { RACE_CALL_LIMIT_MS, RACE_MODELS } from '@/lib/jobs/ai-pace';
import { finishWithin, RaceGate, runPool } from '@/lib/jobs/ai-pool';
import { ANALYST_SYSTEM } from '@/lib/llm/prompts/prompts';
import { StockAnalysisOutput, stockAnalysisBatchSchema } from '@/lib/llm/schemas';
import { confidence, confidenceCeiling, finalScore, holdBandPct, MAX_SCALED_ADJUSTMENT, quantScore, signalFromScore } from '@/lib/scoring/scores';
import { buildStockInputs, StockInputs } from '@/lib/scoring/stock-inputs';
import { percentChange } from '@/lib/indicators/compute';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { loadCalibration } from '@/lib/scoring/calibration-store';
import { loadFactsContext } from '@/lib/scoring/facts-load';
import { calibrateConfidence, Calibration, QUANT_ONLY_MODEL, scaleForModel } from '@/lib/scoring/calibration';
import { noSignalFirst } from '@/lib/jobs/catch-up';

export const maxDuration = 300; // the most Vercel's free plan allows; at 60 s, 22 stocks were left unanalysed on 2026-12-16

const BIG_BUDGET_THRESHOLD = 500; // after the $10 top-up: one stock per call for better quality
const STOCKS_PER_CALL_SMALL_BUDGET = 4;
const MAX_BATCHES_PER_RUN = 40; // with 300 s a run can cover every tracked stock
// Up to 4 stocks in progress at once, each asking 3 models (askJsonRace). A lane takes the next stock as soon as its
// last one is saved, so one slow model no longer holds up the others (2 at once in waves did ~2 stocks a minute on
// 2026-12-17). Race starts stay at least 9 s apart across lanes (RaceGate), so requests stay under ~20 a minute.
const ANALYSIS_LANES = 4;
// Time plan inside Vercel's 300 s (a run on 2026-12-17 was stopped at 300 s with only ~15 s of slack):
// - work window 255 s from the start of the job; AI calls are cut at the end of it (less ~6 s to save results)
// - no new stock is sent to the AI with less than 45 s left (free models take 10-40 s; a later start is usually wasted)
// - at 270 s the job returns whatever is saved, whatever is still waiting (the next run continues)
const ANALYSIS_WORK_MS = 255_000;
const MIN_TIME_FOR_RACE_MS = 45_000;
const ANALYSIS_HARD_STOP_MS = 270_000;
const HARD_STOP_NOTE = "stopped early to stay inside the server's time limit; the next run continues";
const ATR_BAND_MULTIPLIER = 2;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

async function loadMarketMood(): Promise<number> {
  const db = getServiceClient();
  const { data } = await db.from('market_brief').select('mood_score').order('brief_date', { ascending: false }).limit(1).maybeSingle();
  return Number(data?.mood_score ?? 0);
}

async function loadAspiReturn20d(): Promise<number | null> {
  const db = getServiceClient();
  const { data } = await db.from('index_daily').select('trade_date, value').eq('index_code', 'ASPI').order('trade_date', { ascending: false }).limit(21);
  const rows = (data ?? []).reverse().map((row) => ({ trade_date: row.trade_date, open: null, high: null, low: null, volume: null, close: Number(row.value) }));
  return percentChange(rows, 20);
}

function buildRow(inputs: StockInputs, analysisDate: string, llm: StockAnalysisOutput | null, model: string, calibration: Calibration) {
  const { buy, strongBuy, sell, strongSell } = calibration.thresholds;
  const thresholds = { buy, strongBuy, sell, strongSell };
  const requestedAdjustment = llm?.score_adjustment ?? 0;
  // Learned from past results: a nudge that has tracked the market-beating return keeps (or grows) its size, noise shrinks.
  const nudgeScale = llm ? scaleForModel(calibration.nudge, model) : 1;
  const adjustment = requestedAdjustment * nudgeScale;
  const mood = (inputs.prompt.computed_scores as { market_mood: number }).market_mood;
  const quant = quantScore(inputs.technical, inputs.news, mood, calibration.weights, inputs.facts);
  const final = finalScore(quant, adjustment, MAX_SCALED_ADJUSTMENT);
  // Capped for thinly traded stocks: a few trades move their price, whatever the chart or news say.
  const computedConfidence = confidence(final, inputs.coverage, inputs.articlesIn14Days, inputs.dataAgeDays, inputs.avgTurnoverRs);
  const rawConfidence = llm ? Math.min(computedConfidence, round2((computedConfidence + llm.confidence) / 2 + 0.05)) : computedConfidence;
  // Adjusted by how often past signals at this confidence were right; the raw value is kept for the next calibration.
  // ...but never above the thin-news / thin-trading caps (calibration could otherwise lift it past them).
  const blendedConfidence = Math.min(calibrateConfidence(rawConfidence, calibration.confidenceMap), confidenceCeiling(inputs.articlesIn14Days, inputs.avgTurnoverRs));
  const computedScores = {
    ...(inputs.prompt.computed_scores as Record<string, unknown>),
    weights: calibration.weights,
    raw_confidence: rawConfidence,
    // The nudge as the LLM asked for it and the multiplier used, so the next calibration measures the LLM itself.
    llm_adjustment: llm ? requestedAdjustment : null,
    nudge_scale: llm ? nudgeScale : null,
    // How calm a HOLD must stay vs the ASPI to count as right, from this stock's volatility (also re-derived by evaluate).
    hold_band_5d: holdBandPct(inputs.atr14, inputs.lastClose, 5),
    hold_band_20d: holdBandPct(inputs.atr14, inputs.lastClose, 20),
    thresholds, // the BUY / SELL levels used (learned from past results; defaults +-20 / +-50)
  };
  const atrBand = inputs.atr14 !== null ? inputs.atr14 * ATR_BAND_MULTIPLIER : null;

  return {
    stock_id: inputs.stockId,
    analysis_date: analysisDate,
    signal: signalFromScore(final, thresholds), // the signal comes from the score, never straight from the LLM
    confidence: blendedConfidence,
    quant_score: round2(quant),
    final_score: round2(final),
    news_summary: llm?.news_summary ?? (inputs.articlesIn14Days === 0 ? 'No relevant news in the last 14 days.' : 'LLM summary unavailable; score uses stored article sentiment.'),
    outlook: llm?.outlook ?? 'Quant-only analysis (LLM budget or model unavailable).',
    bull_points: llm?.bull_points ?? [],
    bear_points: llm?.bear_points ?? [],
    risks: llm?.risks ?? [],
    action_for_holder: llm?.action_for_holder ?? null,
    action_for_new_buyer: llm?.action_for_new_buyer ?? null,
    support: llm?.support ?? (inputs.lastClose !== null && atrBand !== null ? round2(inputs.lastClose - atrBand) : null),
    resistance: llm?.resistance ?? (inputs.lastClose !== null && atrBand !== null ? round2(inputs.lastClose + atrBand) : null),
    inputs_snapshot: { ...inputs.prompt, computed_scores: computedScores, article_ids: inputs.articleIds },
    model,
  };
}

interface BatchOutcome {
  results: Map<string, StockAnalysisOutput>;
  model: string;
  called: boolean;
  outOfTime: boolean;
  budgetStopped: boolean;
  note?: string;
}

// One LLM call for a batch of stocks. Never throws: a failure becomes quant-only rows (or a retry next run when out of time).
async function analyseBatch(inputsList: StockInputs[], deadline: Deadline, calibration: Calibration, signal: AbortSignal): Promise<BatchOutcome> {
  try {
    // Models whose nudges helped in past results are tried first; ones that clearly hurt are skipped when others are free.
    const reply = await askJsonRace(ANALYST_SYSTEM, JSON.stringify({ stocks: inputsList.map((inputs) => inputs.prompt) }), stockAnalysisBatchSchema, deadline, {
      parallel: RACE_MODELS,
      callLimitMs: RACE_CALL_LIMIT_MS,
      choice: { prefer: calibration.nudge.preferredModels, avoid: calibration.nudge.avoidModels },
      signal,
    });
    return { results: new Map(reply.data.results.map((result) => [result.symbol, result])), model: reply.model, called: true, outOfTime: false, budgetStopped: false };
  } catch (error) {
    const empty = { results: new Map<string, StockAnalysisOutput>(), model: QUANT_ONLY_MODEL, called: true };
    if (error instanceof OutOfTimeError) return { ...empty, outOfTime: true, budgetStopped: false, note: error.message };
    const budgetStopped = error instanceof BudgetExhaustedError;
    const note = budgetStopped ? 'LLM budget exhausted: saved quant-only signals' : `LLM failed: ${error instanceof Error ? error.message : 'unknown'}`.slice(0, 300);
    return { ...empty, outOfTime: false, budgetStopped, note };
  }
}

// Hybrid: deterministic quant score first, then a bounded (+-15) LLM adjustment, scaled by how well past nudges worked.
// ?final=1 : the evening catch-up pass. If the AI is still too slow, stocks that would otherwise have no signal
// today get a quant-only one (no AI nudge) instead of nothing.
const handler = createJobRoute(
  'analyze-stocks',
  async (request) => {
    const finalPass = request.nextUrl.searchParams.get('final') === '1';
    const startedAt = Date.now();
    const deadline = new Deadline(ANALYSIS_WORK_MS);
    const stopAll = new AbortController(); // cancels the AI calls still waiting at the hard stop
    const db = getServiceClient();
    const today = todaySLT();
    const tracked = await getTrackedStocks();

    const { data: existing } = await db.from('stock_analysis').select('stock_id, model').eq('analysis_date', today);
    const doneWithLlm = new Set((existing ?? []).filter((row) => row.model !== QUANT_ONLY_MODEL).map((row) => row.stock_id));
    const hasQuantOnly = new Set((existing ?? []).filter((row) => row.model === QUANT_ONLY_MODEL).map((row) => row.stock_id));
    const pending = noSignalFirst(
      tracked.filter((stock) => !doneWithLlm.has(stock.id)),
      hasQuantOnly,
    );

    const [marketMood, aspiReturn20d, macroEvents, calibration, facts] = await Promise.all([
      loadMarketMood(),
      loadAspiReturn20d(),
      loadRecentMacroEvents(db),
      loadCalibration(db),
      loadFactsContext(db, pending.map((stock) => stock.id)),
    ]);
    const stocksPerCall = dailyBudget() >= BIG_BUDGET_THRESHOLD ? 1 : STOCKS_PER_CALL_SMALL_BUDGET;

    let processed = 0;
    let llmCalls = 0;
    let note: string | undefined;
    let budgetStopped = false;
    let outOfTime = false;
    let hardStopped = false;

    const batches: (typeof pending)[] = [];
    for (let batchIndex = 0; batchIndex < MAX_BATCHES_PER_RUN; batchIndex++) {
      const batchStocks = pending.slice(batchIndex * stocksPerCall, (batchIndex + 1) * stocksPerCall);
      if (batchStocks.length === 0) break;
      batches.push(batchStocks);
    }

    const gate = new RaceGate(deadline, MIN_TIME_FOR_RACE_MS);
    const shouldStop = () => budgetStopped || outOfTime || hardStopped;

    // One stock (or batch): build its inputs, wait for its race slot, ask the models, save the row straight away.
    const analyseAndSave = async (batchStocks: (typeof pending)[number][]) => {
      const built = await Promise.all(
        batchStocks.map((stock) => buildStockInputs(stock, marketMood, aspiReturn20d, macroEvents, facts.byStock.get(stock.id) ?? null, facts.flows)),
      );
      const inputsList = built.filter((inputs) => inputs.hasPrices);
      if (inputsList.length === 0 || shouldStop()) return;
      if (!(await gate.next())) {
        outOfTime = true; // too little time for another race: the next run continues
        note ??= 'time limit reached; the next run continues';
        return;
      }
      if (shouldStop()) return;

      const outcome = await analyseBatch(inputsList, deadline, calibration, stopAll.signal);
      if (hardStopped) return; // the job has already returned
      if (outcome.called) llmCalls += 1;
      if (outcome.outOfTime) {
        outOfTime = true;
        note = outcome.note;
        // Main run: no quant-only rows for these stocks; they get a real LLM try in the catch-up pass.
        // Catch-up pass: this was the last try today, so save quant-only rows rather than leave them blank.
        if (!finalPass) return;
      }
      if (outcome.budgetStopped) budgetStopped = true;
      if (outcome.note) note = outcome.note;
      for (const inputs of inputsList) {
        const llmResult = outcome.results.get(inputs.symbol) ?? null;
        if (!llmResult && hasQuantOnly.has(inputs.stockId)) continue; // nothing new to save
        const row = buildRow(inputs, today, llmResult, llmResult ? outcome.model : QUANT_ONLY_MODEL, calibration);
        const { error } = await db.from('stock_analysis').upsert(row, { onConflict: 'stock_id,analysis_date' });
        if (!error) {
          processed += 1;
          if (!llmResult) hasQuantOnly.add(inputs.stockId);
          else doneWithLlm.add(inputs.stockId);
        }
      }
    };

    const hardStopInMs = ANALYSIS_HARD_STOP_MS - (Date.now() - startedAt);
    await finishWithin(runPool(batches, ANALYSIS_LANES, analyseAndSave, shouldStop), hardStopInMs, () => {
      hardStopped = true;
      stopAll.abort();
      note = HARD_STOP_NOTE;
    });

    if (processed > 0) clearCache(ANALYSIS_TAG);
    const remaining = tracked.filter((stock) => !doneWithLlm.has(stock.id)).length;
    return { processed, remaining, llmCalls, note };
  },
  { tradingDayOnly: true },
);

export { handler as GET, handler as POST };
