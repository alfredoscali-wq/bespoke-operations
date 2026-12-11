export type CuratedDeviceIdentitySource = {
  manufacturer?: string | null
  model?: string | null
  macAddress?: string | null
  firmwareVersion?: string | null
  managementIp?: string | null
  agentId?: string | null
}

export type CuratedDeviceIdentity = {
  manufacturer: string | null
  model: string | null
  macAddress: string | null
  firmwareVersion: string | null
  managementIp: string | null
  agentId: string | null
}

export function firstDefined<T>(...values: Array<T | null | undefined>): T | null {
  for (const value of values) {
    if (value == null) continue
    if (typeof value === "string" && value.trim() === "") continue
    return value
  }
  return null
}

/**
 * Individual device fetch for a curated node that is missing from the
 * managed-destination inventory. Cores and devices already in that list
 * return "" so the query stays disabled.
 */
export function curatedDeviceDetailQueryId(input: {
  curatedDeviceId: string | null | undefined
  inventoryReady: boolean
  inventoryDeviceIds: readonly string[]
}): string {
  const deviceId = input.curatedDeviceId?.trim() ?? ""
  if (!deviceId || !input.inventoryReady) return ""
  if (input.inventoryDeviceIds.includes(deviceId)) return ""
  return deviceId
}

export function completeCuratedDeviceIdentity(input: {
  inventory: CuratedDeviceIdentitySource | null
  detail: CuratedDeviceIdentitySource | null
  graph: CuratedDeviceIdentitySource | null
  curatedIp: string | null
}): CuratedDeviceIdentity {
  return {
    manufacturer: firstDefined(
      input.inventory?.manufacturer,
      input.detail?.manufacturer
    ),
    model: firstDefined(input.inventory?.model, input.detail?.model),
    macAddress: firstDefined(
      input.inventory?.macAddress,
      input.detail?.macAddress
    ),
    firmwareVersion: firstDefined(
      input.inventory?.firmwareVersion,
      input.detail?.firmwareVersion
    ),
    managementIp: firstDefined(
      input.inventory?.managementIp,
      input.detail?.managementIp,
      input.graph?.managementIp,
      input.curatedIp
    ),
    agentId: firstDefined(
      input.inventory?.agentId,
      input.detail?.agentId,
      input.graph?.agentId
    ),
  }
}
