CREATE TABLE conversation_states (
  wa_id      TEXT        PRIMARY KEY,
  step       TEXT        NOT NULL,
  context    JSONB       NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
