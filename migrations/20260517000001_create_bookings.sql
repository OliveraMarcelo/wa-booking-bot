CREATE TABLE bookings (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id   TEXT        NOT NULL,
  wa_id         TEXT        NOT NULL,
  date          DATE        NOT NULL,
  time_slot     TEXT        NOT NULL,
  status        TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'confirmed', 'expired', 'cancelled')),
  payment_id    TEXT,
  preference_id TEXT,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_bookings_slot UNIQUE (resource_id, date, time_slot)
);

CREATE INDEX idx_bookings_wa_id        ON bookings (wa_id);
CREATE INDEX idx_bookings_status_expires ON bookings (status, expires_at);
