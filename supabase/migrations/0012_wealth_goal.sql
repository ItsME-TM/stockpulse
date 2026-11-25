-- StockPulse LK: your wealth goal (Performance page, weekly report, /goal).
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS goal_rs            NUMERIC;  -- the amount you want to reach
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS goal_years         NUMERIC;  -- in how many years (from when you saved it)
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS goal_monthly_rs    NUMERIC;  -- what you plan to add each month
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS goal_expected_pct  NUMERIC;  -- the yearly return you expect (optional)
