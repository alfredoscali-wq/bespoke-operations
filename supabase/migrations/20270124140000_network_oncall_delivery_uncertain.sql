-- Guardias: estado terminal "uncertain" para despachos cuyo resultado en Firebase no se pudo determinar.

ALTER TABLE public.network_oncall_deliveries
  DROP CONSTRAINT IF EXISTS network_oncall_deliveries_send_outcome_check;

ALTER TABLE public.network_oncall_deliveries
  ADD CONSTRAINT network_oncall_deliveries_send_outcome_check
  CHECK (
    send_outcome IN (
      'reserved',
      'dispatching',
      'sent',
      'failed',
      'not_attempted',
      'uncertain'
    )
  );

COMMENT ON COLUMN public.network_oncall_deliveries.send_outcome IS
  'reserved = recuperable, sin FCM. dispatching = intento en curso. sent = Firebase aceptó. failed = error explícito. not_attempted = no se intentó. uncertain = resultado desconocido (no reenviar, no es confirmación).';

COMMENT ON COLUMN public.network_oncall_deliveries.attempt_token IS
  'Fencing token del worker en dispatching. No es idempotencia de Firebase.';
