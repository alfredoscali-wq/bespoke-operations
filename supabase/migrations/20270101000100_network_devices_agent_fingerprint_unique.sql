DROP INDEX IF EXISTS public.network_devices_company_fingerprint_idx;

CREATE UNIQUE INDEX network_devices_company_agent_fingerprint_idx
  ON public.network_devices (company_id, agent_id, fingerprint)
  WHERE deleted_at IS NULL
    AND agent_id IS NOT NULL;

CREATE UNIQUE INDEX network_devices_company_fingerprint_unassigned_idx
  ON public.network_devices (company_id, fingerprint)
  WHERE deleted_at IS NULL
    AND agent_id IS NULL;
