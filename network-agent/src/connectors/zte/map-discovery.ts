import type { DiscoverySnapshot } from "@/lib/network/discovery/contract"
import { buildDeviceFingerprint } from "@/lib/network/discovery/fingerprint"
import type { ZteDeviceFacts } from "./collect"

export function mapZteFactsToSnapshot(input: {
  host: string
  targetId: string
  siteId: string | null
  facts: ZteDeviceFacts
}): DiscoverySnapshot {
  const warnings = [...input.facts.warnings]
  const hostname = input.facts.hostname ?? input.host

  try {
    buildDeviceFingerprint({
      serialNumber: input.facts.serialNumber,
      macAddress: null,
      managementIp: input.host,
      manufacturer: "zte",
      neighborIdentity: hostname,
    })
  } catch {
    warnings.push("La OLT ZTE no expuso serial; se usó el IP de gestión.")
  }

  if (input.facts.family === "unknown") {
    warnings.push("Modelo ZTE pendiente de validación con hardware real.")
  }

  return {
    vendor: "zte",
    targetId: input.targetId,
    siteId: input.siteId,
    devices: [
      {
        localKey: "target",
        hostname,
        manufacturer: "ZTE",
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
