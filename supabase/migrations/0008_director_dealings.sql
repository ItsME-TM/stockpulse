-- StockPulse LK: director dealings (CSE "DEALINGS BY DIRECTORS" announcements, listing rule 7.7.1).
-- One row per announcement. A director (or a company they control) buying with their own money is a known signal.

CREATE TABLE director_dealings (
  announcement_id   BIGINT PRIMARY KEY,           -- CSE announcementId
  stock_id          BIGINT REFERENCES stocks NOT NULL,
  announced_on      DATE,
  director_names    TEXT,                         -- as written by the company
  director_role     TEXT,                         -- "Managing Director / Majority Shareholder" ...
  own_account       BOOLEAN NOT NULL DEFAULT TRUE, -- false = through a related party (relative, controlled company)
  related_party     TEXT,                         -- name of the related account, when not their own
  bought_shares     NUMERIC NOT NULL DEFAULT 0,
  bought_value      NUMERIC NOT NULL DEFAULT 0,   -- Rs
  sold_shares       NUMERIC NOT NULL DEFAULT 0,
  sold_value        NUMERIC NOT NULL DEFAULT 0,   -- Rs
  first_trade_date  DATE,
  last_trade_date   DATE,
  trades            JSONB NOT NULL DEFAULT '[]',  -- [{side, date, quantity, price}]
  url               TEXT,                         -- announcement PDF
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX director_dealings_stock ON director_dealings (stock_id, announced_on DESC);
CREATE INDEX director_dealings_date ON director_dealings (announced_on DESC);

ALTER TABLE director_dealings ENABLE ROW LEVEL SECURITY;

-- Shared market data: any signed-in user can read.
CREATE POLICY director_dealings_read ON director_dealings FOR SELECT TO authenticated USING (TRUE);
