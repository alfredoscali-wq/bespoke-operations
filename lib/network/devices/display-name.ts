const DISPLAY_NAME_MAX_LENGTH = 80

export type NetworkDeviceNameParts = {
  displayName?: string | null
  hostname?: string | null
  managementIp?: string | null
  id?: string | null
}

function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/**
 * Primary label for Devices, Topology, NOC and Alarms.
 * Prefer operator alias, then Discovery hostname, then management IP, then id.
 */
export function resolveNetworkDeviceDisplayName(
  device: NetworkDeviceNameParts,
  fallbackId = "Sin nombre"
): string {
  return (
    trimmedOrNull(device.displayName) ??
    trimmedOrNull(device.hostname) ??
    trimmedOrNull(device.managementIp) ??
    trimmedOrNull(device.id) ??
    fallbackId
  )
}

/**
 * Empty / whitespace clears the alias (store null).
 */
export function normalizeNetworkDeviceDisplayName(
  value: unknown
):
  | { ok: true; displayName: string | null }
  | { ok: false; message: string } {
  if (value == null) {
    return { ok: true, displayName: null }
  }
  if (typeof value !== "string") {
    return { ok: false, message: "El nombre visible no es válido." }
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return { ok: true, displayName: null }
  }
  if (trimmed.length > DISPLAY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      message: `El nombre visible admite hasta ${DISPLAY_NAME_MAX_LENGTH} caracteres.`,
    }
  }
  return { ok: true, displayName: trimmed }
}

export { DISPLAY_NAME_MAX_LENGTH }
