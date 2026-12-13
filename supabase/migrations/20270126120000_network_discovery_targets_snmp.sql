-- Destinos Network: SNMP v2c para OLT V-SOL y ZTE (solo lectura).

ALTER TABLE public.network_discovery_targets
  DROP CONSTRAINT IF EXISTS network_discovery_targets_protocol_check;

ALTER TABLE public.network_discovery_targets
  ADD CONSTRAINT network_discovery_targets_protocol_check
  CHECK (protocol IN ('api', 'rest', 'https', 'snmp'));

COMMENT ON COLUMN public.network_discovery_targets.protocol IS
  'api/rest = MikroTik RouterOS. https = Ubiquiti airOS/airFiber. snmp = OLT V-SOL/ZTE (SNMPv2c solo lectura).';
