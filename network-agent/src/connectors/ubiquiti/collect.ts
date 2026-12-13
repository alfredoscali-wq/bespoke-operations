import { asRecord, parseLooseJson, pickString } from "./classify"
import { ubiquitiGet } from "./session"
import type { UbiquitiHttpClient } from "./http"

export type UbiquitiInterfaceFact = {
  name: string
  macAddress: string | null
  status: string | null
  speedMbps: number | null
  ipAddress: string | null
  rxBytes: number | null
  txBytes: number | null
}

export type UbiquitiStationFact = {
  macAddress: string | null
  hostname: string | null
  lastIp: string | null
  remoteName: string | null
}

export type UbiquitiDeviceFacts = {
  hostname: string | null
  model: string | null
  firmwareVersion: string | null
  serialNumber: string | null
  macAddress: string | null
  uptime: string | null
  cpuLoad: number | null
  memoryTotal: number | null
  memoryAvailable: number | null
  interfaces: UbiquitiInterfaceFact[]
  stations: UbiquitiStationFact[]
  warnings: string[]
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace("%", "").replace(/,/g, ""))
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function firstRecord(...values: unknown[]): Record<string, unknown> | null {
  for (const value of values) {
    const record = asRecord(value)
    if (record) return record
  }
  return null
}

function mapIface(value: unknown): UbiquitiInterfaceFact | null {
  const row = asRecord(value)
  if (!row) return null
  const name =
    pickString(row, "ifname", "name", "devname", "interface") ?? null
  if (!name) return null
  return {
    name,
    macAddress: pickString(row, "hwaddr", "mac", "macaddr", "macAddress"),
    status: pickString(row, "status", "flags", "enabled"),
    speedMbps: asFiniteNumber(row.speed ?? row.mbps ?? row.txrate),
    ipAddress: pickString(row, "ipaddr", "ip", "ipv4"),
    rxBytes: asFiniteNumber(row.rxbytes ?? row.rx_bytes ?? row.rxBytes),
    txBytes: asFiniteNumber(row.txbytes ?? row.tx_bytes ?? row.txBytes),
  }
}

function mapStation(value: unknown): UbiquitiStationFact | null {
  const row = asRecord(value)
  if (!row) return null
  const mac = pickString(row, "mac", "hwaddr", "macaddr")
  const hostname = pickString(row, "name", "hostname", "remote", "essid")
  if (!mac && !hostname) return null
  return {
    macAddress: mac,
    hostname,
    lastIp: pickString(row, "lastip", "ip", "ipaddr"),
    remoteName: pickString(row, "remote", "hostname"),
  }
}

function mergeFacts(
  current: UbiquitiDeviceFacts,
  next: Partial<UbiquitiDeviceFacts>
): UbiquitiDeviceFacts {
  return {
    hostname: current.hostname ?? next.hostname ?? null,
    model: current.model ?? next.model ?? null,
    firmwareVersion: current.firmwareVersion ?? next.firmwareVersion ?? null,
    serialNumber: current.serialNumber ?? next.serialNumber ?? null,
    macAddress: current.macAddress ?? next.macAddress ?? null,
    uptime: current.uptime ?? next.uptime ?? null,
    cpuLoad: current.cpuLoad ?? next.cpuLoad ?? null,
    memoryTotal: current.memoryTotal ?? next.memoryTotal ?? null,
    memoryAvailable: current.memoryAvailable ?? next.memoryAvailable ?? null,
    interfaces:
      current.interfaces.length > 0 ? current.interfaces : next.interfaces ?? [],
    stations: current.stations.length > 0 ? current.stations : next.stations ?? [],
    warnings: current.warnings,
  }
}

function factsFromStatus(payload: unknown): Partial<UbiquitiDeviceFacts> {
  const root = asRecord(payload)
  if (!root) return {}
  const host = firstRecord(root.host, root.system, root.board, root)
  const wireless = firstRecord(root.wireless, root.airfiber, root.radio)
  const ifacesRaw = root.ifaces ?? root.interfaces ?? root.net
  const interfaces = Array.isArray(ifacesRaw)
    ? ifacesRaw.map(mapIface).filter((item): item is UbiquitiInterfaceFact => Boolean(item))
    : []
  const staRaw = root.sta ?? root.stations ?? wireless?.sta
  const stations = Array.isArray(staRaw)
    ? staRaw.map(mapStation).filter((item): item is UbiquitiStationFact => Boolean(item))
    : []
  const hostname = pickString(host, "hostname", "name", "devname")
  const model =
    pickString(host, "devmodel", "model", "boardname", "hwaddr") ??
    pickString(wireless, "devmodel", "platform")
  const firmware = pickString(host, "fwversion", "version", "firmware")
  const serial = pickString(host, "serialno", "serial", "serialNumber")
  const mac =
    pickString(host, "hwaddr", "mac", "wanmac") ??
    interfaces.find((iface) => iface.macAddress)?.macAddress ??
    null
  const uptimeValue = host?.uptime ?? host?.uptime_seconds
  const uptime =
    typeof uptimeValue === "number"
      ? String(uptimeValue)
      : pickString(host, "uptime")
  return {
    hostname,
    model,
    firmwareVersion: firmware,
    serialNumber: serial,
    macAddress: mac,
    uptime,
    cpuLoad: asFiniteNumber(host?.cpuload ?? host?.cpu ?? host?.loadavg),
    memoryTotal: asFiniteNumber(host?.totalram ?? host?.memtotal),
    memoryAvailable: asFiniteNumber(host?.freeram ?? host?.memfree),
    interfaces,
    stations,
  }
}

const STATUS_PATHS = [
  "/status.cgi",
  "/api/status",
  "/iflist.cgi",
  "/sta.cgi",
  "/status",
]

export async function collectUbiquitiFacts(input: {
  client: UbiquitiHttpClient
  jar: Map<string, string>
}): Promise<UbiquitiDeviceFacts> {
  let facts: UbiquitiDeviceFacts = {
    hostname: null,
    model: null,
    firmwareVersion: null,
    serialNumber: null,
    macAddress: null,
    uptime: null,
    cpuLoad: null,
    memoryTotal: null,
    memoryAvailable: null,
    interfaces: [],
    stations: [],
    warnings: [],
  }

  for (const path of STATUS_PATHS) {
    try {
      const response = await ubiquitiGet(input.client, input.jar, path)
      if (response.status === 401 || response.status === 403) {
        facts.warnings.push(`El endpoint ${path} rechazó la sesión.`)
        continue
      }
      if (response.status >= 400 || !response.body.trim()) continue
      const parsed = parseLooseJson(response.body)
      facts = mergeFacts(facts, factsFromStatus(parsed))
    } catch {
      facts.warnings.push(`No se pudo leer ${path}.`)
    }
  }

  if (!facts.hostname && !facts.model && !facts.macAddress) {
    facts.warnings.push(
      "El equipo no expuso identidad airOS/airFiber en los endpoints conocidos."
    )
  }
  if (!facts.serialNumber) {
    facts.warnings.push("El número de serie no está disponible en esta familia/firmware.")
  }
  return facts
}
