-- StockPulse LK: trade history for the Performance tab (return vs the ASPI and T-bills).

-- Every buy, sell and dividend the user records. 'opening' rows are the holdings at the moment tracking started,
-- valued at that day's close (the user treats them as bought then).
CREATE TABLE transactions (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES auth.users NOT NULL,
  stock_id    BIGINT REFERENCES stocks NOT NULL,
  trade_date  DATE NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('opening', 'buy', 'sell', 'dividend')),
  quantity    NUMERIC,                    -- shares (opening / buy / sell)
  price       NUMERIC,                    -- rupees per share (opening / buy / sell)
  fees        NUMERIC NOT NULL DEFAULT 0, -- brokerage + CSE/SEC levies for this trade
  amount      NUMERIC,                    -- dividend received, total rupees after tax
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX transactions_user_date ON transactions (user_id, trade_date);

-- Per-user settings. tbill_rate_pct: the yearly T-bill yield to compare against (from the CBSL weekly auction).
CREATE TABLE user_settings (
  user_id         UUID PRIMARY KEY REFERENCES auth.users,
  tbill_rate_pct  NUMERIC,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE transactions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

-- Private tables: each user sees and changes only their own rows.
CREATE POLICY transactions_owner  ON transactions  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_settings_owner ON user_settings FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
