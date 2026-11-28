-- StockPulse LK: company boards and business summaries, for the Connections map (shared directors between companies).
-- Run after 0017. Safe to run twice.

-- What the company does (CSE company profile), and when its profile and board were last read.
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS business_summary TEXT;
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS profile_checked_on DATE;

-- Each company's board as CSE lists it. CSE's own director id is per company appointment, not per person, so people
-- are matched across companies by director_key (initials + surname, e.g. 'SC GANEGODA').
CREATE TABLE IF NOT EXISTS company_directors (
  stock_id         BIGINT REFERENCES stocks NOT NULL,
  director_key     TEXT NOT NULL,           -- initials + surname in capitals, used for matching
  name             TEXT NOT NULL,           -- as shown: 'S.C. Ganegoda'
  role             TEXT,                    -- 'Executive Director', 'Chairman' ...
  cse_director_id  BIGINT,                  -- CSE's id for this appointment
  updated_on       DATE NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (stock_id, director_key)
);

CREATE INDEX IF NOT EXISTS company_directors_key ON company_directors (director_key);

ALTER TABLE company_directors ENABLE ROW LEVEL SECURITY;

-- Public company information: any signed-in user can read; only the jobs (service role) write.
DROP POLICY IF EXISTS company_directors_read ON company_directors;
CREATE POLICY company_directors_read ON company_directors FOR SELECT TO authenticated USING (TRUE);
