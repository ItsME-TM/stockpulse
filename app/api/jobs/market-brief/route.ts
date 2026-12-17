// Job: the daily market brief, headline, summary and mood from market news and index moves (LLM).
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, minutesOfDaySLT, todaySLT } from '@/lib/dates';
import { askJsonRace } from '@/lib/llm/openrouter';
import { Deadline } from '@/lib/jobs/deadline';
import { BRIEF_SYSTEM } from '@/lib/llm/prompts/prompts';
import { marketBriefSchema } from '@/lib/llm/schemas';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { eventLabel } from '@/lib/macro/factors';
import { postCloseStartIso } from '@/lib/jobs/catch-up';
import { lateBriefMessage } from '@/lib/notify/digest';
import { sendTelegram, telegramConfigured } from '@/lib/notify/telegram';
import { resolveOwner } from '@/lib/db/owner';
import { pushNote, pushToOwner } from '@/lib/push/send';
import { briefPush } from '@/lib/push/messages';

// Longer than the other jobs: the brief is one answer that has to arrive, and free models can take a minute when busy.
// Vercel allows up to 300 s even on the free plan; that leaves room for a slow model and a backup.
export const maxDuration = 300; // the most Vercel's free plan allows
const BRIEF_JOB_TIME_MS = 285_000; // ~15 s of the 300 s kept for startup and saving
const BRIEF_PARALLEL_MODELS = 3; // asked at once; the first valid answer wins
const BRIEF_CALL_LIMIT_MS = 120_000; // each model gets up to 2 minutes, leaving time for a backup model

const MOOD_BASE: Record<string, number> = { bullish: 0.5, neutral: 0, bearish: -0.5 };
const MAX_INDEX_NUDGE = 0.3;
const MARKET_NEWS_DAYS = 3;
const MAX_MARKET_ITEMS = 12;

async function loadBreadth(): Promise<{ advancers: number; decliners: number; unchanged: number } | null> {
  const db = getServiceClient();
  const { data: dates } = await db.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1);
  const latestDate = dates?.[0]?.trade_date;
  if (!latestDate) return null;
  const { data: prior } = await db.from('price_daily').select('trade_date').lt('trade_date', latestDate).order('trade_date', { ascending: false }).limit(1);
  const priorDate = prior?.[0]?.trade_date;
  if (!priorDate) return null;

  const { data: rows } = await db.from('price_daily').select('stock_id, trade_date, close').in('trade_date', [latestDate, priorDate]);
  const latest = new Map<number, number>();
  const earlier = new Map<number, number>();
  for (const row of rows ?? []) {
    (row.trade_date === latestDate ? latest : earlier).set(row.stock_id, Number(row.close));
  }
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  for (const [stockId, close] of latest) {
    const before = earlier.get(stockId);
    if (before === undefined) continue;
    if (close > before) advancers += 1;
    else if (close < before) decliners += 1;
    else unchanged += 1;
  }
  return { advancers, decliners, unchanged };
}

// GitHub can start the morning run hours late; a "what to expect today" brief after 10:00 SLT is stale.
const PRE_OPEN_CUTOFF_MINUTES = 10 * 60;

async function hasPostCloseBrief(today: string): Promise<boolean> {
  const db = getServiceClient();
  const { data } = await db
    .from('job_runs')
    .select('id')
    .eq('job', 'market-brief')
    .eq('status', 'ok')
    .gte('items_processed', 1)
    .gte('started_at', postCloseStartIso(today))
    .limit(1);
  return (data ?? []).length > 0;
}

// The brief is already saved, so a Telegram problem only goes in the note instead of failing the job.
async function sendLateBriefToTelegram(today: string, brief: { headline: string; summary: string; mood: string }): Promise<string> {
  if (!telegramConfigured()) return 'Telegram not configured; brief not sent';
  try {
    await sendTelegram(lateBriefMessage(today, brief));
    return 'brief sent to Telegram';
  } catch (error) {
    return `brief saved but not sent to Telegram: ${error instanceof Error ? error.message : 'unknown'}`.slice(0, 200);
  }
}

