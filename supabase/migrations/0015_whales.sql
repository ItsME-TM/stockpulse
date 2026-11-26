-- StockPulse LK: Whales, following big investors through public filings.
-- Source: the "twenty largest shareholders" list that CSE companies print in their quarterly reports.
-- The app only records what the filings say (who held how many shares on which date). It never labels anyone.

-- Your list of big investors to follow, with the different ways their name is written in filings.
CREATE TABLE whales (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES auth.users NOT NULL,
  name        TEXT NOT NULL,                  -- "Dhammika Perera"
  aliases     TEXT[] NOT NULL DEFAULT '{}',   -- other spellings / companies: {"K D D Perera", "Vallibel One PLC"}
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX whales_user ON whales (user_id);

-- One row per holder per company per report date: the top-20 list as printed.
CREATE TABLE shareholder_snapshots (
  stock_id      BIGINT REFERENCES stocks NOT NULL,
  as_of         DATE NOT NULL,                  -- date of the list (the report's period end)
  rank          SMALLINT NOT NULL,              -- 1 = largest
  holder_name   TEXT NOT NULL,                  -- as written in the report
  holder_key    TEXT NOT NULL,                  -- cleaned name used for matching (no Mr/Ltd, initials joined)
  held_through  TEXT,                           -- margin / custody account in front of the name ("Seylan Bank PLC")
  shares        NUMERIC NOT NULL,
  pct           NUMERIC,                        -- % of the company's shares
  report_id     BIGINT REFERENCES financial_reports ON DELETE SET NULL,
  published_on  DATE,                           -- when the report was put on CSE (the day the list became public)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (stock_id, as_of, rank)
);
CREATE INDEX shareholder_snapshots_key ON shareholder_snapshots (holder_key);
CREATE INDEX shareholder_snapshots_stock ON shareholder_snapshots (stock_id, as_of DESC);

-- What changed between two top-20 lists of the same company (worked out once by the shareholders job).
CREATE TABLE holder_moves (
  stock_id         BIGINT REFERENCES stocks NOT NULL,
  as_of            DATE NOT NULL,               -- the newer list
  previous_as_of   DATE NOT NULL,               -- the list it was compared with
  holder_key       TEXT NOT NULL,
  holder_name      TEXT NOT NULL,
  move             TEXT NOT NULL,               -- new (entered the top 20) | increased | cut | left (dropped out of the top 20)
  shares_before    NUMERIC,                     -- null for new
  shares_after     NUMERIC,                     -- null for left
  pct_before       NUMERIC,
  pct_after        NUMERIC,
  published_on     DATE,
  alerted_at       TIMESTAMPTZ,                 -- set once the notify job has looked at it for Telegram alerts
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (stock_id, as_of, holder_key)
);
CREATE INDEX holder_moves_key ON holder_moves (holder_key);
CREATE INDEX holder_moves_unalerted ON holder_moves (created_at) WHERE alerted_at IS NULL;

-- Which reports the shareholders job has already looked at.
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS holders_status TEXT;      -- null = not yet | ok | none (no list found) | failed
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS holders_checked_on DATE;
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS public_holding_pct NUMERIC;  -- free float printed in the report ("public holding 23.45%")

ALTER TABLE whales                ENABLE ROW LEVEL SECURITY;
ALTER TABLE shareholder_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE holder_moves          ENABLE ROW LEVEL SECURITY;

-- Whale lists are private; the filings data is shared market data (signed-in users read, only the service role writes).
CREATE POLICY whales_owner               ON whales                FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY shareholder_snapshots_read ON shareholder_snapshots FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY holder_moves_read          ON holder_moves          FOR SELECT TO authenticated USING (TRUE);
