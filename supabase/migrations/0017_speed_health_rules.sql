-- StockPulse LK: faster reads (indexes + small helper functions) and the 200-day average.
-- Run after 0016. Safe to run twice (IF NOT EXISTS / OR REPLACE).

-- Indexes for queries that filter by date only. The primary keys start with stock_id, so without these
-- Postgres reads the whole table (the footer's "Prices as of" date runs on every page).
CREATE INDEX IF NOT EXISTS price_daily_date_idx ON price_daily (trade_date DESC);
CREATE INDEX IF NOT EXISTS article_stock_links_stock_idx ON article_stock_links (stock_id);
CREATE INDEX IF NOT EXISTS stock_analysis_date_idx ON stock_analysis (analysis_date);
CREATE INDEX IF NOT EXISTS job_runs_started_idx ON job_runs (started_at DESC);
CREATE INDEX IF NOT EXISTS news_articles_fetched_idx ON news_articles (fetched_at DESC); -- health check + cleanup

-- 200-day moving average, next to the 20- and 50-day ones.
ALTER TABLE indicators_daily ADD COLUMN IF NOT EXISTS sma200 NUMERIC;

-- latest_closes: the newest close of each stock in the list, in one call (the app used to send one request per stock).
-- Parameters: p_stock_ids, the stocks wanted. Output: one row per stock that has a price.
CREATE OR REPLACE FUNCTION latest_closes(p_stock_ids BIGINT[])
RETURNS TABLE (stock_id BIGINT, close NUMERIC, trade_date DATE)
LANGUAGE sql
STABLE
AS $$
  SELECT
    wanted.id AS stock_id,
    newest.close,
    newest.trade_date
  FROM unnest(p_stock_ids) AS wanted(id)
  CROSS JOIN LATERAL (
    SELECT
      pd.close,
      pd.trade_date
    FROM price_daily AS pd
    WHERE pd.stock_id = wanted.id
      AND pd.close IS NOT NULL
    ORDER BY pd.trade_date DESC
    LIMIT 1
  ) AS newest;
$$;
GRANT EXECUTE ON FUNCTION latest_closes(BIGINT[]) TO authenticated;

-- highest_closes: each stock's highest close on or after its own start date (trailing stops: "highest since I bought").
-- Parameters: p_stock_ids and p_from_dates, same length, matched by position. Output: one row per stock that has prices.
CREATE OR REPLACE FUNCTION highest_closes(p_stock_ids BIGINT[], p_from_dates DATE[])
RETURNS TABLE (stock_id BIGINT, highest_close NUMERIC, highest_on DATE)
LANGUAGE sql
STABLE
AS $$
  SELECT
    wanted.id AS stock_id,
    peak.close AS highest_close,
    peak.trade_date AS highest_on
  FROM unnest(p_stock_ids, p_from_dates) AS wanted(id, from_date)
  CROSS JOIN LATERAL (
    SELECT
      pd.close,
      pd.trade_date
    FROM price_daily AS pd
    WHERE pd.stock_id = wanted.id
      AND pd.trade_date >= wanted.from_date
      AND pd.close IS NOT NULL
    ORDER BY pd.close DESC, pd.trade_date DESC
    LIMIT 1
  ) AS peak;
$$;
GRANT EXECUTE ON FUNCTION highest_closes(BIGINT[], DATE[]) TO authenticated;

-- news_source_health: per news source, when the newest article arrived and how many came in the last 24 hours.
-- Replaces reading the newest 1000 articles (a source that stopped could fall out of those 1000 and vanish from the list).
CREATE OR REPLACE FUNCTION news_source_health()
RETURNS TABLE (source TEXT, last_fetched TIMESTAMPTZ, last_day BIGINT)
LANGUAGE sql
STABLE
AS $$
  SELECT
    na.source,
    MAX(na.fetched_at) AS last_fetched,
    COUNT(*) FILTER (WHERE na.fetched_at > NOW() - INTERVAL '24 hours') AS last_day
  FROM news_articles AS na
  GROUP BY na.source
  ORDER BY na.source;
$$;
GRANT EXECUTE ON FUNCTION news_source_health() TO authenticated;