// Telegram gets the whole brief; the phone gets the headline (the brief is also on the Dashboard). Never throws.
async function sendLateBrief(today: string, brief: { headline: string; summary: string; mood: string }): Promise<string> {
  const telegram = await sendLateBriefToTelegram(today, brief);
  const owner = await resolveOwner(getServiceClient()).catch(() => null);
  const push = await pushToOwner(owner, 'digests', briefPush(brief));
  return `${telegram}${pushNote(push)}`;
}

// ?mode=pre : "what to expect today" before the open. Default: post-close brief.
// ?catchup=1 : the evening catch-up pass; only writes the post-close brief if the earlier try didn't.
// Running out of time (slow free AI) is handled by the job runner: it logs 'incomplete' and asks to be called again.
const handler = createJobRoute('market-brief', async (request) => {
  const deadline = new Deadline(BRIEF_JOB_TIME_MS);
  const db = getServiceClient();
  const today = todaySLT();
  const mode = request.nextUrl.searchParams.get('mode') === 'pre' ? 'pre-open' : 'post-close';
  const force = request.nextUrl.searchParams.get('force') === '1';
  const catchUp = request.nextUrl.searchParams.get('catchup') === '1';
  if (mode === 'pre-open' && !force && minutesOfDaySLT() > PRE_OPEN_CUTOFF_MINUTES) {
    return { processed: 0, note: 'pre-open brief skipped: the market is already open' };
  }
  if (catchUp && mode === 'post-close' && (await hasPostCloseBrief(today))) {
    return { processed: 0, note: 'catch-up skipped: the post-close brief is already saved' };
  }

  const { data: indexRows } = await db
    .from('index_daily')
    .select('index_code, trade_date, value, change_pct, turnover, foreign_net')
    .order('trade_date', { ascending: false })
    .limit(10);
  const breadth = await loadBreadth();

  const since = addDays(today, -MARKET_NEWS_DAYS);
  const { data: marketNews } = await db
    .from('news_articles')
    .select('title, source, published_at, article_summaries!inner(summary, sentiment, impact)')
    .eq('scope', 'market')
    .gte('published_at', since)
    .order('published_at', { ascending: false })
    .limit(MAX_MARKET_ITEMS);

  const macroEvents = await loadRecentMacroEvents(db, MARKET_NEWS_DAYS);

  const { data: yesterdayBrief } = await db.from('market_brief').select('headline, mood, drivers').lt('brief_date', today).order('brief_date', { ascending: false }).limit(1).maybeSingle();

  const userPrompt = JSON.stringify({
    mode,
    date: today,
    last_trading_date: indexRows?.[0]?.trade_date ?? null,
    indices_recent: indexRows ?? [],
    breadth,
    market_news_last_3_days: marketNews ?? [],
    previous_brief: yesterdayBrief,
    macro_events: macroEvents.map((event) => ({ date: event.event_date, event: eventLabel(event.factor_key, event.direction), source_title: event.title })),
  });

  const { data, model } = await askJsonRace(BRIEF_SYSTEM, userPrompt, marketBriefSchema, deadline, {
    parallel: BRIEF_PARALLEL_MODELS,
    callLimitMs: BRIEF_CALL_LIMIT_MS,
  });

  const aspiToday = (indexRows ?? []).find((row) => row.index_code === 'ASPI');
  const nudge = Math.max(-MAX_INDEX_NUDGE, Math.min(MAX_INDEX_NUDGE, Number(aspiToday?.change_pct ?? 0) / 4));
  const moodScore = Math.round((MOOD_BASE[data.mood] + nudge) * 100) / 100;

  const { error: briefError } = await db.from('market_brief').upsert({
    brief_date: today,
    headline: data.headline,
    summary: data.summary,
    mood: data.mood,
    mood_score: Math.max(-1, Math.min(1, moodScore)),
    drivers: data.drivers,
    sectors_to_watch: data.sectors_to_watch,
    model,
  });
  throwIfWriteFailed(briefError, 'Saving market brief');

  // The catch-up pass runs after the evening digest, so a brief made here would otherwise never reach Telegram.
  if (catchUp && mode === 'post-close') {
    const sent = await sendLateBrief(today, { headline: data.headline, summary: data.summary, mood: data.mood });
    return { processed: 1, llmCalls: 1, note: `${mode} (catch-up); ${sent}` };
  }
  return { processed: 1, llmCalls: 1, note: mode };
});

export { handler as GET, handler as POST };
