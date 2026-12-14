import type { ConnectorAccess } from "../types"

/**
 * SNMPv2c community is the target secret (`password` in DiscoveryJobExecution).
 * Username is only a non-secret label in the UI (e.g. "public").
 */
export function resolveSnmpCommunity(access: ConnectorAccess): string {
  const community = typeof access.password === "string" ? access.password.trim() : ""
  if (!community) {
    throw new Error(
      "Falta la community SNMP en el secreto del destino (campo password cifrado)."
    )
  }
  return community
}
