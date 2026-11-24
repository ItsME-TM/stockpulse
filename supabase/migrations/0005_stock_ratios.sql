-- StockPulse LK: daily valuation ratios for every CSE stock from the TradingView screener.
-- One row per stock, overwritten by each run of the ratios job (upsert), so the table never grows past the stock count.

CREATE TABLE stock_ratios (
  stock_id              BIGINT PRIMARY KEY REFERENCES stocks,
  price                 NUMERIC,
  change_pct            NUMERIC,
  volume                NUMERIC,
  avg_volume_30d        NUMERIC,
  market_cap            NUMERIC,
  pe                    NUMERIC,   -- price / EPS of the last 12 months; NULL for loss-makers
  pbv                   NUMERIC,
  ps                    NUMERIC,   -- price / sales
  eps_ttm               NUMERIC,
  book_value_per_share  NUMERIC,
  dividend_yield_pct    NUMERIC,
  dividend_per_share    NUMERIC,   -- last reported quarter
  roe_pct               NUMERIC,
  roa_pct               NUMERIC,
  net_margin_pct        NUMERIC,
  debt_to_equity        NUMERIC,
  revenue_ttm           NUMERIC,
  net_income_ttm        NUMERIC,
  revenue_growth_pct    NUMERIC,   -- last 12 months vs the 12 months before
  profit_growth_pct     NUMERIC,   -- last 12 months vs the 12 months before
  high_52w              NUMERIC,
  low_52w               NUMERIC,
  beta_1y               NUMERIC,
  currency              TEXT,      -- currency of the financial statements (EPS, book value)
  source                TEXT NOT NULL DEFAULT 'tradingview',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE stock_ratios ENABLE ROW LEVEL SECURITY;

-- Shared table: any signed-in user can read, only the service role can write.
CREATE POLICY stock_ratios_read ON stock_ratios FOR SELECT TO authenticated USING (TRUE);
