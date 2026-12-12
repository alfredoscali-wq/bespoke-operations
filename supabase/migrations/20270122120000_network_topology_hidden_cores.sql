-- Preference for the Topology Core selector only.
-- Hiding a row does not delete the device, its Discovery target, or its credentials.

CREATE TABLE public.network_topology_hidden_cores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  device_id uuid NOT NULL REFERENCES public.network_devices (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX network_topology_hidden_cores_device_idx
  ON public.network_topology_hidden_cores (company_id, device_id);

COMMENT ON TABLE public.network_topology_hidden_cores IS
  'Company-wide Core selector exclusions. Does not remove Discovery targets, credentials, inventory, monitoring, or topology placements.';

CREATE OR REPLACE FUNCTION public.enforce_network_topology_hidden_core_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_company uuid;
BEGIN
  SELECT company_id
    INTO v_company
  FROM public.network_devices
  WHERE id = NEW.device_id
    AND deleted_at IS NULL;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'El Core oculto requiere un dispositivo existente.';
  END IF;

  IF v_company IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'El Core oculto no puede cruzar empresas.';
  END IF;

  NEW.company_id := v_company;
  RETURN NEW;
END;
$$;

CREATE TRIGGER network_topology_hidden_cores_enforce_tenant
  BEFORE INSERT OR UPDATE ON public.network_topology_hidden_cores
  FOR EACH ROW EXECUTE FUNCTION public.enforce_network_topology_hidden_core_tenant();

ALTER TABLE public.network_topology_hidden_cores ENABLE ROW LEVEL SECURITY;

CREATE POLICY network_topology_hidden_cores_select_policy
  ON public.network_topology_hidden_cores
  FOR SELECT
  USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
  );

CREATE POLICY network_topology_hidden_cores_insert_policy
  ON public.network_topology_hidden_cores
  FOR INSERT
  WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_topology_hidden_cores_delete_policy
  ON public.network_topology_hidden_cores
  FOR DELETE
  USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND NOT public.auth_is_demo_platform_read_only()
  );

GRANT SELECT, INSERT, DELETE ON public.network_topology_hidden_cores TO authenticated;
