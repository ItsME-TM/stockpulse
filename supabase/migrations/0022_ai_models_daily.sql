-- StockPulse LK: the free AI models that passed today's test.
-- Written by the pick-models job (before the morning and evening AI work), read before every AI call.
-- models: up to 3 OpenRouter ids, best first. tests: every model tested, how long it took, and why it failed.
-- Optional: until this runs, the app keeps ranking OpenRouter's free list without testing it.
CREATE TABLE IF NOT EXISTS ai_models_daily (
  day        DATE PRIMARY KEY,                    -- Sri Lanka date; the evening check replaces the morning one
  models     TEXT[] NOT NULL,
  tests      JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{ "model": "...", "ok": true, "ms": 5200, "error": null }]
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE ai_models_daily ENABLE ROW LEVEL SECURITY;

-- Shared table: any signed-in user can read, only the service role can write.
DROP POLICY IF EXISTS ai_models_daily_read ON ai_models_daily;
CREATE POLICY ai_models_daily_read ON ai_models_daily FOR SELECT TO authenticated USING (TRUE);
