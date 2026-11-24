-- StockPulse LK: screener data. CSE price statistics + numbers read from quarterly report PDFs.

-- Main Board / Diri Savi Board, from the CSE company profile (filled by the sector sync).
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS board TEXT;

-- One row per stock: CSE companyInfoSummery figures, refreshed daily by the fundamentals job (?stats=1).
CREATE TABLE stock_stats (
  stock_id        BIGINT PRIMARY KEY REFERENCES stocks,
  shares_issued   NUMERIC,
  par_value       NUMERIC,
  last_price      NUMERIC,
  previous_close  NUMERIC,
  change_pct      NUMERIC,
  market_cap      NUMERIC,
  market_cap_pct  NUMERIC,   -- share of the whole market's value, in %
  high_52w        NUMERIC,
  low_52w         NUMERIC,
  ytd_high        NUMERIC,
  ytd_low         NUMERIC,
  all_time_high   NUMERIC,
  all_time_low    NUMERIC,
  beta_aspi       NUMERIC,
  beta_spsl       NUMERIC,
  volume_12m      NUMERIC,   -- shares traded in the last 12 months
  turnover_ytd    NUMERIC,   -- rupees traded this year
  isin            TEXT,
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Interim financial statements listed by CSE, and the numbers the LLM read from them.
CREATE TABLE financial_reports (
  report_id                 BIGINT PRIMARY KEY,           -- CSE financials id
  stock_id                  BIGINT REFERENCES stocks NOT NULL,
  title                     TEXT NOT NULL,
  url                       TEXT NOT NULL,
  period_end                DATE,
  uploaded_at               TIMESTAMPTZ,
  status                    TEXT NOT NULL DEFAULT 'listed', -- listed | pending | ok | failed | no_text | manual
  error                     TEXT,
  attempts                  SMALLINT NOT NULL DEFAULT 0,
  attempted_on              DATE,                          -- for the daily reading cap
  currency                  TEXT,
  months                    SMALLINT,                      -- months the cumulative figures cover (3, 6, 9 or 12)
  eps_cumulative            NUMERIC,                       -- basic EPS, Rs, this financial year so far
  eps_cumulative_prior      NUMERIC,                       -- same period last year
  revenue_cumulative        NUMERIC,                       -- full rupees (thousands already multiplied out)
  revenue_cumulative_prior  NUMERIC,
  profit_cumulative         NUMERIC,                       -- profit for the owners of the company (group)
  profit_cumulative_prior   NUMERIC,
  equity                    NUMERIC,                       -- equity for the owners of the company (group)
  nav_per_share             NUMERIC,                       -- book value per share, Rs
  model                     TEXT,
  created_at                TIMESTAMPTZ DEFAULT NOW(),
  updated_at                TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX financial_reports_stock_idx ON financial_reports (stock_id, period_end DESC);
CREATE INDEX financial_reports_status_idx ON financial_reports (status);

-- One row per stock: the latest figures worked out from financial_reports (P/E and P/BV use the live price on read).
CREATE TABLE stock_fundamentals (
  stock_id            BIGINT PRIMARY KEY REFERENCES stocks,
  reports_checked_at  TIMESTAMPTZ,      -- last time the CSE report list was read
  period_end          DATE,
  months              SMALLINT,
  eps_ttm             NUMERIC,          -- earnings per share over the last 12 months
  eps_basis           TEXT,             -- full_year | trailing_12m | annualised
  revenue_ttm         NUMERIC,
  profit_ttm          NUMERIC,
  nav_per_share       NUMERIC,
  roe_pct             NUMERIC,
  profit_growth_pct   NUMERIC,          -- this year so far vs the same period last year
  revenue_growth_pct  NUMERIC,
  currency            TEXT,
  source_report_id    BIGINT,
  source_url          TEXT,
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE stock_stats        ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_reports  ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_fundamentals ENABLE ROW LEVEL SECURITY;

-- Shared tables: any signed-in user can read, only the service role can write.
CREATE POLICY stock_stats_read        ON stock_stats        FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY financial_reports_read  ON financial_reports  FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY stock_fundamentals_read ON stock_fundamentals FOR SELECT TO authenticated USING (TRUE);
