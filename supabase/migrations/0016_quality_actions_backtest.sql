-- StockPulse LK: quality scores (more figures from the report PDFs), share actions (splits, bonus, scrip, rights)
-- and the price series the backtester reads.

-- ---- Quality: balance sheet and cash flow figures read from the interim report PDFs ----
-- All in full rupees (the unit is multiplied out), group (consolidated) figures. "_prior" = the comparison column
-- printed next to it: the same period last year for flows, the last year end for the balance sheet.
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS total_assets NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS total_assets_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS current_assets NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS current_assets_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS current_liabilities NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS current_liabilities_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS total_liabilities NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS long_term_borrowings NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS long_term_borrowings_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS trade_receivables NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS trade_receivables_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS retained_earnings NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS operating_profit_cumulative NUMERIC;   -- results from operating activities (EBIT)
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS gross_profit_cumulative NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS gross_profit_cumulative_prior NUMERIC;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS operating_cash_flow_cumulative NUMERIC;  -- net cash from operating activities
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS operating_cash_flow_cumulative_prior NUMERIC;
-- 1 = EPS/revenue/profit/equity only (before this migration), 2 = also the figures above.
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS extract_version SMALLINT NOT NULL DEFAULT 1;

-- ---- Share actions: things that change the number of shares without buying or selling ----
-- One row per action per stock, shared by everyone (a split is a fact about the stock). Entered from the
-- announcement / circular, because CSE's announcement data does not carry the ratio or the issue price.
CREATE TABLE share_actions (
  id            BIGSERIAL PRIMARY KEY,
  stock_id      BIGINT REFERENCES stocks NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('split', 'consolidation', 'bonus', 'scrip', 'rights')),
  ex_date       DATE NOT NULL,          -- first day the price trades without it (XD / XR / split date)
  new_shares    NUMERIC NOT NULL CHECK (new_shares > 0),  -- ratio "new_shares for every per_held held"
  per_held      NUMERIC NOT NULL CHECK (per_held > 0),    -- split 5 for 1 = (5, 1); consolidation 1 for 10 = (1, 10)
  issue_price   NUMERIC,                -- rights only: Rs per new share
  note          TEXT,
  url           TEXT,                   -- the announcement / circular
  created_by    UUID REFERENCES auth.users,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stock_id, kind, ex_date)
);
CREATE INDEX share_actions_stock ON share_actions (stock_id, ex_date);

ALTER TABLE share_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY share_actions_read   ON share_actions FOR SELECT TO authenticated USING (true);
CREATE POLICY share_actions_insert ON share_actions FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY share_actions_delete ON share_actions FOR DELETE TO authenticated USING (auth.uid() = created_by);

-- Which actions you have applied to your own holding, so one is never applied twice.
CREATE TABLE share_action_applied (
  user_id         UUID REFERENCES auth.users NOT NULL,
  action_id       BIGINT REFERENCES share_actions ON DELETE CASCADE NOT NULL,
  transaction_id  BIGINT,                 -- the 'split' transaction it recorded (null when you were not tracking performance)
  applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, action_id)
);
ALTER TABLE share_action_applied ENABLE ROW LEVEL SECURITY;
CREATE POLICY share_action_applied_owner ON share_action_applied FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- A split / bonus / scrip changes your share count with no money changing hands: transaction kind 'split'
-- (quantity = shares added, negative for a consolidation; price 0).
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_kind_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_kind_check CHECK (kind IN ('opening', 'buy', 'sell', 'dividend', 'split'));

-- ---- Backtest: a year of prices for every stock, not only the ones you track ----
-- Set when the market-data job (?backfill=all) has loaded the stock's 1-year history from CSE (even if CSE had less).
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS history_loaded_on DATE;

-- ---- Backtest: every stock's daily closes in one call ----
-- Purpose : the backtester needs ~300 stocks x 250 days; one row per stock (a JSON array) instead of 75,000 rows.
-- Params  : p_from = first trade date wanted.
-- Returns : stock_id, series = [[trade_date, close, volume], ...] sorted by date (backfilled history has no turnover).
CREATE OR REPLACE FUNCTION price_series(p_from DATE)
RETURNS TABLE (stock_id BIGINT, series JSONB)
LANGUAGE sql
STABLE
AS $$
  SELECT
    pd.stock_id,
    jsonb_agg(jsonb_build_array(pd.trade_date, pd.close, pd.volume) ORDER BY pd.trade_date) AS series
  FROM price_daily AS pd
  JOIN stocks AS st
    ON st.id = pd.stock_id
  WHERE pd.trade_date >= p_from
    AND pd.close IS NOT NULL
    AND st.is_active
  GROUP BY pd.stock_id;
$$;
GRANT EXECUTE ON FUNCTION price_series(DATE) TO authenticated;
