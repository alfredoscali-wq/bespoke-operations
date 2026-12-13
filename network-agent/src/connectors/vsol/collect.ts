import { bindingsToMap } from "../snmp/client"
import {
  formatSnmpUptimeTicks,
  snmpValueAsNumber,
  snmpValueAsString,
} from "../snmp/ber"
import {
  SNMP_SYS_DESCR,
  SNMP_SYS_NAME,
  SNMP_SYS_OBJECT_ID,
  SNMP_SYS_UPTIME,
  SNMP_SYSTEM_OIDS,
} from "../snmp/oids"
import type { SnmpClient } from "../snmp/types"
import {
  classifyVsolFamily,
  inferVsolModelLabel,
  selectVsolOidProfile,
  type VsolModelFamily,
} from "./profiles"

export type VsolDeviceFacts = {
  hostname: string | null
  model: string | null
  firmwareVersion: string | null
  serialNumber: string | null
  sysObjectId: string | null
  sysDescr: string | null
  family: VsolModelFamily
  profileId: string
  uptime: string | null
  cpuLoad: number | null
  memoryTotal: number | null
  memoryAvailable: number | null
  temperature: number | null
  warnings: string[]
}

function parseFirmware(sysDescr: string | null): string | null {
  if (!sysDescr) return null
  const match =
    sysDescr.match(/V\d[\w.-]+/i) ||
    sysDescr.match(/[Ff]irmware[:\s]+([\w.-]+)/) ||
    sysDescr.match(/Version[:\s]+([\w.-]+)/i)
  return match ? match[0] : null
}

export async function collectVsolFacts(client: SnmpClient): Promise<VsolDeviceFacts> {
  const warnings: string[] = []
  const system = bindingsToMap(await client.get(SNMP_SYSTEM_OIDS))
  const sysDescr = snmpValueAsString(system.get(SNMP_SYS_DESCR) ?? { type: "null" })
  const sysName = snmpValueAsString(system.get(SNMP_SYS_NAME) ?? { type: "null" })
  const sysObjectId = snmpValueAsString(
    system.get(SNMP_SYS_OBJECT_ID) ?? { type: "null" }
  )
  const uptimeTicks = snmpValueAsNumber(system.get(SNMP_SYS_UPTIME) ?? { type: "null" })
  const family = classifyVsolFamily(sysDescr)
  const profile = selectVsolOidProfile(sysDescr)

  let cpuLoad: number | null = null
  let memoryLoad: number | null = null
  let temperature: number | null = null
  let vendorName: string | null = null

  const optionalOids = [
    profile.nameOid,
    profile.cpuLoadOid,
    profile.memoryLoadOid,
    profile.temperatureOid,
  ].filter((oid): oid is string => Boolean(oid))

  if (optionalOids.length > 0) {
    try {
      const optional = bindingsToMap(await client.get(optionalOids))
      if (profile.nameOid) {
        vendorName = snmpValueAsString(optional.get(profile.nameOid) ?? { type: "null" })
      }
      if (profile.cpuLoadOid) {
        cpuLoad = snmpValueAsNumber(optional.get(profile.cpuLoadOid) ?? { type: "null" })
      }
      if (profile.memoryLoadOid) {
        memoryLoad = snmpValueAsNumber(
          optional.get(profile.memoryLoadOid) ?? { type: "null" }
        )
      }
      if (profile.temperatureOid) {
        temperature = snmpValueAsNumber(
          optional.get(profile.temperatureOid) ?? { type: "null" }
        )
      }
    } catch {
      warnings.push(
        `El perfil ${profile.id} no respondió OID opcionales; se usan solo datos MIB-2.`
      )
    }
  }

  if (family === "unknown") {
    warnings.push("Firmware/modelo V-SOL no clasificado; se usa perfil genérico.")
  }
  if (cpuLoad == null) {
    warnings.push("Carga de CPU V-SOL no disponible en este firmware/OID.")
  }
  if (memoryLoad == null) {
    warnings.push("Uso de memoria V-SOL no disponible en este firmware/OID.")
  }
  if (temperature == null) {
    warnings.push("Temperatura V-SOL no disponible en este firmware/OID.")
  }

  return {
    hostname: vendorName ?? sysName,
    model: inferVsolModelLabel(sysDescr, family),
    firmwareVersion: parseFirmware(sysDescr),
    serialNumber: null,
    sysObjectId,
    sysDescr,
    family,
    profileId: profile.id,
    uptime: formatSnmpUptimeTicks(uptimeTicks),
    cpuLoad,
    memoryTotal: memoryLoad == null ? null : 100,
    memoryAvailable: memoryLoad == null ? null : Math.max(0, 100 - memoryLoad),
    temperature,
    warnings,
  }
}
