CREATE TABLE processed_events (
  event_id     TEXT        NOT NULL,
  source       TEXT        NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, source)
);

CREATE INDEX idx_processed_events_processed_at ON processed_events (processed_at);
