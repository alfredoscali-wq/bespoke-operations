import type {
  OnCallAssignment,
  OnCallMode,
  OnCallOverride,
  OnCallParticipant,
  OnCallRecurrence,
  OnCallRole,
  OnCallStaff,
} from "@/lib/network/oncall/contract"
import { findScheduleConflicts } from "@/lib/network/oncall/coverage"

export type OnCallValidation = { ok: true } | { ok: false; message: string }

function fail(message: string): OnCallValidation {
  return { ok: false, message }
}

function roleAllowed(staff: OnCallStaff | undefined, role: OnCallRole): boolean {
  if (!staff?.enabled) return false
  if (role === "primary") return staff.canPrimary
  if (role === "secondary") return staff.canSecondary
  return staff.canPrimary || staff.canSecondary
}

export function validateAssignment(input: {
  candidate: OnCallAssignment
  existing: readonly OnCallAssignment[]
  staff: readonly OnCallStaff[]
  overrides?: readonly OnCallOverride[]
}): OnCallValidation {
  const { candidate } = input
  if (candidate.escalationMinutes < 1 || candidate.escalationMinutes > 1440) {
    return fail("El plazo de escalamiento debe estar entre 1 y 1440 minutos.")
  }
  if (candidate.endsAt != null && candidate.endsAt <= candidate.startsAt) {
    return fail("La finalización debe ser posterior al inicio.")
  }
  if (candidate.recurrence === "once" && candidate.endsAt == null) {
    return fail("Una asignación puntual necesita fecha y hora de finalización.")
  }
  if (candidate.recurrence === "weekly") {
    if (candidate.weekdays.length === 0) return fail("La repetición semanal necesita días de cobertura.")
    if (candidate.coverageStartMinute == null || candidate.coverageEndMinute == null) {
      return fail("La repetición semanal necesita horario de inicio y fin.")
    }
  }
  const minutes = [candidate.coverageStartMinute, candidate.coverageEndMinute]
  if (minutes.some((minute) => minute != null && (minute < 0 || minute > 1439))) {
    return fail("El horario de cobertura es inválido.")
  }
  if (new Set(candidate.weekdays).size !== candidate.weekdays.length) {
    return fail("Los días de cobertura están repetidos.")
  }
  if (candidate.weekdays.some((day) => day < 1 || day > 7)) {
    return fail("Los días de cobertura son inválidos.")
  }
  const shape = validateParticipants(candidate.mode, candidate.participants)
  if (!shape.ok) return shape
  const staffById = new Map(input.staff.map((member) => [member.employeeId, member]))
  for (const participant of candidate.participants) {
    if (!roleAllowed(staffById.get(participant.employeeId), participant.role)) {
      return fail("Una persona asignada no está habilitada para esa función de guardia.")
    }
  }
  const conflicts = findScheduleConflicts({
    candidate,
    existing: input.existing,
    overrides: input.overrides,
  })
  if (conflicts.length > 0) {
    return fail("La asignación se superpone con otra cobertura de la misma persona.")
  }
  return { ok: true }
}

export function validateParticipants(
  mode: OnCallMode,
  participants: readonly OnCallParticipant[]
): OnCallValidation {
  const ids = participants.map((participant) => participant.employeeId)
  if (new Set(ids).size !== ids.length) {
    return fail("Una persona no puede ocupar dos lugares en la misma asignación.")
  }
  if (mode === "individual") {
    if (participants.length !== 1 || participants[0]?.role !== "member") {
      return fail("La guardia individual requiere una sola persona.")
    }
    return { ok: true }
  }
  if (mode === "group") {
    if (participants.length < 1 || participants.some((participant) => participant.role !== "member")) {
      return fail("La guardia grupal requiere una o más personas en el mismo turno.")
    }
    return { ok: true }
  }
  const primary = participants.filter((participant) => participant.role === "primary")
  const secondary = participants.filter((participant) => participant.role === "secondary")
  if (primary.length !== 1 || secondary.length !== 1 || participants.length !== 2) {
    return fail("La guardia principal y secundaria requiere una persona en cada función.")
  }
  return { ok: true }
}

export function validateOverride(input: {
  override: OnCallOverride
  assignment: OnCallAssignment | null
  existingOverrides: readonly OnCallOverride[]
  existingAssignments: readonly OnCallAssignment[]
  staff: readonly OnCallStaff[]
}): OnCallValidation {
  const { override, assignment } = input
  if (!assignment || assignment.companyId !== override.companyId) {
    return fail("La asignación de guardia no existe.")
  }
  if (assignment.status !== "active") return fail("La asignación ya está finalizada.")
  if (override.endsAt <= override.startsAt) {
    return fail("La finalización del cambio debe ser posterior al inicio.")
  }
  const replaced = assignment.participants.some(
    (participant) => participant.employeeId === override.replacedEmployeeId
  )
  if (!replaced) return fail("La persona reemplazada no integra esa asignación.")
  if (override.kind === "replacement" && !override.replacementEmployeeId) {
    return fail("El reemplazo necesita una persona reemplazante.")
  }
  if (override.replacementEmployeeId === override.replacedEmployeeId) {
    return fail("La persona reemplazante debe ser distinta.")
  }
  if (
    override.replacementEmployeeId &&
    assignment.participants.some(
      (participant) => participant.employeeId === override.replacementEmployeeId
    )
  ) {
    return fail("La persona reemplazante ya integra esa asignación.")
  }
  if (override.replacementEmployeeId) {
    const staff = input.staff.find((member) => member.employeeId === override.replacementEmployeeId)
    const role = assignment.participants.find(
      (participant) => participant.employeeId === override.replacedEmployeeId
    )?.role
    if (!staff?.enabled || !role) {
      return fail("La persona reemplazante no está habilitada para guardias.")
    }
    if (role === "primary" && !staff.canPrimary) {
      return fail("La persona reemplazante no puede actuar como principal.")
    }
    if (role === "secondary" && !staff.canSecondary) {
      return fail("La persona reemplazante no puede actuar como secundaria.")
    }
    if (role === "member" && !staff.canPrimary && !staff.canSecondary) {
      return fail("La persona reemplazante no está habilitada para guardias.")
    }
  }
  const overlaps = input.existingOverrides.some(
    (current) =>
      current.id !== override.id &&
      current.assignmentId === override.assignmentId &&
      current.replacedEmployeeId === override.replacedEmployeeId &&
      current.startsAt < override.endsAt &&
      override.startsAt < current.endsAt
  )
  if (overlaps) return fail("Ya existe un reemplazo o excepción en ese período.")
  if (!override.replacementEmployeeId) return { ok: true }
  const synthetic: OnCallAssignment = {
    ...assignment,
    id: `${assignment.id}:override:${override.id}`,
    recurrence: "once",
    startsAt: override.startsAt,
    endsAt: override.endsAt,
    weekdays: [],
    coverageStartMinute: null,
    coverageEndMinute: null,
    participants: [{ employeeId: override.replacementEmployeeId, role: "member" }],
  }
  const conflicts = findScheduleConflicts({
    candidate: synthetic,
    existing: input.existingAssignments.filter((item) => item.id !== assignment.id),
  })
  if (conflicts.length > 0) {
    return fail("La persona reemplazante ya tiene otra cobertura en ese período.")
  }
  return { ok: true }
}

export function isOnCallMode(value: string): value is OnCallMode {
  return value === "individual" || value === "group" || value === "primary_secondary"
}

export function isOnCallRecurrence(value: string): value is OnCallRecurrence {
  return value === "once" || value === "weekly"
}
