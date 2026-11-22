-- StockPulse LK: initial schema (plan section 6)

-- Stocks and portfolio ---------------------------------------------
CREATE TABLE stocks (
  id          BIGINT PRIMARY KEY,
  symbol      TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  sector      TEXT,
  aliases     TEXT[] DEFAULT '{}',
  is_active   BOOLEAN DEFAULT TRUE
);

CREATE TABLE holdings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES auth.users NOT NULL,
  stock_id    BIGINT REFERENCES stocks NOT NULL,
  quantity    NUMERIC NOT NULL,
  avg_cost    NUMERIC NOT NULL,
  bought_on   DATE,
  notes       TEXT,
  UNIQUE (user_id, stock_id)
);

CREATE TABLE watchlist (
  user_id     UUID REFERENCES auth.users,
  stock_id    BIGINT REFERENCES stocks,
  PRIMARY KEY (user_id, stock_id)
);

-- Market data ------------------------------------------------------
CREATE TABLE price_daily (
  stock_id    BIGINT REFERENCES stocks,
  trade_date  DATE,
  open        NUMERIC,
  high        NUMERIC,
  low         NUMERIC,
  close       NUMERIC,
  volume      BIGINT,
  turnover    NUMERIC,
  trades      INT,
  PRIMARY KEY (stock_id, trade_date)
);

CREATE TABLE index_daily (
  index_code  TEXT,
  trade_date  DATE,
  value       NUMERIC,
  change_pct  NUMERIC,
  turnover    NUMERIC,
  foreign_net NUMERIC,
  PRIMARY KEY (index_code, trade_date)
);

CREATE TABLE indicators_daily (
  stock_id    BIGINT,
  trade_date  DATE,
  sma20 NUMERIC, sma50 NUMERIC, ema12 NUMERIC, ema26 NUMERIC,
  rsi14 NUMERIC, macd NUMERIC, macd_signal NUMERIC,
  bb_upper NUMERIC, bb_lower NUMERIC, atr14 NUMERIC,
  vol_ratio_20d NUMERIC,
  pct_from_52w_high NUMERIC, pct_from_52w_low NUMERIC,
  PRIMARY KEY (stock_id, trade_date)
);

-- News -------------------------------------------------------------
CREATE TABLE news_articles (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url           TEXT NOT NULL,
  url_hash      TEXT UNIQUE NOT NULL,
  content_hash  TEXT,
  source        TEXT NOT NULL,
  source_weight NUMERIC DEFAULT 1.0,
  title         TEXT NOT NULL,
  published_at  TIMESTAMPTZ,
  fetched_at    TIMESTAMPTZ DEFAULT NOW(),
  body_text     TEXT,
  scope         TEXT DEFAULT 'unknown',
  status        TEXT DEFAULT 'new'
);
CREATE INDEX news_articles_status_idx ON news_articles (status);
CREATE INDEX news_articles_published_idx ON news_articles (published_at DESC);
CREATE INDEX news_articles_content_hash_idx ON news_articles (content_hash);

CREATE TABLE article_stock_links (
  article_id  UUID REFERENCES news_articles ON DELETE CASCADE,
  stock_id    BIGINT REFERENCES stocks,
  match_type  TEXT,
  relevance   NUMERIC,
  PRIMARY KEY (article_id, stock_id)
);

