-- StockPulse LK: macro events + unusual activity scanner

-- Latest market cap from CSE tradeSummary (used by the manipulation risk score).
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS market_cap NUMERIC;

-- Macro events (fuel price up, OPR hike, new tax ...). The factor catalogue itself lives in
-- lib/macro/factors.ts; factor_key must be one of its keys.
CREATE TABLE market_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_date  DATE NOT NULL,
  factor_key  TEXT NOT NULL,
  direction   SMALLINT NOT NULL CHECK (direction IN (-1, 1)), -- 1 = the factor went up / happened, -1 = went down / eased
  title       TEXT NOT NULL,
  article_id  UUID REFERENCES news_articles ON DELETE SET NULL,
  source      TEXT NOT NULL DEFAULT 'llm', -- 'llm' | 'admin'
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (event_date, factor_key, direction)
);
CREATE INDEX market_events_date_idx ON market_events (event_date DESC);

-- Unusual activity scanner output: one row per stock, day and signal type.
CREATE TABLE activity_signals (
  stock_id     BIGINT REFERENCES stocks NOT NULL,
  trade_date   DATE NOT NULL,
  signal_type  TEXT NOT NULL,   -- volume_spike | accumulation | large_trades | breakout | disclosure_*
  severity     TEXT NOT NULL,   -- medium | high
  risk_level   TEXT,            -- manipulation risk: low | medium | high (price signals only)
  value        NUMERIC,         -- e.g. today's volume ratio
  baseline     NUMERIC,         -- e.g. 20-day average volume
  details      JSONB,           -- plain-language reason and numbers for the UI / Telegram
  article_id   UUID REFERENCES news_articles ON DELETE SET NULL,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (stock_id, trade_date, signal_type)
);
CREATE INDEX activity_signals_date_idx ON activity_signals (trade_date DESC);

ALTER TABLE market_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_signals ENABLE ROW LEVEL SECURITY;

-- Shared tables: any signed-in user can read, only the service role can write.
CREATE POLICY market_events_read    ON market_events    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY activity_signals_read ON activity_signals FOR SELECT TO authenticated USING (TRUE);
