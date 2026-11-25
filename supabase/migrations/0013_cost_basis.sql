-- StockPulse LK: realized profit. The average cost per share (fees included) the moment a sell was recorded, and for
-- 'opening' rows the cost you really paid (their price is the close on the day tracking started).
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS cost_basis NUMERIC;
