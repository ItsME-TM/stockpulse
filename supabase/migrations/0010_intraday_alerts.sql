-- StockPulse LK: alerts sent during trading hours, so each one goes out at most once a day.
-- alert_key: 'rule:<rule id>' | 'stop:<stock id>:<price>' | 'target:<stock id>:<price>' | 'move:<stock id>:up|down'

CREATE TABLE alerts_sent (
  alert_key   TEXT NOT NULL,
  sent_on     DATE NOT NULL,
  message     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (alert_key, sent_on)
);

-- Written and read by the intraday job only (service role); no policies, so signed-in users cannot read it.
ALTER TABLE alerts_sent ENABLE ROW LEVEL SECURITY;
