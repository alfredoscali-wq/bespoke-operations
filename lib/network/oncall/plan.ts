import type { SupabaseClient } from "@supabase/supabase-js"

import type {
  OnCallAssignment,
  OnCallMode,
  OnCallOverride,
  OnCallParticipant,
  OnCallRecurrence,
  OnCallRole,
  OnCallStaff,
} from "@/lib/network/oncall/contract"
import { ONCALL_DEFAULT_TIME_ZONE } from "@/lib/network/oncall/contract"
import { expandOnCallCalendar, type CalendarEntry } from "@/lib/network/oncall/coverage"
import { validateAssignment, validateOverride } from "@/lib/network/oncall/validate"
import type { Json } from "@/lib/supabase/database.types"

type AssignmentRow = {
  id: string
  company_id: string
  mode: string
  recurrence: string
  starts_at: string
  ends_at: string | null
  weekdays: number[] | null
  coverage_start_minute: number | null
  coverage_end_minute: number | null
  time_zone: string
  escalation_minutes: number
  status: string
}

type ParticipantRow = {
  assignment_id: string
  employee_id: string
  role: string
}

function asMode(value: string): OnCallMode {
  if (value === "individual" || value === "group" || value === "primary_secondary") return value
  return "individual"
}

function asRecurrence(value: string): OnCallRecurrence {
  return value === "weekly" ? "weekly" : "once"
}

function asRole(value: string): OnCallRole {
  if (value === "primary" || value === "secondary") return value
  return "member"
}

function mapAssignment(row: AssignmentRow, participants: readonly ParticipantRow[]): OnCallAssignment {
  return {
    id: row.id,
    companyId: row.company_id,
    mode: asMode(row.mode),
    recurrence: asRecurrence(row.recurrence),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    weekdays: row.weekdays ?? [],
    coverageStartMinute: row.coverage_start_minute,
    coverageEndMinute: row.coverage_end_minute,
    timeZone: row.time_zone || ONCALL_DEFAULT_TIME_ZONE,
    escalationMinutes: row.escalation_minutes,
    status: row.status === "finished" ? "finished" : "active",
    participants: participants
      .filter((participant) => participant.assignment_id === row.id)
      .map((participant) => ({
        employeeId: participant.employee_id,
        role: asRole(participant.role),
      })),
  }
}

export async function loadOnCallPlan(
  client: SupabaseClient,
  companyId: string
): Promise<{
  staff: OnCallStaff[]
  assignments: OnCallAssignment[]
  overrides: OnCallOverride[]
}> {
  const [staffResult, assignmentResult, participantResult, overrideResult] = await Promise.all([
    client
      .from("network_oncall_staff")
      .select("employee_id, enabled, can_primary, can_secondary")
      .eq("company_id", companyId),
    client
      .from("network_oncall_assignments")
      .select("id, company_id, mode, recurrence, starts_at, ends_at, weekdays, coverage_start_minute, coverage_end_minute, time_zone, escalation_minutes, status")
      .eq("company_id", companyId),
    client
      .from("network_oncall_participants")
      .select("assignment_id, employee_id, role")
      .eq("company_id", companyId),
    client
      .from("network_oncall_overrides")
      .select("id, company_id, assignment_id, kind, replaced_employee_id, replacement_employee_id, starts_at, ends_at, created_at")
      .eq("company_id", companyId),
  ])
  if (staffResult.error) throw new Error(staffResult.error.message)
  if (assignmentResult.error) throw new Error(assignmentResult.error.message)
  if (participantResult.error) throw new Error(participantResult.error.message)
  if (overrideResult.error) throw new Error(overrideResult.error.message)

  const participants = (participantResult.data ?? []) as ParticipantRow[]
  return {
    staff: (staffResult.data ?? []).map((row) => ({
      employeeId: row.employee_id,
      enabled: row.enabled,
      canPrimary: row.can_primary,
      canSecondary: row.can_secondary,
    })),
    assignments: ((assignmentResult.data ?? []) as AssignmentRow[]).map((row) =>
      mapAssignment(row, participants)
    ),
    overrides: (overrideResult.data ?? []).map((row) => ({
      id: row.id,
      companyId: row.company_id,
      assignmentId: row.assignment_id,
      kind: row.kind === "exception" ? "exception" : "replacement",
      replacedEmployeeId: row.replaced_employee_id,
      replacementEmployeeId: row.replacement_employee_id,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      createdAt: row.created_at,
    })),
  }
}

