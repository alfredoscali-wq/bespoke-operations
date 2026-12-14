-- User-visible alias for managed Network devices.
-- Survives Discovery/Monitoring; never replaces technical identity fields.
ALTER TABLE public.network_devices
  ADD COLUMN IF NOT EXISTS display_name text;

COMMENT ON COLUMN public.network_devices.display_name IS
  'Optional operator-facing alias. Null/blank falls back to hostname or management IP. Not overwritten by Discovery or Monitoring.';
