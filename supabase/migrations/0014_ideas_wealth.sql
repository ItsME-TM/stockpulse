-- StockPulse LK: event studies, self-calibration, whole wealth, real returns, trade sources.

-- "What happened next": how stocks did vs the ASPI after each kind of event, measured on our own history (weekly job).
CREATE TABLE event_studies (
  kind               TEXT NOT NULL,     -- director_buy | director_sell | results_strong | results_weak | volume_spike | accumulation | breakout | large_trades
  horizon_days       SMALLINT NOT NULL, -- trading days after the event (21 = about 1 month, 63 = about 3 months)
  cases              INTEGER NOT NULL,
  avg_excess_pct     NUMERIC,           -- average return minus the ASPI over the same days
  median_excess_pct  NUMERIC,
  beat_market_pct    NUMERIC,           -- share of cases that beat the ASPI
  avg_return_pct     NUMERIC,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (kind, horizon_days)
);

-- Self-calibration learned from past signals (one row, id = 1, written by the evaluate job, read by analyze-stocks).
CREATE TABLE scoring_calibration (
  id               SMALLINT PRIMARY KEY,
  weights          JSONB NOT NULL,      -- {"technical":0.45,"news":0.35,"market":0.2}
  confidence_map   JSONB NOT NULL,      -- [{"from":0.3,"to":0.5,"predicted":0.4,"actual":0.47,"cases":60}, ...]
  samples          INTEGER NOT NULL,
  notes            JSONB,               -- plain sentences about what changed
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Money outside shares: fixed deposits, T-bills, bonds, unit trusts, savings, cash.
CREATE TABLE other_assets (
  id             BIGSERIAL PRIMARY KEY,
  user_id        UUID REFERENCES auth.users NOT NULL,
  kind           TEXT NOT NULL,          -- fd | tbill | bond | unit_trust | savings | cash | other
  name           TEXT NOT NULL,          -- "NSB 12-month FD"
  amount         NUMERIC NOT NULL,       -- amount put in (FD / T-bill / bond) or current value (the rest)
  rate_pct       NUMERIC,                -- yearly interest rate, for the value with interest so far
  start_date     DATE,
  maturity_date  DATE,
  notes          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX other_assets_user ON other_assets (user_id);

ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS target_equity_pct  NUMERIC;  -- wanted share of your wealth in shares
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS inflation_rate_pct NUMERIC;  -- yearly inflation (CCPI) for real returns

-- Where a trade came from: app | telegram | import (the bot's /undo only removes its own trades).
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS source TEXT;

ALTER TABLE event_studies       ENABLE ROW LEVEL SECURITY;
ALTER TABLE scoring_calibration ENABLE ROW LEVEL SECURITY;
ALTER TABLE other_assets        ENABLE ROW LEVEL SECURITY;

CREATE POLICY event_studies_read       ON event_studies       FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY scoring_calibration_read ON scoring_calibration FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY other_assets_owner       ON other_assets        FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
