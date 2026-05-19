-- Reemplazar el UNIQUE constraint global por un partial unique index
-- que solo aplica a reservas activas (pending/confirmed).
-- Esto permite que slots cancelados o expirados puedan ser re-reservados.
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS uq_bookings_slot;

CREATE UNIQUE INDEX idx_bookings_active_slot
  ON bookings (resource_id, date, time_slot)
  WHERE status IN ('pending', 'confirmed');
