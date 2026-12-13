import type {
  DiscoveryDevice,
  DiscoveryInterface,
  DiscoveryLink,
  DiscoverySnapshot,
} from "@/lib/network/discovery/contract"
import { buildDeviceFingerprint } from "@/lib/network/discovery/fingerprint"
import {
  classifyUbiquitiFamily,
  inferUbiquitiDeviceType,
  type UbiquitiFamily,
} from "./classify"
import type { UbiquitiDeviceFacts } from "./collect"

export function mapUbiquitiFactsToSnapshot(input: {
  host: string
  targetId: string
  siteId: string | null
  family: UbiquitiFamily | "unknown"
  loginPath: string | null
  facts: UbiquitiDeviceFacts
}): DiscoverySnapshot {
  const family = classifyUbiquitiFamily({
    firmwareVersion: input.facts.firmwareVersion,
    model: input.facts.model,
    loginPath: input.loginPath,
  })
  const resolvedFamily = family === "unknown" ? input.family : family
  const warnings = [...input.facts.warnings]
  if (resolvedFamily === "unknown") {
    warnings.push("No se pudo clasificar la familia airMAX/airFiber.")
  }

  const interfaces: DiscoveryInterface[] = input.facts.interfaces.map((iface) => ({
    name: iface.name,
    description: null,
    macAddress: iface.macAddress,
    status: iface.status,
    speedMbps: iface.speedMbps,
    interfaceType: null,
    addresses: iface.ipAddress
      ? [{ address: iface.ipAddress, prefixLength: null }]
      : [],
  }))

  const macAddress =
    input.facts.macAddress ??
    interfaces.find((iface) => iface.macAddress)?.macAddress ??
    null

  const target: DiscoveryDevice = {
    localKey: "target",
    hostname: input.facts.hostname,
    manufacturer: "Ubiquiti",
    model: input.facts.model,
    serialNumber: input.facts.serialNumber,
    deviceType: inferUbiquitiDeviceType(input.facts.model, resolvedFamily),
    managementIp: input.host,
    macAddress,
    firmwareVersion: input.facts.firmwareVersion,
    status: "online",
    origin: "discovery",
    interfaces,
  }

  try {
    buildDeviceFingerprint({
      serialNumber: target.serialNumber,
      macAddress: target.macAddress,
      managementIp: target.managementIp,
      manufacturer: target.manufacturer,
      neighborIdentity: target.hostname,
    })
  } catch {
    warnings.push("El Ubiquiti no expuso serial ni MAC; se usó el IP de gestión.")
  }

  const devices: DiscoveryDevice[] = [target]
  const links: DiscoveryLink[] = []
  const seen = new Set<string>()
  for (const station of input.facts.stations) {
    const key = `neighbor:${(station.macAddress || station.hostname || "unknown").toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    devices.push({
      localKey: key,
      hostname: station.hostname ?? station.remoteName,
      manufacturer: null,
      model: null,
      serialNumber: null,
      deviceType: "other",
      managementIp: station.lastIp,
      macAddress: station.macAddress,
      firmwareVersion: null,
      status: "unknown",
      origin: "neighbor",
      interfaces: [],
    })
    links.push({
      fromLocalKey: "target",
      fromInterfaceName: null,
      toLocalKey: key,
      toInterfaceName: null,
      protocol: "airmax-station",
    })
  }

  return {
    vendor: "ubiquiti",
    targetId: input.targetId,
    siteId: input.siteId,
    devices,
    links,
    warnings,
  }
}
