-- StockPulse LK: phone push notifications.
-- One row per phone (or browser) that turned notifications on in Admin > Phone notifications.
-- alerts:  live alerts during trading (stops, targets, price rules, big moves, CSE disclosures).
-- digests: "your digest is ready" after the morning / evening digest and the weekly report, and a late market brief.
-- Optional: until this runs, the app works as before and simply sends no push.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint     TEXT PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  p256dh       TEXT NOT NULL,
  auth_key     TEXT NOT NULL,
  alerts       BOOLEAN NOT NULL DEFAULT TRUE,
  digests      BOOLEAN NOT NULL DEFAULT TRUE,
  device_label TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscriptions_own ON push_subscriptions;
CREATE POLICY push_subscriptions_own ON push_subscriptions FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
