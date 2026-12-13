/**
 * Perfiles ZTE C300/C320.
 * Identidad vía MIB-2 (sysDescr). Potencia óptica y árbol PON quedan fuera
 * de esta fase: CLI ZXAN y MIB 3902 dependen del firmware y no están
 * validados en el hardware de ABNET.
 */

export type ZteModelFamily = "c300" | "c320" | "zxa10" | "unknown"

export type ZteOidProfile = {
  id: string
  family: ZteModelFamily
}

const PROFILE_C300: ZteOidProfile = { id: "zte-c300-mib2", family: "c300" }
const PROFILE_C320: ZteOidProfile = { id: "zte-c320-mib2", family: "c320" }
const PROFILE_GENERIC: ZteOidProfile = { id: "zte-zxa10-mib2", family: "zxa10" }
const PROFILE_UNKNOWN: ZteOidProfile = { id: "zte-unknown-mib2", family: "unknown" }

export function classifyZteFamily(sysDescr: string | null): ZteModelFamily {
  const text = (sysDescr ?? "").toLowerCase()
  if (/\bc320\b|zxa10[- ]?c320/.test(text)) return "c320"
  if (/\bc300\b|zxa10[- ]?c300/.test(text)) return "c300"
  if (/zxa10|zte/.test(text)) return "zxa10"
  return "unknown"
}

export function selectZteOidProfile(sysDescr: string | null): ZteOidProfile {
  const family = classifyZteFamily(sysDescr)
  if (family === "c300") return PROFILE_C300
  if (family === "c320") return PROFILE_C320
  if (family === "zxa10") return PROFILE_GENERIC
  return PROFILE_UNKNOWN
}

export function inferZteModelLabel(
  sysDescr: string | null,
  family: ZteModelFamily
): string | null {
  const text = sysDescr ?? ""
  const match = text.match(/ZXA10[- ]?C3\d0/i) || text.match(/\bC3\d0\b/i)
  if (match) return match[0].replace(/\s+/g, "-").toUpperCase()
  if (family === "c320") return "C320"
  if (family === "c300") return "C300"
  if (family === "zxa10") return "ZXA10"
  return null
}
