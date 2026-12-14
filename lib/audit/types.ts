import type { SessionUser } from "@/lib/auth/types"

export const AUDIT_SEVERITIES = {
  INFO: "INFO",
  WARNING: "WARNING",
  CRITICAL: "CRITICAL",
} as const

export type AuditSeverity =
  (typeof AUDIT_SEVERITIES)[keyof typeof AUDIT_SEVERITIES]

export const AUDIT_MODULES = {
  CLIENTES: "clientes",
  TAREAS: "tareas",
  OBRAS: "obras",
  RRHH: "rrhh",
  USUARIOS: "usuarios",
  SISTEMA: "sistema",
  CONTRATISTAS: "contratistas",
  NETWORK: "network",
} as const

export type AuditModule = (typeof AUDIT_MODULES)[keyof typeof AUDIT_MODULES]

export const AUDIT_ENTITY_TYPES = {
  CUSTOMER: "customer",
  TASK: "task",
  PROJECT: "project",
  EMPLOYEE: "employee",
  CREW: "crew",
  CONTRACTOR: "contractor",
  USER: "user",
  SESSION: "session",
  MOBILE_DEVICE: "mobile_device",
  WORK_TEAM_SHIFT: "work_team_shift",
  INCIDENT: "incident",
  NETWORK_AGENT: "network_agent",
  NETWORK_AGENT_JOB: "network_agent_job",
  NETWORK_DEVICE: "network_device",
  MIKROTIK_INTEGRATION: "mikrotik_integration",
} as const

export type AuditEntityType =
  (typeof AUDIT_ENTITY_TYPES)[keyof typeof AUDIT_ENTITY_TYPES]

export const AUDIT_ACTIONS = {
  CUSTOMER_CREATE: "CUSTOMER_CREATE",
  CUSTOMER_UPDATE: "CUSTOMER_UPDATE",
  CUSTOMER_VALIDATE: "CUSTOMER_VALIDATE",
  CUSTOMER_ACTIVATE: "CUSTOMER_ACTIVATE",
  CUSTOMER_ARCHIVE: "CUSTOMER_ARCHIVE",
  CUSTOMER_DELETE: "CUSTOMER_DELETE",
  CUSTOMER_DELETE_PERMANENT: "CUSTOMER_DELETE_PERMANENT",
  TASK_CREATE: "TASK_CREATE",
  TASK_UPDATE: "TASK_UPDATE",
  TASK_ASSIGN_CREW: "TASK_ASSIGN_CREW",
  TASK_RESCHEDULE: "TASK_RESCHEDULE",
  TASK_STATUS_VENCIDA: "TASK_STATUS_VENCIDA",
  TASK_STATUS_EN_CURSO: "TASK_STATUS_EN_CURSO",
  TASK_REQUEST_CLOSE: "TASK_REQUEST_CLOSE",
  TASK_FINISH: "TASK_FINISH",
  TASK_CLOSE: "TASK_CLOSE",
  TASK_DELETE: "TASK_DELETE",
  TASK_DELETE_PERMANENT: "TASK_DELETE_PERMANENT",
  FORCE_DELETE: "FORCE_DELETE",
  PLANNING_CONFIRMED: "PLANNING_CONFIRMED",
  TASK_MATERIAL_LINE_ADD: "TASK_MATERIAL_LINE_ADD",
  TASK_MATERIAL_LINE_UPDATE: "TASK_MATERIAL_LINE_UPDATE",
  TASK_MATERIAL_LINE_DELETE: "TASK_MATERIAL_LINE_DELETE",
  MATERIAL_RESERVATION_CREATED: "MATERIAL_RESERVATION_CREATED",
  MATERIAL_RESERVATION_UPDATED: "MATERIAL_RESERVATION_UPDATED",
  MATERIAL_RESERVATION_RELEASED: "MATERIAL_RESERVATION_RELEASED",
  MATERIAL_CONSUMPTION_CREATED: "MATERIAL_CONSUMPTION_CREATED",
  MATERIAL_RETURN_CREATED: "MATERIAL_RETURN_CREATED",
  PROJECT_CREATE: "PROJECT_CREATE",
  PROJECT_UPDATE: "PROJECT_UPDATE",
  PROJECT_STATUS_CHANGE: "PROJECT_STATUS_CHANGE",
  PROJECT_ARCHIVE: "PROJECT_ARCHIVE",
  PROJECT_DELETE_PERMANENT: "PROJECT_DELETE_PERMANENT",
  CONTRACTOR_DELETE_PERMANENT: "CONTRACTOR_DELETE_PERMANENT",
  EMPLOYEE_CREATE: "EMPLOYEE_CREATE",
  EMPLOYEE_UPDATE: "EMPLOYEE_UPDATE",
  EMPLOYEE_DEACTIVATE: "EMPLOYEE_DEACTIVATE",
  EMPLOYEE_REACTIVATE: "EMPLOYEE_REACTIVATE",
  CREW_CREATE: "CREW_CREATE",
  CREW_UPDATE: "CREW_UPDATE",
  CREW_ARCHIVE: "CREW_ARCHIVE",
  CREW_MEMBER_ADD: "CREW_MEMBER_ADD",
  CREW_MEMBER_REMOVE: "CREW_MEMBER_REMOVE",
  AVAILABILITY_CHANGE: "AVAILABILITY_CHANGE",
  USER_LOGIN: "USER_LOGIN",
  USER_LOGOUT: "USER_LOGOUT",
  USER_CREATE: "USER_CREATE",
  USER_PROVISION: "USER_PROVISION",
  USER_PASSWORD_RESET: "USER_PASSWORD_RESET",
  USER_ROLE_CHANGE: "USER_ROLE_CHANGE",
  USER_DEACTIVATE: "USER_DEACTIVATE",
  USER_REACTIVATE: "USER_REACTIVATE",
  MOBILE_DEVICE_REGISTERED: "MOBILE_DEVICE_REGISTERED",
  MOBILE_DEVICE_ACTIVATED: "MOBILE_DEVICE_ACTIVATED",
  MOBILE_DEVICE_BLOCKED: "MOBILE_DEVICE_BLOCKED",
  SHIFT_STARTED: "SHIFT_STARTED",
  SHIFT_FINISHED: "SHIFT_FINISHED",
  INCIDENT_CREATED: "INCIDENT_CREATED",
  INCIDENT_SUPERVISOR_ACTION: "INCIDENT_SUPERVISOR_ACTION",
  INCIDENT_CLOSED: "INCIDENT_CLOSED",
  NETWORK_AGENT_ENROLLED: "NETWORK_AGENT_ENROLLED",
  NETWORK_AGENT_STATUS_CHANGED: "NETWORK_AGENT_STATUS_CHANGED",
  NETWORK_DISCOVERY_COMPLETED: "NETWORK_DISCOVERY_COMPLETED",
  NETWORK_DISCOVERY_FAILED: "NETWORK_DISCOVERY_FAILED",
  NETWORK_DEVICE_STATUS_CHANGED: "NETWORK_DEVICE_STATUS_CHANGED",
  NETWORK_DEVICE_DISPLAY_NAME_CHANGED: "NETWORK_DEVICE_DISPLAY_NAME_CHANGED",
  MIKROTIK_INTEGRATION_CREATED: "MIKROTIK_INTEGRATION_CREATED",
  MIKROTIK_INTEGRATION_UPDATED: "MIKROTIK_INTEGRATION_UPDATED",
  MIKROTIK_INTEGRATION_TOGGLED: "MIKROTIK_INTEGRATION_TOGGLED",
  MIKROTIK_CONNECTION_TEST: "MIKROTIK_CONNECTION_TEST",
} as const

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]

