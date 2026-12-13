export const ONCALL_DEFAULT_TIME_ZONE = "America/Argentina/Buenos_Aires"
export const ONCALL_DEFAULT_ESCALATION_MINUTES = 5
export const ONCALL_CLAIM_LEASE_MS = 2 * 60 * 1000

export const ONCALL_MODES = ["individual", "group", "primary_secondary"] as const
export const ONCALL_RECURRENCES = ["once", "weekly"] as const
export const ONCALL_ROLES = ["member", "primary", "secondary"] as const
export const ONCALL_OVERRIDE_KINDS = ["replacement", "exception"] as const
export const ONCALL_ROUTE_STATUSES = [
  "active",
  "confirmed",
  "resolved",
  "exhausted",
] as const

export type OnCallMode = (typeof ONCALL_MODES)[number]
export type OnCallRecurrence = (typeof ONCALL_RECURRENCES)[number]
export type OnCallRole = (typeof ONCALL_ROLES)[number]
export type OnCallOverrideKind = (typeof ONCALL_OVERRIDE_KINDS)[number]
export type OnCallRouteStatus = (typeof ONCALL_ROUTE_STATUSES)[number]

export type OnCallParticipant = {
  employeeId: string
  role: OnCallRole
}

export type OnCallAssignment = {
  id: string
  companyId: string
  mode: OnCallMode
  recurrence: OnCallRecurrence
  startsAt: string
  endsAt: string | null
  weekdays: number[]
  coverageStartMinute: number | null
  coverageEndMinute: number | null
  timeZone: string
  escalationMinutes: number
  status: "active" | "finished"
  participants: OnCallParticipant[]
}

export type OnCallOverride = {
  id: string
  companyId: string
  assignmentId: string
  kind: OnCallOverrideKind
  replacedEmployeeId: string
  replacementEmployeeId: string | null
  startsAt: string
  endsAt: string
  createdAt: string
}

export type OnCallStaff = {
  employeeId: string
  enabled: boolean
  canPrimary: boolean
  canSecondary: boolean
}

export type OnCallSlot = {
  employeeId: string
  role: OnCallRole
  source: "assignment" | "replacement" | "exception"
}

export type OnCallWaveKind = "duty" | "administrators"

export type OnCallWave = {
  level: number
  kind: OnCallWaveKind
  employeeIds: string[]
}

export type ResolvedOnCallCoverage = {
  assignmentId: string | null
  mode: OnCallMode | null
  escalationMinutes: number
  noCoverage: boolean
  conflict: boolean
  slots: OnCallSlot[]
  waves: OnCallWave[]
}

export type OnCallConflict = {
  employeeId: string
  assignmentId: string
  otherAssignmentId: string
}

export type OnCallDelivery = {
  employeeId: string
  level: number
  outcome:
    | "reserved"
    | "dispatching"
    | "sent"
    | "failed"
    | "not_attempted"
    | "uncertain"
}

export type OnCallConfirmation = {
  employeeId: string
  level: number
  confirmedAt: string
}

export type OnCallEscalationRoute = {
  alarmId: string
  companyId: string
  status: OnCallRouteStatus
  escalationMinutes: number
  waves: OnCallWave[]
  nextLevel: number | null
  nextDueAt: string | null
  claimToken: string | null
  claimedAt: string | null
  deliveries: OnCallDelivery[]
  confirmations: OnCallConfirmation[]
}
