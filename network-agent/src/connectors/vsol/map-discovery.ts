import type { DiscoverySnapshot } from "@/lib/network/discovery/contract"
import { buildDeviceFingerprint } from "@/lib/network/discovery/fingerprint"
import type { VsolDeviceFacts } from "./collect"

export function mapVsolFactsToSnapshot(input: {
  host: string
  targetId: string
  siteId: string | null
  facts: VsolDeviceFacts
}): DiscoverySnapshot {
  const warnings = [...input.facts.warnings]
  const hostname = input.facts.hostname ?? input.host

  try {
    buildDeviceFingerprint({
      serialNumber: input.facts.serialNumber,
      macAddress: null,
      managementIp: input.host,
      manufacturer: "vsol",
      neighborIdentity: hostname,
    })
  } catch {
    warnings.push("La OLT V-SOL no expuso serial; se usó el IP de gestión.")
  }

  if (input.facts.family === "unknown") {
    warnings.push("Modelo V-SOL pendiente de validación con hardware real.")
  }

  return {
    vendor: "vsol",
    targetId: input.targetId,
    siteId: input.siteId,
    devices: [
      {
        localKey: "target",
        hostname,
        manufacturer: "V-SOL",
        model: input.facts.model,
        serialNumber: input.facts.serialNumber,
        deviceType: "olt",
        managementIp: input.host,
        macAddress: null,
        firmwareVersion: input.facts.firmwareVersion,
        status: "online",
        origin: "discovery",
        interfaces: [],
      },
    ],
    links: [],
    warnings,
  }
}