export type AuditActor =
  | { kind: "user"; sessionUser: SessionUser }
  | { kind: "system" }

export type WriteAuditLogInput = {
  module: AuditModule
  action: AuditAction
  entityType: AuditEntityType
  entityId?: string | null
  entityLabel?: string | null
  description: string
  severity?: AuditSeverity
  performedBy: AuditActor
  metadata?: Record<string, unknown>
  ipAddress?: string | null
  userAgent?: string | null
  /** Required when performedBy is system so demo agents never write production. */
  companyId?: string | null
}

export type AuditLogEntry = {
  id: string
  module: AuditModule
  action: AuditAction | string
  entityType: AuditEntityType | string
  entityId: string | null
  entityLabel: string | null
  description: string
  severity: AuditSeverity
  performedByUserId: string | null
  performedByName: string
  performedByRole: string | null
  ipAddress: string | null
  userAgent: string | null
  metadata: Record<string, unknown>
  createdAt: string
}

export type AuditLogQuery = {
  companyId?: string
  module?: AuditModule
  action?: AuditAction | string
  entityType?: AuditEntityType | string
  entityId?: string
  severity?: AuditSeverity
  performedByUserId?: string
  search?: string
  entityLabel?: string
  otCode?: string
  customerQuery?: string
  projectQuery?: string
  from?: string
  to?: string
  page?: number
  limit?: number
}

export type AuditLogStats = {
  eventsToday: number
  activeUsersToday: number
  tasksCreatedToday: number
  tasksFinishedToday: number
  criticalToday: number
  loginsToday: number
}

export type AuditLogStatsQuery = Pick<AuditLogQuery, "companyId" | "from" | "to">

export type AuditLogQueryResult = {
  entries: AuditLogEntry[]
  total: number
  page: number
  limit: number
}
