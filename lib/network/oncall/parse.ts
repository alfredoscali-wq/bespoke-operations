import { ONCALL_DEFAULT_ESCALATION_MINUTES, ONCALL_DEFAULT_TIME_ZONE } from "@/lib/network/oncall/contract"
import type { OnCallAssignment, OnCallOverride, OnCallParticipant } from "@/lib/network/oncall/contract"
import { isOnCallMode, isOnCallRecurrence } from "@/lib/network/oncall/validate"

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("El cuerpo de la solicitud es inválido.")
  }
  return value as Record<string, unknown>
}

function text(value: unknown, message: string): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(message)
  return value.trim()
}

function optionalText(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== "string") throw new Error("Texto inválido.")
  const trimmed = value.trim()
  return trimmed || null
}

export function parseClockMinute(value: unknown): number | null {
  if (value == null || value === "") return null
  if (typeof value === "number" && Number.isInteger(value)) return value
  if (typeof value !== "string") throw new Error("El horario de cobertura es inválido.")
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) throw new Error("El horario de cobertura es inválido.")
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) throw new Error("El horario de cobertura es inválido.")
  return hour * 60 + minute
}

function parseParticipants(value: unknown): OnCallParticipant[] {
  if (!Array.isArray(value)) throw new Error("Faltan las personas de la guardia.")
  return value.map((item) => {
    const row = record(item)
    const role = text(row.role, "La función de la persona es inválida.")
    if (role !== "member" && role !== "primary" && role !== "secondary") {
      throw new Error("La función de la persona es inválida.")
    }
    return { employeeId: text(row.employeeId, "La persona es inválida."), role }
  })
}

export function parseOnCallAssignment(
  value: unknown,
  companyId: string,
  id: string
): OnCallAssignment {
  const body = record(value)
  if (typeof body.companyId === "string" && body.companyId.trim() && body.companyId.trim() !== companyId) {
    throw new Error("La empresa de la solicitud no coincide con la sesión.")
  }
  const mode = text(body.mode, "La modalidad es inválida.")
  const recurrence = text(body.recurrence, "La repetición es inválida.")
  if (!isOnCallMode(mode) || !isOnCallRecurrence(recurrence)) {
    throw new Error("La modalidad o la repetición es inválida.")
  }
  const weekdays = Array.isArray(body.weekdays)
    ? body.weekdays.filter((day): day is number => typeof day === "number")
    : []
  const escalation = body.escalationMinutes == null
    ? ONCALL_DEFAULT_ESCALATION_MINUTES
    : Number(body.escalationMinutes)
  if (!Number.isInteger(escalation)) throw new Error("El plazo de escalamiento es inválido.")
  return {
    id,
    companyId,
    mode,
    recurrence,
    startsAt: text(body.startsAt, "Falta el inicio."),
    endsAt: optionalText(body.endsAt),
    weekdays,
    coverageStartMinute: parseClockMinute(body.coverageStart ?? body.coverageStartMinute),
    coverageEndMinute: parseClockMinute(body.coverageEnd ?? body.coverageEndMinute),
    timeZone: optionalText(body.timeZone) ?? ONCALL_DEFAULT_TIME_ZONE,
    escalationMinutes: escalation,
    status: "active",
    participants: parseParticipants(body.participants),
  }
}

export function parseOnCallOverride(value: unknown, companyId: string, id: string): {
  override: OnCallOverride
  reason: string | null
} {
  const body = record(value)
  if (typeof body.companyId === "string" && body.companyId.trim() && body.companyId.trim() !== companyId) {
    throw new Error("La empresa de la solicitud no coincide con la sesión.")
  }
  const kind = text(body.kind, "El tipo de cambio es inválido.")
  if (kind !== "replacement" && kind !== "exception") {
    throw new Error("El tipo de cambio es inválido.")
  }
  return {
    reason: optionalText(body.reason),
    override: {
      id,
      companyId,
      assignmentId: text(body.assignmentId, "Falta la asignación."),
      kind,
      replacedEmployeeId: text(body.replacedEmployeeId, "Falta la persona reemplazada."),
      replacementEmployeeId: optionalText(body.replacementEmployeeId),
      startsAt: text(body.startsAt, "Falta el inicio."),
      endsAt: text(body.endsAt, "Falta la finalización."),
      createdAt: new Date().toISOString(),
    },
  }
}
