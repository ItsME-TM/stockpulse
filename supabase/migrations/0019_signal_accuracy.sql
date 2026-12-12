-- StockPulse LK: signal accuracy, part 1.
-- The self-calibration now also measures the AI (LLM) nudge: formula score vs final score, per OpenRouter model,
-- and the multiplier applied to new nudges. Written by the evaluate job, read by analyze-stocks and the Accuracy page.
-- Optional: until this runs, the app keeps using the nudge at full size and skips saving this part.
ALTER TABLE scoring_calibration ADD COLUMN IF NOT EXISTS nudge JSONB;