async function writePlanEvent(
  client: SupabaseClient,
  input: {
    companyId: string
    actorId: string | null
    eventType: string
    assignmentId?: string | null
    overrideId?: string | null
    employeeId?: string | null
    detail?: Json
  }
) {
  const { error } = await client.from("network_oncall_events").insert({
    company_id: input.companyId,
    actor_id: input.actorId,
    event_type: input.eventType,
    assignment_id: input.assignmentId ?? null,
    override_id: input.overrideId ?? null,
    employee_id: input.employeeId ?? null,
    detail: input.detail ?? {},
  })
  if (error) throw new Error(error.message)
}

export async function saveOnCallStaff(
  client: SupabaseClient,
  input: {
    companyId: string
    actorId: string | null
    employeeId: string
    enabled: boolean
    canPrimary: boolean
    canSecondary: boolean
  }
) {
  const { data: employee, error: employeeError } = await client
    .from("employees")
    .select("id")
    .eq("company_id", input.companyId)
    .eq("id", input.employeeId)
    .is("deleted_at", null)
    .maybeSingle()
  if (employeeError) throw new Error(employeeError.message)
  if (!employee) throw new Error("El empleado no pertenece a la empresa.")
  if (input.enabled && !input.canPrimary && !input.canSecondary) {
    throw new Error("La persona habilitada debe poder actuar como principal, secundaria o ambas.")
  }
  const { error } = await client.from("network_oncall_staff").upsert({
    company_id: input.companyId,
    employee_id: input.employeeId,
    enabled: input.enabled,
    can_primary: input.canPrimary,
    can_secondary: input.canSecondary,
    updated_by: input.actorId,
  })
  if (error) throw new Error(error.message)
  await writePlanEvent(client, {
    companyId: input.companyId,
    actorId: input.actorId,
    employeeId: input.employeeId,
    eventType: "staff_updated",
    detail: {
      enabled: input.enabled,
      canPrimary: input.canPrimary,
      canSecondary: input.canSecondary,
    },
  })
}

async function replaceParticipants(
  client: SupabaseClient,
  companyId: string,
  assignmentId: string,
  participants: readonly OnCallParticipant[]
) {
  const { error: deleteError } = await client
    .from("network_oncall_participants")
    .delete()
    .eq("company_id", companyId)
    .eq("assignment_id", assignmentId)
  if (deleteError) throw new Error(deleteError.message)
  if (participants.length === 0) return
  const { error } = await client.from("network_oncall_participants").insert(
    participants.map((participant) => ({
      company_id: companyId,
      assignment_id: assignmentId,
      employee_id: participant.employeeId,
      role: participant.role,
    }))
  )
  if (error) throw new Error(error.message)
}

export async function createOnCallAssignment(
  client: SupabaseClient,
  input: { companyId: string; actorId: string | null; assignment: OnCallAssignment }
) {
  const plan = await loadOnCallPlan(client, input.companyId)
  const validation = validateAssignment({
    candidate: input.assignment,
    existing: plan.assignments,
    staff: plan.staff,
    overrides: plan.overrides,
  })
  if (!validation.ok) throw new Error(validation.message)
  const { error } = await client.from("network_oncall_assignments").insert({
    id: input.assignment.id,
    company_id: input.companyId,
    mode: input.assignment.mode,
    recurrence: input.assignment.recurrence,
    starts_at: input.assignment.startsAt,
    ends_at: input.assignment.endsAt,
    weekdays: input.assignment.weekdays,
    coverage_start_minute: input.assignment.coverageStartMinute,
    coverage_end_minute: input.assignment.coverageEndMinute,
    time_zone: input.assignment.timeZone || ONCALL_DEFAULT_TIME_ZONE,
    escalation_minutes: input.assignment.escalationMinutes,
    status: "active",
    created_by: input.actorId,
    updated_by: input.actorId,
  })
  if (error) throw new Error(error.message)
  await replaceParticipants(client, input.companyId, input.assignment.id, input.assignment.participants)
  await writePlanEvent(client, {
    companyId: input.companyId,
    actorId: input.actorId,
    assignmentId: input.assignment.id,
    eventType: "assignment_created",
    detail: { mode: input.assignment.mode, recurrence: input.assignment.recurrence },
  })
}

