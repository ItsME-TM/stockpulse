import { getServiceClient } from '@/lib/db/server';
import { daysAgo } from '@/lib/dates';
import { percentChange } from '@/lib/indicators/compute';
import { loadPriceRows } from '@/lib/indicators/store';
import { NewsItemInput, newsScore, technicalScore } from './scores';
import { MacroEventRow, stockExposure } from '@/lib/macro/exposure';
import { FlowSummary } from '@/lib/market/flows';
import { FactsInput, factsScore, marketTilt } from './facts-score';

// Plan section 8.1: tiered, time-decayed news window.
const RECENT_DAYS = 3;
const MID_DAYS = 14;
const LONG_DAYS = 90;
const MAX_RECENT = 8;
const MAX_MID = 6;
const MAX_LONG = 4;
const MAX_PAST_ANALYSES = 3;
const TURNOVER_DAYS = 20;

// Average rupees traded per day over the last 20 sessions (close x volume); null without volume data.
export function averageTurnoverRs(rows: { close: number; volume: number | null }[]): number | null {
  const recent = rows.slice(-TURNOVER_DAYS).filter((row) => row.volume !== null);
  if (recent.length === 0) return null;
  return Math.round(recent.reduce((sum, row) => sum + row.close * (row.volume as number), 0) / recent.length);
}

interface SummarizedArticle {
  id: string;
  title: string;
  source: string;
  published_at: string | null;
  source_weight: number;
  relevance: number;
  summary: string;
  sentiment: number;
  impact: string | null;
  key_points: string[];
  ageDays: number;
}

export interface StockInputs {
  stockId: number;
  symbol: string;
  name: string;
  hasPrices: boolean;
  lastClose: number | null;
  lastPriceDate: string | null;
  dataAgeDays: number;
  prompt: Record<string, unknown>; // exactly what the LLM sees (also stored as inputs_snapshot)
  technical: number;
  news: number;
  facts: number; // company facts, -1..+1
  avgTurnoverRs: number | null; // Rs traded per day, 20-day average
  coverage: number;
  articlesIn14Days: number;
  articleIds: string[];
  atr14: number | null;
}

function byImportance(a: SummarizedArticle, b: SummarizedArticle): number {
  const impactRank = (impact: string | null) => (impact === 'high' ? 2 : impact === 'medium' ? 1 : 0);
  const scoreA = a.relevance * a.source_weight * (1 + impactRank(a.impact));
  const scoreB = b.relevance * b.source_weight * (1 + impactRank(b.impact));
  return scoreB - scoreA;
}

