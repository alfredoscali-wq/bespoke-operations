-- Destinos Network: HTTPS para gestión Ubiquiti airOS / airFiber.

ALTER TABLE public.network_discovery_targets
  DROP CONSTRAINT IF EXISTS network_discovery_targets_protocol_check;

ALTER TABLE public.network_discovery_targets
  ADD CONSTRAINT network_discovery_targets_protocol_check
  CHECK (protocol IN ('api', 'rest', 'https'));

COMMENT ON COLUMN public.network_discovery_targets.protocol IS
  'api/rest = MikroTik RouterOS. https = Ubiquiti airOS/airFiber.';
