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
  classifyZteFamily,
  inferZteModelLabel,
  selectZteOidProfile,
  type ZteModelFamily,
} from "./profiles"

export type ZteDeviceFacts = {
  hostname: string | null
  model: string | null
  firmwareVersion: string | null
  serialNumber: string | null
  sysObjectId: string | null
  sysDescr: string | null
  family: ZteModelFamily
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
    sysDescr.match(/V\d[\w.]+/i) ||
    sysDescr.match(/Version[:\s]+([\w.-]+)/i) ||
    sysDescr.match(/Soft(?:ware)?[:\s]+([\w.-]+)/i)
  return match ? match[0] : null
}

export async function collectZteFacts(client: SnmpClient): Promise<ZteDeviceFacts> {
  const warnings: string[] = []
  const system = bindingsToMap(await client.get(SNMP_SYSTEM_OIDS))
  const sysDescr = snmpValueAsString(system.get(SNMP_SYS_DESCR) ?? { type: "null" })
  const sysName = snmpValueAsString(system.get(SNMP_SYS_NAME) ?? { type: "null" })
  const sysObjectId = snmpValueAsString(
    system.get(SNMP_SYS_OBJECT_ID) ?? { type: "null" }
  )
  const uptimeTicks = snmpValueAsNumber(system.get(SNMP_SYS_UPTIME) ?? { type: "null" })
  const family = classifyZteFamily(sysDescr)
  const profile = selectZteOidProfile(sysDescr)

  if (family === "unknown") {
    warnings.push("Firmware/modelo ZTE no clasificado; se usa solo MIB-2.")
  }
  warnings.push(
    "CPU/memoria/temperatura ZTE por SNMP dependen del firmware; no se asumen OID propietarios en esta fase."
  )
  warnings.push(
    "Potencia óptica y árbol PON/ONT quedan fuera del alcance de esta implementación."
  )

  return {
    hostname: sysName,
    model: inferZteModelLabel(sysDescr, family),
    firmwareVersion: parseFirmware(sysDescr),
    serialNumber: null,
    sysObjectId,
    sysDescr,
    family,
    profileId: profile.id,
    uptime: formatSnmpUptimeTicks(uptimeTicks),
    cpuLoad: null,
    memoryTotal: null,
    memoryAvailable: null,
    temperature: null,
    warnings,
  }
}