async function loadArticles(stockId: number): Promise<SummarizedArticle[]> {
  const db = getServiceClient();
  const since = new Date(Date.now() - LONG_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await db
    .from('article_stock_links')
    .select(
      'relevance, news_articles!inner(id, title, source, source_weight, published_at, status, article_summaries!inner(summary, sentiment, impact, key_points))',
    )
    .eq('stock_id', stockId)
    .gte('news_articles.published_at', since);

  const articles: SummarizedArticle[] = [];
  for (const row of (data ?? []) as any[]) {
    const article = row.news_articles;
    const summaryRow = Array.isArray(article.article_summaries) ? article.article_summaries[0] : article.article_summaries;
    if (!summaryRow) continue;
    articles.push({
      id: article.id,
      title: article.title,
      source: article.source,
      published_at: article.published_at,
      source_weight: Number(article.source_weight ?? 1),
      relevance: Number(row.relevance ?? 0.5),
      summary: summaryRow.summary,
      sentiment: Number(summaryRow.sentiment),
      impact: summaryRow.impact,
      key_points: summaryRow.key_points ?? [],
      ageDays: article.published_at ? daysAgo(article.published_at) : 0,
    });
  }
  return articles;
}

export async function buildStockInputs(
  stock: { id: number; symbol: string; name: string; sector?: string | null },
  marketMood: number,
  aspiReturn20d: number | null,
  macroEvents: MacroEventRow[] = [],
  factsInput: FactsInput | null = null,
  flows: FlowSummary | null = null,
): Promise<StockInputs> {
  const db = getServiceClient();
  const priceRows = await loadPriceRows(stock.id, 120);
  const last = priceRows.length > 0 ? priceRows[priceRows.length - 1] : null;

  const [{ data: indicators }, { data: holding }, { data: pastAnalyses }, articles] = await Promise.all([
    db.from('indicators_daily').select('*').eq('stock_id', stock.id).order('trade_date', { ascending: false }).limit(1).maybeSingle(),
    db.from('holdings').select('quantity, avg_cost, bought_on').eq('stock_id', stock.id).limit(1).maybeSingle(),
    db
      .from('stock_analysis')
      .select('analysis_date, signal, outlook')
      .eq('stock_id', stock.id)
      .order('analysis_date', { ascending: false })
      .limit(MAX_PAST_ANALYSES),
    loadArticles(stock.id),
  ]);

  const recent = articles.filter((article) => article.ageDays <= RECENT_DAYS).sort(byImportance).slice(0, MAX_RECENT);
  const mid = articles
    .filter((article) => article.ageDays > RECENT_DAYS && article.ageDays <= MID_DAYS && article.impact !== 'low')
    .sort(byImportance)
    .slice(0, MAX_MID);
  const long = articles
    .filter((article) => article.ageDays > MID_DAYS && article.impact === 'high')
    .sort(byImportance)
    .slice(0, MAX_LONG);
  const used = [...recent, ...mid, ...long];

  const newsInputs: NewsItemInput[] = used.map((article) => ({
    sentiment: article.sentiment,
    impact: article.impact,
    sourceWeight: article.source_weight,
    relevance: article.relevance,
    ageDays: article.ageDays,
  }));
  const news = newsScore(newsInputs);

  const stockReturn20d = percentChange(priceRows, 20);
  const avgTurnoverRs = averageTurnoverRs(priceRows);
  const technical = last
    ? technicalScore({
        close: last.close,
        sma20: indicators?.sma20 ?? null,
        sma50: indicators?.sma50 ?? null,
        rsi14: indicators?.rsi14 ?? null,
        macd: indicators?.macd ?? null,
        macdSignal: indicators?.macd_signal ?? null,
        volRatio20d: indicators?.vol_ratio_20d ?? null,
        stockReturn20d,
        aspiReturn20d,
      })
    : 0;

  const position = holding && last
    ? {
        quantity: Number(holding.quantity),
        avg_cost: Number(holding.avg_cost),
        unrealized_pnl_pct: Math.round(((last.close - Number(holding.avg_cost)) / Number(holding.avg_cost)) * 10000) / 100,
        bought_on: holding.bought_on,
      }
    : null;

  const slimArticle = (article: SummarizedArticle) => ({
    title: article.title,
    source: article.source,
    date: article.published_at,
    sentiment: article.sentiment,
    impact: article.impact,
    summary: article.summary,
    key_points: article.key_points,
  });

  const exposure = stockExposure(stock.symbol, stock.sector ?? null, macroEvents);
  const facts = factsInput ? factsScore(factsInput) : { score: 0, signs: [] };
  const market = marketTilt(marketMood, flows);

  const prompt = {
    symbol: stock.symbol,
    name: stock.name,
    sector: stock.sector ?? null,
    price: {
      last_close: last?.close ?? null,
      last_date: last?.trade_date ?? null,
      change_1d_pct: percentChange(priceRows, 1),
      change_5d_pct: percentChange(priceRows, 5),
      change_20d_pct: stockReturn20d,
      change_60d_pct: percentChange(priceRows, 60),
      aspi_change_20d_pct: aspiReturn20d,
    },
    indicators,
    your_position: position,
    computed_scores: {
      technical_score: Math.round(technical),
      news_score: Math.round(news.score * 100) / 100,
      news_coverage: Math.round(news.coverage * 100) / 100,
      market_mood: market, // the market brief's mood, tilted by a steady run of foreign buying or selling
      brief_mood: marketMood,
      foreign_flow: flows ? flows.direction : null,
      facts_score: facts.score,
      avg_turnover_rs: avgTurnoverRs,
    },
    company_facts: facts.signs.map((sign) => `${sign.points > 0 ? '+' : sign.points < 0 ? '-' : '0'} ${sign.text}`),
    news_last_3_days: recent.map(slimArticle),
    news_days_4_to_14: mid.map((article) => ({ ...slimArticle(article), key_points: undefined })),
    high_impact_older: long.map((article) => ({ ...slimArticle(article), key_points: undefined })),
    previous_analyses: pastAnalyses ?? [],
    macro_exposure: {
      overall: exposure.label,
      score: exposure.score,
      events: exposure.items.map((item) => `${item.effect > 0 ? '+' : '-'} ${item.event} (${item.eventDate}): ${item.why}`),
    },
  };

  const articlesIn14Days = articles.filter((article) => article.ageDays <= MID_DAYS).length;
  return {
    stockId: stock.id,
    symbol: stock.symbol,
    name: stock.name,
    hasPrices: Boolean(last),
    lastClose: last?.close ?? null,
    lastPriceDate: last?.trade_date ?? null,
    dataAgeDays: last ? daysAgo(last.trade_date + 'T00:00:00Z') : 999,
    prompt,
    technical,
    news: news.score,
    facts: facts.score,
    avgTurnoverRs,
    coverage: news.coverage,
    articlesIn14Days,
    articleIds: used.map((article) => article.id),
    atr14: indicators?.atr14 ?? null,
  };
}
