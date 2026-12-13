-- Guardias: estados de envío y fencing token para reintentos seguros sin duplicar FCM.

ALTER TABLE public.network_oncall_deliveries
  DROP CONSTRAINT IF EXISTS network_oncall_deliveries_send_outcome_check;

ALTER TABLE public.network_oncall_deliveries
  ADD CONSTRAINT network_oncall_deliveries_send_outcome_check
  CHECK (send_outcome IN ('reserved', 'dispatching', 'sent', 'failed', 'not_attempted'));

ALTER TABLE public.network_oncall_deliveries
  ADD COLUMN IF NOT EXISTS attempt_token uuid;

COMMENT ON COLUMN public.network_oncall_deliveries.send_outcome IS
  'reserved = pendiente de envío (recuperable). dispatching = FCM en curso o interrumpido (no reenviar). sent/failed/not_attempted = terminal.';

COMMENT ON COLUMN public.network_oncall_deliveries.attempt_token IS
  'Fencing token del worker que pasó la entrega a dispatching. La finalización solo aplica con el mismo token.';
