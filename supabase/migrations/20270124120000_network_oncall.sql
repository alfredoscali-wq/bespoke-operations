-- Guardias de Network. No cambia alarmas, monitoring, discovery ni la auditoría de recuperación.

CREATE TABLE public.network_oncall_staff (
  company_id uuid NOT NULL REFERENCES public.companies (id),
  employee_id uuid NOT NULL REFERENCES public.employees (id),
  enabled boolean NOT NULL DEFAULT true,
  can_primary boolean NOT NULL DEFAULT false,
  can_secondary boolean NOT NULL DEFAULT false,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, employee_id),
  CONSTRAINT network_oncall_staff_capability
    CHECK (NOT enabled OR can_primary OR can_secondary)
);

CREATE TABLE public.network_oncall_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  mode text NOT NULL CHECK (mode IN ('individual', 'group', 'primary_secondary')),
  recurrence text NOT NULL CHECK (recurrence IN ('once', 'weekly')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  weekdays integer[] NOT NULL DEFAULT '{}',
  coverage_start_minute integer,
  coverage_end_minute integer,
  time_zone text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  escalation_minutes integer NOT NULL DEFAULT 5,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
  finished_at timestamptz,
  finished_by uuid,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT network_oncall_assignments_window
    CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT network_oncall_assignments_once_closed
    CHECK (recurrence <> 'once' OR ends_at IS NOT NULL),
  CONSTRAINT network_oncall_assignments_escalation
    CHECK (escalation_minutes BETWEEN 1 AND 1440),
  CONSTRAINT network_oncall_assignments_minutes
    CHECK (
      (coverage_start_minute IS NULL AND coverage_end_minute IS NULL)
      OR (
        coverage_start_minute BETWEEN 0 AND 1439
        AND coverage_end_minute BETWEEN 0 AND 1439
      )
    )
);

CREATE TABLE public.network_oncall_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  assignment_id uuid NOT NULL REFERENCES public.network_oncall_assignments (id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees (id),
  role text NOT NULL CHECK (role IN ('member', 'primary', 'secondary')),
  UNIQUE (assignment_id, employee_id)
);

CREATE TABLE public.network_oncall_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  assignment_id uuid NOT NULL REFERENCES public.network_oncall_assignments (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('replacement', 'exception')),
  replaced_employee_id uuid NOT NULL REFERENCES public.employees (id),
  replacement_employee_id uuid REFERENCES public.employees (id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT network_oncall_overrides_window CHECK (ends_at > starts_at),
  CONSTRAINT network_oncall_overrides_replacement_person
    CHECK (kind <> 'replacement' OR replacement_employee_id IS NOT NULL),
  CONSTRAINT network_oncall_overrides_distinct
    CHECK (replacement_employee_id IS NULL OR replacement_employee_id <> replaced_employee_id)
);

CREATE TABLE public.network_oncall_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  assignment_id uuid,
  override_id uuid,
  alarm_id uuid,
  employee_id uuid,
  event_type text NOT NULL,
  actor_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.network_oncall_alarm_routes (
  alarm_id uuid PRIMARY KEY REFERENCES public.network_alarms (id),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  assignment_id uuid,
  mode text,
  escalation_minutes integer NOT NULL,
  no_coverage boolean NOT NULL DEFAULT false,
  schedule_conflict boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('active', 'confirmed', 'resolved', 'exhausted')),
  waves jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_level integer,
  next_due_at timestamptz,
  claim_token uuid,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.network_oncall_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id),
  alarm_id uuid NOT NULL REFERENCES public.network_alarms (id),
  employee_id uuid NOT NULL REFERENCES public.employees (id),
  level integer NOT NULL,
  recipient_role text NOT NULL,
  send_outcome text NOT NULL CHECK (send_outcome IN ('reserved', 'sent', 'failed', 'not_attempted')),
  error_code text,
  attempted_at timestamptz,
  sent_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (alarm_id, employee_id)
);

