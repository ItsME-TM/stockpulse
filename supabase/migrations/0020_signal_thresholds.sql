-- StockPulse LK: signal accuracy, learned signal levels.
-- The BUY / SELL score levels learned from past results (default +-20, kept between 10 and 40; STRONG = level + 30).
-- Written by the evaluate job, read by analyze-stocks and the Accuracy page.
-- Optional: until this runs, the app keeps the default levels.
ALTER TABLE scoring_calibration ADD COLUMN IF NOT EXISTS thresholds JSONB;