CREATE TABLE article_summaries (
  article_id  UUID PRIMARY KEY REFERENCES news_articles ON DELETE CASCADE,
  summary     TEXT NOT NULL,
  sentiment   NUMERIC NOT NULL,
  impact      TEXT,
  horizon     TEXT,
  key_points  JSONB,
  model       TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Analysis and predictions -------------------------------------------
CREATE TABLE stock_analysis (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_id             BIGINT REFERENCES stocks,
  analysis_date        DATE NOT NULL,
  signal               TEXT NOT NULL,
  confidence           NUMERIC,
  quant_score          NUMERIC,
  final_score          NUMERIC,
  news_summary         TEXT,
  outlook              TEXT,
  bull_points          JSONB,
  bear_points          JSONB,
  risks                JSONB,
  action_for_holder    TEXT,
  action_for_new_buyer TEXT,
  support              NUMERIC,
  resistance           NUMERIC,
  inputs_snapshot      JSONB,
  model                TEXT,
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (stock_id, analysis_date)
);

CREATE TABLE market_brief (
  brief_date       DATE PRIMARY KEY,
  headline         TEXT,
  summary          TEXT,
  mood             TEXT,
  mood_score       NUMERIC,
  drivers          JSONB,
  sectors_to_watch JSONB,
  model            TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE prediction_outcomes (
  analysis_id   UUID REFERENCES stock_analysis PRIMARY KEY,
  ret_1d        NUMERIC,
  ret_5d        NUMERIC,
  ret_20d       NUMERIC,
  aspi_ret_5d   NUMERIC,
  hit_5d        BOOLEAN,
  hit_20d       BOOLEAN,
  evaluated_at  TIMESTAMPTZ
);

-- Ops -------------------------------------------------------------
CREATE TABLE job_runs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job              TEXT,
  started_at       TIMESTAMPTZ DEFAULT NOW(),
  finished_at      TIMESTAMPTZ,
  status           TEXT,
  items_processed  INT,
  llm_calls        INT,
  error            TEXT
);

CREATE TABLE llm_usage (
  day    DATE PRIMARY KEY,
  calls  INT DEFAULT 0
);

CREATE TABLE market_holidays (
  holiday_date DATE PRIMARY KEY,
  name         TEXT
);

-- Atomic budget counter: returns the new call count, or -1 when the budget is used up.
CREATE OR REPLACE FUNCTION consume_llm_budget(p_day DATE, p_limit INT)
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  new_calls INT;
BEGIN
  INSERT INTO llm_usage (day, calls) VALUES (p_day, 0) ON CONFLICT (day) DO NOTHING;

  UPDATE llm_usage
  SET calls = calls + 1
  WHERE day = p_day AND calls < p_limit
  RETURNING calls INTO new_calls;

  IF new_calls IS NULL THEN
    RETURN -1;
  END IF;
  RETURN new_calls;
END;
$$;

-- Row level security ----------------------------------------------
ALTER TABLE stocks               ENABLE ROW LEVEL SECURITY;
ALTER TABLE holdings             ENABLE ROW LEVEL SECURITY;
ALTER TABLE watchlist            ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_daily          ENABLE ROW LEVEL SECURITY;
ALTER TABLE index_daily          ENABLE ROW LEVEL SECURITY;
ALTER TABLE indicators_daily     ENABLE ROW LEVEL SECURITY;
ALTER TABLE news_articles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE article_stock_links  ENABLE ROW LEVEL SECURITY;
ALTER TABLE article_summaries    ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_analysis       ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_brief         ENABLE ROW LEVEL SECURITY;
ALTER TABLE prediction_outcomes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_runs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_usage            ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_holidays      ENABLE ROW LEVEL SECURITY;

CREATE POLICY holdings_owner  ON holdings  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY watchlist_owner ON watchlist FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Shared tables: any signed-in user can read, only the service role can write (it bypasses RLS).
CREATE POLICY stocks_read              ON stocks              FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY price_daily_read         ON price_daily         FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY index_daily_read         ON index_daily         FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY indicators_daily_read    ON indicators_daily    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY news_articles_read       ON news_articles       FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY article_stock_links_read ON article_stock_links FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY article_summaries_read   ON article_summaries   FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY stock_analysis_read      ON stock_analysis      FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY market_brief_read        ON market_brief        FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY prediction_outcomes_read ON prediction_outcomes FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY job_runs_read            ON job_runs            FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY llm_usage_read           ON llm_usage           FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY market_holidays_read     ON market_holidays     FOR SELECT TO authenticated USING (TRUE);
