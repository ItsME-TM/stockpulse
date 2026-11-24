-- StockPulse LK: world commodity prices (oil, LP gas, gold, wheat ...) and USD/LKR.
-- The commodity list itself lives in lib/commodities/catalogue.ts; code must be one of its codes.
CREATE TABLE commodity_prices (
  code        TEXT NOT NULL,      -- e.g. 'brent', 'propane', 'usd_lkr'
  trade_date  DATE NOT NULL,      -- date on the exchange that sets the price
  close       NUMERIC NOT NULL,   -- in the catalogue's display unit (USD, or LKR for usd_lkr)
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (code, trade_date)
);
CREATE INDEX commodity_prices_date_idx ON commodity_prices (trade_date DESC);

ALTER TABLE commodity_prices ENABLE ROW LEVEL SECURITY;

-- Shared table: any signed-in user can read, only the service role can write.
CREATE POLICY commodity_prices_read ON commodity_prices FOR SELECT TO authenticated USING (TRUE);
