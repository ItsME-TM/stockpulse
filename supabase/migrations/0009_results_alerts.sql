-- StockPulse LK: results-day alerts. Set when a newly read quarterly report was sent to Telegram, so it is sent once.
ALTER TABLE financial_reports ADD COLUMN IF NOT EXISTS alerted_at TIMESTAMPTZ;
