-- StockPulse LK: target weight per holding, for the rebalancing plan on the Risk page.
ALTER TABLE holdings ADD COLUMN IF NOT EXISTS target_pct NUMERIC; -- % of the portfolio you want in this stock; null = no target