export async function updateOnCallAssignment(
  client: SupabaseClient,
  input: { companyId: string; actorId: string | null; assignment: OnCallAssignment }
) {
  const plan = await loadOnCallPlan(client, input.companyId)
  const current = plan.assignments.find((assignment) => assignment.id === input.assignment.id)
  if (!current || current.status !== "active") throw new Error("La asignación no está activa.")
  const validation = validateAssignment({
    candidate: { ...input.assignment, status: "active" },
    existing: plan.assignments,
    staff: plan.staff,
    overrides: plan.overrides,
  })
  if (!validation.ok) throw new Error(validation.message)
  const { error } = await client
    .from("network_oncall_assignments")
    .update({
      mode: input.assignment.mode,
      recurrence: input.assignment.recurrence,
      starts_at: input.assignment.startsAt,
      ends_at: input.assignment.endsAt,
      weekdays: input.assignment.weekdays,
      coverage_start_minute: input.assignment.coverageStartMinute,
      coverage_end_minute: input.assignment.coverageEndMinute,
      time_zone: input.assignment.timeZone || ONCALL_DEFAULT_TIME_ZONE,
      escalation_minutes: input.assignment.escalationMinutes,
      updated_by: input.actorId,
    })
    .eq("company_id", input.companyId)
    .eq("id", input.assignment.id)
    .eq("status", "active")
  if (error) throw new Error(error.message)
  await replaceParticipants(client, input.companyId, input.assignment.id, input.assignment.participants)
  await writePlanEvent(client, {
    companyId: input.companyId,
    actorId: input.actorId,
    assignmentId: input.assignment.id,
    eventType: "assignment_updated",
  })
}

export async function finishOnCallAssignment(
  client: SupabaseClient,
  input: { companyId: string; actorId: string | null; assignmentId: string; finishedAt: string }
) {
  const { data, error } = await client
    .from("network_oncall_assignments")
    .update({
      status: "finished",
      finished_at: input.finishedAt,
      finished_by: input.actorId,
      updated_by: input.actorId,
    })
    .eq("company_id", input.companyId)
    .eq("id", input.assignmentId)
    .eq("status", "active")
    .select("id")
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error("La asignación no está activa.")
  await writePlanEvent(client, {
    companyId: input.companyId,
    actorId: input.actorId,
    assignmentId: input.assignmentId,
    eventType: "assignment_finished",
  })
}

export async function createOnCallOverride(
  client: SupabaseClient,
  input: {
    companyId: string
    actorId: string | null
    override: OnCallOverride
    reason?: string | null
  }
) {
  const plan = await loadOnCallPlan(client, input.companyId)
  const assignment = plan.assignments.find((item) => item.id === input.override.assignmentId) ?? null
  const validation = validateOverride({
    override: input.override,
    assignment,
    existingOverrides: plan.overrides,
    existingAssignments: plan.assignments,
    staff: plan.staff,
  })
  if (!validation.ok) throw new Error(validation.message)
  const { error } = await client.from("network_oncall_overrides").insert({
    id: input.override.id,
    company_id: input.companyId,
    assignment_id: input.override.assignmentId,
    kind: input.override.kind,
    replaced_employee_id: input.override.replacedEmployeeId,
    replacement_employee_id: input.override.replacementEmployeeId,
    starts_at: input.override.startsAt,
    ends_at: input.override.endsAt,
    reason: input.reason ?? null,
    created_by: input.actorId,
  })
  if (error) throw new Error(error.message)
  await writePlanEvent(client, {
    companyId: input.companyId,
    actorId: input.actorId,
    assignmentId: input.override.assignmentId,
    overrideId: input.override.id,
    employeeId: input.override.replacedEmployeeId,
    eventType: input.override.kind === "exception" ? "exception_created" : "replacement_created",
    detail: {
      replacementEmployeeId: input.override.replacementEmployeeId,
      startsAt: input.override.startsAt,
      endsAt: input.override.endsAt,
    },
  })
}

export async function listOnCallEvents(client: SupabaseClient, companyId: string) {
  const { data, error } = await client
    .from("network_oncall_events")
    .select("id, event_type, actor_id, employee_id, assignment_id, override_id, alarm_id, detail, created_at")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(300)
  if (error) throw new Error(error.message)
  return data ?? []
}

export function onCallCalendar(input: {
  from: string
  to: string
  assignments: readonly OnCallAssignment[]
  overrides: readonly OnCallOverride[]
}): CalendarEntry[] {
  return expandOnCallCalendar(input)
}

export async function listOnCallDirectory(client: SupabaseClient, companyId: string) {
  const { data, error } = await client
    .from("employees")
    .select("id, first_name, last_name, email, job_title, system_role, employment_status")
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .order("last_name", { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map((employee) => ({
    id: employee.id,
    name: `${employee.first_name} ${employee.last_name}`.trim(),
    email: employee.email,
    jobTitle: employee.job_title,
    systemRole: employee.system_role,
    employmentStatus: employee.employment_status,
  }))
}
