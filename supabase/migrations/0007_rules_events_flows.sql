-- StockPulse LK: personal rules, decision journal fields, corporate events calendar, market-wide foreign flow.

-- Personal investing rules, checked every day (Rules section, evening digest, /rules).
-- kind: max_stock_pct | max_sector_pct | loss_review_pct | gain_review_pct | max_days_to_sell | max_beta
--       | price_below | price_above (these two need stock_id)
CREATE TABLE user_rules (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES auth.users NOT NULL,
  kind        TEXT NOT NULL,
  threshold   NUMERIC NOT NULL,
  stock_id    BIGINT REFERENCES stocks,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX user_rules_user ON user_rules (user_id);

-- Decision journal: what you expected when you traded.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS target_price NUMERIC; -- where you expect it to go
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS stop_price   NUMERIC; -- the price that would prove you wrong

-- Dividends, AGMs and rights/scrip issues announced on the CSE (one row per CSE announcement).
CREATE TABLE corporate_events (
  announcement_id   BIGINT PRIMARY KEY,         -- CSE announcementId
  stock_id          BIGINT REFERENCES stocks NOT NULL,
  kind              TEXT NOT NULL,              -- 'dividend' | 'agm' | 'rights' | 'scrip'
  category          TEXT,                       -- CSE category as shown
  announced_on      DATE,
  xd_date           DATE,                       -- buy before this date to get the dividend
  payment_date      DATE,
  event_date        DATE,                       -- AGM date
  amount_per_share  NUMERIC,                    -- cash dividend per voting share (Rs)
  remarks           TEXT,
  url               TEXT,                       -- announcement PDF
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX corporate_events_stock ON corporate_events (stock_id);
CREATE INDEX corporate_events_xd ON corporate_events (xd_date);

-- Whole-market daily figures from CSE's daily market summary.
CREATE TABLE market_daily (
  trade_date          DATE PRIMARY KEY,
  turnover            NUMERIC,
  foreign_purchase    NUMERIC,   -- Rs bought by foreign investors
  foreign_sales       NUMERIC,   -- Rs sold by foreign investors
  foreign_net         NUMERIC,   -- purchase - sales
  market_per          NUMERIC,
  market_pbv          NUMERIC,
  market_dy           NUMERIC,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE user_rules       ENABLE ROW LEVEL SECURITY;
ALTER TABLE corporate_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_daily     ENABLE ROW LEVEL SECURITY;

-- Private: each user manages only their own rules. Shared market data: any signed-in user can read.
CREATE POLICY user_rules_owner       ON user_rules       FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY corporate_events_read  ON corporate_events FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY market_daily_read      ON market_daily     FOR SELECT TO authenticated USING (TRUE);
