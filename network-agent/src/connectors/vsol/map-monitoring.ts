import type { MonitoringSnapshot } from "@/lib/network/monitoring/contract"
import type { VsolDeviceFacts } from "./collect"

export function mapVsolFactsToMonitoring(input: {
  host: string
  deviceId: string
  targetId: string
  facts: VsolDeviceFacts
  authenticated: boolean
}): MonitoringSnapshot {
  const warnings = [...input.facts.warnings]
  if (!input.authenticated) {
    warnings.push(
      "La OLT responde pero la community SNMP fue rechazada o no aportó datos; no se marca como caída."
    )
  }

  return {
    vendor: "vsol",
    deviceId: input.deviceId,
    targetId: input.targetId,
    host: input.host,
    hostname: input.facts.hostname,
    routerosVersion: input.facts.firmwareVersion,
    uptime: input.facts.uptime,
    cpuLoad: input.facts.cpuLoad,
    memoryTotal: input.facts.memoryTotal,
    memoryAvailable: input.facts.memoryAvailable,
    temperature: input.facts.temperature,
    interfaces: [],
    warnings,
  }
}
