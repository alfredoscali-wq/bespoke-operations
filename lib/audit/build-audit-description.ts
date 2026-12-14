import { AUDIT_ACTIONS } from "@/lib/audit/types"

type BuildAuditDescriptionInput = {
  action: string
  entityLabel?: string | null
  fallback?: string
}

export function buildAuditDescription(input: BuildAuditDescriptionInput): string {
  const label = input.entityLabel?.trim()
  const fallback = input.fallback?.trim()

  switch (input.action) {
    case AUDIT_ACTIONS.CUSTOMER_CREATE:
      return label ? `Cliente creado: ${label}.` : "Cliente creado."
    case AUDIT_ACTIONS.CUSTOMER_UPDATE:
      return label ? `Cliente editado: ${label}.` : "Cliente editado."
    case AUDIT_ACTIONS.CUSTOMER_VALIDATE:
      return label ? `Cliente validado: ${label}.` : "Cliente validado."
    case AUDIT_ACTIONS.CUSTOMER_ACTIVATE:
      return label ? `Cliente activado: ${label}.` : "Cliente activado."
    case AUDIT_ACTIONS.CUSTOMER_ARCHIVE:
      return label ? `Cliente archivado: ${label}.` : "Cliente archivado."
    case AUDIT_ACTIONS.CUSTOMER_DELETE:
      return "Cliente eliminado (sin actividad operativa)."
    case AUDIT_ACTIONS.CUSTOMER_DELETE_PERMANENT:
      return label
        ? `Cliente eliminado definitivamente: ${label}.`
        : "Cliente eliminado definitivamente."
    case AUDIT_ACTIONS.TASK_CREATE:
      return label
        ? `Orden de trabajo creada: ${label}.`
        : "Orden de trabajo creada."
    case AUDIT_ACTIONS.TASK_UPDATE:
      return label
        ? `Orden de trabajo editada: ${label}.`
        : "Orden de trabajo editada."
    case AUDIT_ACTIONS.TASK_ASSIGN_CREW:
      return label
        ? `Cuadrilla asignada a orden de trabajo: ${label}.`
        : "Cuadrilla asignada a orden de trabajo."
    case AUDIT_ACTIONS.TASK_RESCHEDULE:
      return label
        ? `Orden de trabajo reprogramada: ${label}.`
        : "Orden de trabajo reprogramada."
    case AUDIT_ACTIONS.TASK_STATUS_VENCIDA:
      return label
        ? `Orden de trabajo marcada como Vencida automáticamente: ${label}.`
        : "Orden de trabajo marcada como Vencida automáticamente."
    case AUDIT_ACTIONS.TASK_STATUS_EN_CURSO:
      return label
        ? `Orden de trabajo iniciada (En curso): ${label}.`
        : "Orden de trabajo iniciada (En curso)."
    case AUDIT_ACTIONS.TASK_REQUEST_CLOSE:
      return label
        ? `Solicitud de cierre de orden de trabajo: ${label}.`
        : "Solicitud de cierre de orden de trabajo."
    case AUDIT_ACTIONS.TASK_FINISH:
      return label
        ? `Orden de trabajo finalizada: ${label}.`
        : "Orden de trabajo finalizada."
    case AUDIT_ACTIONS.TASK_CLOSE:
      return label
        ? `Orden de trabajo cerrada: ${label}.`
        : "Orden de trabajo cerrada."
    case AUDIT_ACTIONS.TASK_DELETE:
      return label
        ? `Orden de trabajo eliminada: ${label}.`
        : "Orden de trabajo eliminada."
    case AUDIT_ACTIONS.TASK_DELETE_PERMANENT:
      return label
        ? `Orden de trabajo eliminada definitivamente: ${label}.`
        : "Orden de trabajo eliminada definitivamente."
    case AUDIT_ACTIONS.FORCE_DELETE:
      return label
        ? `Eliminación forzada (Administrador): ${label}.`
        : "Eliminación forzada (Administrador)."
    case AUDIT_ACTIONS.PLANNING_CONFIRMED:
      return input.fallback?.trim() || "Planificación confirmada."
    case AUDIT_ACTIONS.PROJECT_CREATE:
      return label ? `Obra creada: ${label}.` : "Obra creada."
    case AUDIT_ACTIONS.PROJECT_UPDATE:
      return label ? `Obra editada: ${label}.` : "Obra editada."
    case AUDIT_ACTIONS.PROJECT_STATUS_CHANGE:
      return label ? `Cambio de estado de obra: ${label}.` : "Cambio de estado de obra."
    case AUDIT_ACTIONS.PROJECT_ARCHIVE:
      return label ? `Obra archivada: ${label}.` : "Obra archivada."
    case AUDIT_ACTIONS.PROJECT_DELETE_PERMANENT:
      return label
        ? `Obra eliminada definitivamente: ${label}.`
        : "Obra eliminada definitivamente."
    case AUDIT_ACTIONS.CONTRACTOR_DELETE_PERMANENT:
      return label
        ? `Contratista eliminado definitivamente: ${label}.`
        : "Contratista eliminado definitivamente."
    case AUDIT_ACTIONS.EMPLOYEE_CREATE:
      return label ? `Alta de empleado: ${label}.` : "Alta de empleado."
    case AUDIT_ACTIONS.EMPLOYEE_UPDATE:
      return label ? `Empleado editado: ${label}.` : "Empleado editado."
    case AUDIT_ACTIONS.EMPLOYEE_DEACTIVATE:
      return label ? `Baja de empleado: ${label}.` : "Baja de empleado."
    case AUDIT_ACTIONS.EMPLOYEE_REACTIVATE:
      return label ? `Empleado reactivado: ${label}.` : "Empleado reactivado."
    case AUDIT_ACTIONS.CREW_CREATE:
      return label ? `Cuadrilla creada: ${label}.` : "Cuadrilla creada."
    case AUDIT_ACTIONS.CREW_UPDATE:
      return label ? `Cuadrilla editada: ${label}.` : "Cuadrilla editada."
    case AUDIT_ACTIONS.CREW_ARCHIVE:
      return label ? `Cuadrilla archivada: ${label}.` : "Cuadrilla archivada."
    case AUDIT_ACTIONS.CREW_MEMBER_ADD:
      return label
        ? `Operario agregado a cuadrilla: ${label}.`
        : "Operario agregado a cuadrilla."
    case AUDIT_ACTIONS.CREW_MEMBER_REMOVE:
      return label
        ? `Operario removido de cuadrilla: ${label}.`
        : "Operario removido de cuadrilla."
    case AUDIT_ACTIONS.AVAILABILITY_CHANGE:
      return label
        ? `Cambio de disponibilidad: ${label}.`
        : "Cambio de disponibilidad."
    case AUDIT_ACTIONS.USER_LOGIN:
      return label ? `Inicio de sesión: ${label}.` : "Inicio de sesión."
    case AUDIT_ACTIONS.USER_LOGOUT:
      return label ? `Cierre de sesión: ${label}.` : "Cierre de sesión."
    case AUDIT_ACTIONS.USER_CREATE:
      return label ? `Usuario creado: ${label}.` : "Usuario creado."
    case AUDIT_ACTIONS.USER_PROVISION:
      return label ? `Acceso provisionado: ${label}.` : "Acceso provisionado."
    case AUDIT_ACTIONS.USER_DEACTIVATE:
      return label ? `Usuario desactivado: ${label}.` : "Usuario desactivado."
    case AUDIT_ACTIONS.USER_REACTIVATE:
      return label ? `Usuario reactivado: ${label}.` : "Usuario reactivado."
    case AUDIT_ACTIONS.USER_PASSWORD_RESET:
      return label ? `Reset de contraseña: ${label}.` : "Reset de contraseña."
    case AUDIT_ACTIONS.USER_ROLE_CHANGE:
      return label ? `Cambio de rol: ${label}.` : "Cambio de rol."
    case AUDIT_ACTIONS.MOBILE_DEVICE_REGISTERED:
      return label
        ? `Dispositivo registrado: ${label}.`
        : "Dispositivo registrado."
    case AUDIT_ACTIONS.MOBILE_DEVICE_ACTIVATED:
      return label
        ? `Dispositivo activado: ${label}.`
        : "Dispositivo activado."
    case AUDIT_ACTIONS.MOBILE_DEVICE_BLOCKED:
      return label
        ? `Dispositivo bloqueado: ${label}.`
        : "Dispositivo bloqueado."
    case AUDIT_ACTIONS.SHIFT_STARTED:
      return label ? `Jornada iniciada: ${label}.` : "Jornada iniciada."
    case AUDIT_ACTIONS.SHIFT_FINISHED:
      return label ? `Jornada finalizada: ${label}.` : "Jornada finalizada."
    case AUDIT_ACTIONS.INCIDENT_CREATED:
      return fallback || (label ? `Incidencia reportada: ${label}.` : "Incidencia reportada.")
    case AUDIT_ACTIONS.INCIDENT_SUPERVISOR_ACTION:
      return fallback || "Acción de supervisor sobre incidencia."
    case AUDIT_ACTIONS.INCIDENT_CLOSED:
      return fallback || "Incidencia cerrada."
    case AUDIT_ACTIONS.NETWORK_AGENT_ENROLLED:
      return label
        ? `Network Agent enrolado: ${label}.`
        : "Network Agent enrolado."
    case AUDIT_ACTIONS.NETWORK_AGENT_STATUS_CHANGED:
      return fallback || (label ? `Cambio de estado de Network Agent: ${label}.` : "Cambio de estado de Network Agent.")
    case AUDIT_ACTIONS.NETWORK_DISCOVERY_COMPLETED:
      return label
        ? `Discovery de red completado: ${label}.`
        : "Discovery de red completado."
    case AUDIT_ACTIONS.NETWORK_DISCOVERY_FAILED:
      return fallback || (label ? `Discovery de red fallido: ${label}.` : "Discovery de red fallido.")
    case AUDIT_ACTIONS.NETWORK_DEVICE_STATUS_CHANGED:
      return fallback || (label ? `Cambio de estado operativo: ${label}.` : "Cambio de estado operativo de red.")
    case AUDIT_ACTIONS.NETWORK_DEVICE_DISPLAY_NAME_CHANGED:
      return (
        fallback ||
        (label
          ? `Nombre visible de dispositivo actualizado: ${label}.`
          : "Nombre visible de dispositivo actualizado.")
      )
    case AUDIT_ACTIONS.MIKROTIK_INTEGRATION_CREATED:
      return label ? `Integracion MikroTik creada: ${label}.` : "Integracion MikroTik creada."
    case AUDIT_ACTIONS.MIKROTIK_INTEGRATION_UPDATED:
      return label ? `Integracion MikroTik modificada: ${label}.` : "Integracion MikroTik modificada."
    case AUDIT_ACTIONS.MIKROTIK_INTEGRATION_TOGGLED:
      return label ? `Integracion MikroTik actualizada: ${label}.` : "Integracion MikroTik actualizada."
    case AUDIT_ACTIONS.MIKROTIK_CONNECTION_TEST:
      return fallback || (label ? `Prueba de conexion MikroTik: ${label}.` : "Prueba de conexion MikroTik.")
    default:
      return fallback || "Evento registrado en Historial del Sistema."
  }
}
