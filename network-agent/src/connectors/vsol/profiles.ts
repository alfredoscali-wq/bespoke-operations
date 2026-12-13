/**
 * Perfiles V-SOL documentados públicamente (enterprise 37950).
 * Los OID de recursos citados por Observium/OBS para V1600G1B no están
 * confirmados en todos los firmware G1/G2 de ABNET: se consultan de forma
 * opcional y su ausencia no falla discovery/poll.
 */

export type VsolModelFamily = "v1600g1" | "v1600g2" | "v1600g" | "unknown"

export type VsolOidProfile = {
  id: string
  family: VsolModelFamily
  /** Optional scalar OIDs. Missing values become warnings, not hard errors. */
  nameOid?: string
  cpuLoadOid?: string
  memoryLoadOid?: string
  temperatureOid?: string
}

/** Documented for V1600G1B-style trees under 37950.1.1.5 — pending hardware proof. */
const PROFILE_G1B_DOCUMENTED: VsolOidProfile = {
  id: "v1600g1b-observium",
  family: "v1600g1",
  nameOid: "1.3.6.1.4.1.37950.1.1.5.10.12.5.1",
  cpuLoadOid: "1.3.6.1.4.1.37950.1.1.5.10.12.3",
  memoryLoadOid: "1.3.6.1.4.1.37950.1.1.5.10.12.4",
  temperatureOid: "1.3.6.1.4.1.37950.1.1.5.10.12.5.9",
}

const PROFILE_GENERIC: VsolOidProfile = {
  id: "v1600g-generic",
  family: "v1600g",
}

export function classifyVsolFamily(sysDescr: string | null): VsolModelFamily {
  const text = (sysDescr ?? "").toLowerCase()
  if (/v1600g2/.test(text)) return "v1600g2"
  if (/v1600g1/.test(text)) return "v1600g1"
  if (/v1600g|vsol|v-solution/.test(text)) return "v1600g"
  return "unknown"
}

export function selectVsolOidProfile(sysDescr: string | null): VsolOidProfile {
  const family = classifyVsolFamily(sysDescr)
  if (family === "v1600g1" || family === "v1600g2" || family === "v1600g") {
    return { ...PROFILE_G1B_DOCUMENTED, family }
  }
  return PROFILE_GENERIC
}

export function inferVsolModelLabel(
  sysDescr: string | null,
  family: VsolModelFamily
): string | null {
  const text = sysDescr ?? ""
  const match = text.match(/V1600G2?[A-Z0-9-]*/i)
  if (match) return match[0]
  if (family === "v1600g2") return "V1600G2"
  if (family === "v1600g1") return "V1600G1"
  if (family === "v1600g") return "V1600G"
  return null
}