CREATE INDEX network_oncall_assignments_company_idx
  ON public.network_oncall_assignments (company_id, status, starts_at);
CREATE INDEX network_oncall_events_company_idx
  ON public.network_oncall_events (company_id, created_at DESC);
CREATE INDEX network_oncall_routes_due_idx
  ON public.network_oncall_alarm_routes (status, next_due_at);
CREATE INDEX network_oncall_deliveries_employee_idx
  ON public.network_oncall_deliveries (company_id, employee_id, alarm_id);

CREATE TRIGGER network_oncall_staff_set_updated_at
  BEFORE UPDATE ON public.network_oncall_staff
  FOR EACH ROW EXECUTE FUNCTION public.set_network_updated_at();
CREATE TRIGGER network_oncall_assignments_set_updated_at
  BEFORE UPDATE ON public.network_oncall_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_network_updated_at();
CREATE TRIGGER network_oncall_routes_set_updated_at
  BEFORE UPDATE ON public.network_oncall_alarm_routes
  FOR EACH ROW EXECUTE FUNCTION public.set_network_updated_at();

ALTER TABLE public.network_oncall_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_alarm_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_oncall_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY network_oncall_staff_select ON public.network_oncall_staff
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR employee_id = public.auth_user_employee_id()
    )
  );
CREATE POLICY network_oncall_staff_write ON public.network_oncall_staff
  FOR ALL USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  ) WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_oncall_assignments_select ON public.network_oncall_assignments
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR EXISTS (
        SELECT 1 FROM public.network_oncall_participants participant
        WHERE participant.assignment_id = network_oncall_assignments.id
          AND participant.employee_id = public.auth_user_employee_id()
      )
    )
  );
CREATE POLICY network_oncall_assignments_write ON public.network_oncall_assignments
  FOR ALL USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  ) WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_oncall_participants_select ON public.network_oncall_participants
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR employee_id = public.auth_user_employee_id()
    )
  );
CREATE POLICY network_oncall_participants_write ON public.network_oncall_participants
  FOR ALL USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  ) WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_oncall_overrides_select ON public.network_oncall_overrides
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR replaced_employee_id = public.auth_user_employee_id()
      OR replacement_employee_id = public.auth_user_employee_id()
    )
  );
CREATE POLICY network_oncall_overrides_write ON public.network_oncall_overrides
  FOR ALL USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  ) WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_oncall_events_select ON public.network_oncall_events
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR employee_id = public.auth_user_employee_id()
    )
  );
CREATE POLICY network_oncall_events_insert ON public.network_oncall_events
  FOR INSERT WITH CHECK (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
    AND NOT public.auth_is_demo_platform_read_only()
  );

CREATE POLICY network_oncall_routes_select ON public.network_oncall_alarm_routes
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND public.auth_user_system_role() = 'administrador'
  );

CREATE POLICY network_oncall_deliveries_select ON public.network_oncall_deliveries
  FOR SELECT USING (
    company_id = public.auth_user_company_id()
    AND public.auth_user_has_allowed_module('network')
    AND (
      public.auth_user_system_role() = 'administrador'
      OR employee_id = public.auth_user_employee_id()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.network_oncall_staff TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.network_oncall_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.network_oncall_participants TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.network_oncall_overrides TO authenticated;
GRANT SELECT, INSERT ON public.network_oncall_events TO authenticated;
GRANT SELECT ON public.network_oncall_alarm_routes TO authenticated;
GRANT SELECT ON public.network_oncall_deliveries TO authenticated;

COMMENT ON TABLE public.network_oncall_assignments IS
  'Planificación única de guardias de Network por empresa. No genera alarmas.';
COMMENT ON COLUMN public.network_oncall_overrides.kind IS
  'replacement sustituye a la persona durante el período. exception la quita; si hay reemplazante, cubre ese hueco sin editar la asignación.';
COMMENT ON TABLE public.network_oncall_deliveries IS
  'Destinatarios ya reservados para una alarma. La confirmación no resuelve la alarma.';
