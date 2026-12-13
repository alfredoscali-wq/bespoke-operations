import type { MonitoringSnapshot } from "@/lib/network/monitoring/contract"
import type { UbiquitiDeviceFacts } from "./collect"

export function mapUbiquitiFactsToMonitoring(input: {
  host: string
  deviceId: string
  targetId: string
  facts: UbiquitiDeviceFacts
  authenticated: boolean
}): MonitoringSnapshot {
  const warnings = [...input.facts.warnings]
  if (!input.authenticated) {
    warnings.push(
      "El equipo responde pero las credenciales fueron rechazadas; no se marca como caída."
    )
  }
  if (input.facts.cpuLoad == null) {
    warnings.push("La carga de CPU no está disponible en este firmware.")
  }

  return {
    vendor: "ubiquiti",
    deviceId: input.deviceId,
    targetId: input.targetId,
    host: input.host,
    hostname: input.facts.hostname,
    routerosVersion: input.facts.firmwareVersion,
    uptime: input.facts.uptime,
    cpuLoad: input.facts.cpuLoad,
    memoryTotal: input.facts.memoryTotal,
    memoryAvailable: input.facts.memoryAvailable,
    temperature: null,
    interfaces: input.facts.interfaces.map((iface) => ({
      name: iface.name,
      status: iface.status,
      speedMbps: iface.speedMbps,
      rxBytes: iface.rxBytes,
      txBytes: iface.txBytes,
      rxPackets: null,
      txPackets: null,
      rxErrors: null,
      txErrors: null,
      rxDrops: null,
      txDrops: null,
    })),
    warnings,
  }
}
