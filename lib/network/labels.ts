import type { VisualTone } from "@/lib/ui/visual-tokens"
import type {
  NetworkAgentStatus,
  NetworkDeviceStatus,
  NetworkDeviceType,
  NetworkJobStatus,
  NetworkJobType,
  NetworkSiteKind,
  NetworkTargetProtocol,
} from "@/lib/network/constants"

export const NETWORK_SITE_KIND_LABELS: Record<NetworkSiteKind, string> = {
  pop: "POP",
  node: "Nodo",
  tower: "Torre",
  datacenter: "Datacenter",
  office: "Oficina",
  other: "Otro",
}

export const NETWORK_AGENT_STATUS_LABELS: Record<NetworkAgentStatus, string> = {
  pending: "Pendiente",
  online: "Online",
  degraded: "Degradado",
  offline: "Offline",
  maintenance: "Mantenimiento",
}

export const NETWORK_AGENT_STATUS_TONES: Record<NetworkAgentStatus, VisualTone> =
  {
    pending: "yellow",
    online: "green",
    degraded: "amber",
    offline: "red",
    maintenance: "blue",
  }

export const NETWORK_JOB_TYPE_LABELS: Record<NetworkJobType, string> = {
  discovery: "Discovery",
  monitoring: "Monitoreo",
  backup: "Backup",
  diagnostic: "Diagnóstico",
  command: "Comando",
  verification: "Verificación",
}

export const NETWORK_JOB_STATUS_LABELS: Record<NetworkJobStatus, string> = {
  pending: "Pendiente",
  dispatched: "Despachado",
  running: "En ejecución",
  completed: "Completado",
  failed: "Fallido",
  cancelled: "Cancelado",
}

export const NETWORK_DEVICE_TYPE_LABELS: Record<NetworkDeviceType, string> = {
  core: "Core",
  router: "Router",
  switch: "Switch",
  ap: "AP",
  radio: "Radio",
  olt: "OLT",
  onu: "ONU",
  cpe: "CPE",
  other: "Otro",
}

export const NETWORK_DEVICE_STATUS_LABELS: Record<NetworkDeviceStatus, string> = {
  unknown: "Desconocido",
  online: "Online",
  offline: "Offline",
  degraded: "Degradado",
  maintenance: "Mantenimiento",
}

export const NETWORK_DEVICE_STATUS_TONES: Record<NetworkDeviceStatus, VisualTone> =
  {
    unknown: "gray",
    online: "green",
    offline: "red",
    degraded: "amber",
    maintenance: "blue",
  }

export const NETWORK_JOB_STATUS_TONES: Record<NetworkJobStatus, VisualTone> = {
  pending: "yellow",
  dispatched: "blue",
  running: "blue",
  completed: "green",
  failed: "red",
  cancelled: "gray",
}

export const NETWORK_DISCOVERY_TRANSPORT_OPTIONS = [
  {
    value: "api",
    label: "API RouterOS (8728)",
    protocol: "api" as const satisfies NetworkTargetProtocol,
    port: 8728,
  },
  {
    value: "api-8729",
    label: "API RouterOS SSL (8729)",
    protocol: "api" as const satisfies NetworkTargetProtocol,
    port: 8729,
  },
  {
    value: "rest",
    label: "REST RouterOS 7 (443)",
    protocol: "rest" as const satisfies NetworkTargetProtocol,
    port: 443,
  },
] as const

export const NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS = [
  {
    value: "https-443",
    label: "HTTPS (443)",
    protocol: "https" as const satisfies NetworkTargetProtocol,
    port: 443,
  },
] as const

export const NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS = [
  {
    value: "snmp-161",
    label: "SNMP v2c (161)",
    protocol: "snmp" as const satisfies NetworkTargetProtocol,
    port: 161,
  },
] as const

export type NetworkDiscoveryTransport =
  | (typeof NETWORK_DISCOVERY_TRANSPORT_OPTIONS)[number]["value"]
  | (typeof NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS)[number]["value"]
  | (typeof NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS)[number]["value"]

export function isNetworkDiscoveryTransport(
  value: string
): value is NetworkDiscoveryTransport {
  return (
    NETWORK_DISCOVERY_TRANSPORT_OPTIONS.some((option) => option.value === value) ||
    NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS.some(
      (option) => option.value === value
    ) ||
    NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS.some(
      (option) => option.value === value
    )
  )
}

export function networkDiscoveryTransportPayload(
  transport: NetworkDiscoveryTransport
): { protocol: NetworkTargetProtocol; port: number } {
  const option =
    NETWORK_DISCOVERY_TRANSPORT_OPTIONS.find((item) => item.value === transport) ??
    NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.value === transport
    ) ??
    NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.value === transport
    )
  return option
    ? { protocol: option.protocol, port: option.port }
    : { protocol: "api", port: 8728 }
}

export function networkDiscoveryTransportFromPayload(
  protocol: NetworkTargetProtocol,
  port: number
): NetworkDiscoveryTransport {
  const option =
    NETWORK_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    ) ??
    NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    ) ??
    NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    )
  if (option) return option.value
  if (protocol === "https") return "https-443"
  if (protocol === "snmp") return "snmp-161"
  return protocol === "rest" ? "rest" : "api"
}

export function networkDiscoveryTransportLabel(
  protocol: NetworkTargetProtocol,
  port: number
): string {
  const option =
    NETWORK_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    ) ??
    NETWORK_UBIQUITI_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    ) ??
    NETWORK_OLT_SNMP_DISCOVERY_TRANSPORT_OPTIONS.find(
      (item) => item.protocol === protocol && item.port === port
    )
  return option?.label ?? `${protocol.toUpperCase()} (${port})`
}

export function formatNetworkLastSeen(value: string | null | undefined): string {
  if (!value) return "Sin heartbeat"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Sin heartbeat"
  return date.toLocaleString("es-AR")
}

export function formatNetworkTimestamp(
  value: string | null | undefined,
  empty = "—"
): string {
  if (!value) return empty
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return empty
  return date.toLocaleString("es-AR")
}

export function formatNetworkHistoryChangedAt(
  value: string | null | undefined
): string {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  const day = date.toLocaleDateString("es-AR", { day: "numeric", month: "short" })
  const time = date.toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  return `${day} · ${time}`
}

/** Formats API durationSeconds. Does not recompute from timestamps. */
export function formatNetworkHistoryDuration(
  durationSeconds: number | null | undefined
): string {
  if (durationSeconds == null || !Number.isFinite(durationSeconds)) {
    return "abierta"
  }
  const seconds = Math.max(0, Math.floor(durationSeconds))
  if (seconds < 60) return `${seconds} s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`
  return `${Math.floor(seconds / 86400)} d`
}

export function formatNetworkBytes(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let amount = value
  let unit = 0
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : amount >= 10 ? 1 : 2
  return `${amount.toFixed(digits)} ${units[unit]}`
}

export function formatNetworkMemory(value: number | null | undefined): string {
  return formatNetworkBytes(value)
}

export function formatNetworkCpu(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return `${Math.round(value)}%`
}

export function formatNetworkTemperature(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return `${value} °C`
}
