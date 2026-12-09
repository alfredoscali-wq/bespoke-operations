export type CuratedPlacementWrite = {
  deviceId: string
  parentDeviceId: string | null
}

export type CuratedAddParentOption = {
  deviceId: string
  label: string
}

export class CuratedAddPlacementError extends Error {
  readonly ensuredCoreIds: ReadonlySet<string>

  constructor(message: string, ensuredCoreIds: ReadonlySet<string>) {
    super(message)
    this.name = "CuratedAddPlacementError"
    this.ensuredCoreIds = ensuredCoreIds
  }
}

export function resolveAddDeviceId(
  currentId: string,
  devices: readonly { id: string }[]
): string {
  const current = currentId.trim()
  if (current && devices.some((device) => device.id === current)) return current
  return devices[0]?.id ?? ""
}

/**
 * Parents offered by «Como hijo de...».
 * The selected Core stays available even when it has no placement yet.
 */
export function listCuratedAddParentOptions(input: {
  coreDeviceId?: string | null
  coreLabel?: string | null
  placedNodes: readonly { deviceId: string; label: string }[]
  excludeDeviceId?: string | null
}): CuratedAddParentOption[] {
  const exclude = input.excludeDeviceId?.trim() || null
  const options: CuratedAddParentOption[] = []
  const seen = new Set<string>()
  const coreId = input.coreDeviceId?.trim() || null

  if (coreId && coreId !== exclude) {
    const placed = input.placedNodes.find((node) => node.deviceId === coreId)
    options.push({
      deviceId: coreId,
      label: placed?.label || input.coreLabel?.trim() || "Core",
    })
    seen.add(coreId)
  }

  for (const node of input.placedNodes) {
    if (!node.deviceId || node.deviceId === exclude || seen.has(node.deviceId)) {
      continue
    }
    options.push({ deviceId: node.deviceId, label: node.label })
    seen.add(node.deviceId)
  }

  return options
}

export function planCuratedAddPlacements(input: {
  mode: "root" | "child"
  deviceId: string
  parentDeviceId: string | null
  coreDeviceId?: string | null
  placedDeviceIds: ReadonlySet<string>
  ensuredCoreIds?: ReadonlySet<string>
}): CuratedPlacementWrite[] {
  const deviceId = input.deviceId.trim()
  if (!deviceId) return []
  if (input.mode === "root") {
    return [{ deviceId, parentDeviceId: null }]
  }

  const parentDeviceId = input.parentDeviceId?.trim() || null
  const coreDeviceId = input.coreDeviceId?.trim() || null
  const steps: CuratedPlacementWrite[] = []
  const coreAlreadyPlaced =
    coreDeviceId != null &&
    (input.placedDeviceIds.has(coreDeviceId) ||
      input.ensuredCoreIds?.has(coreDeviceId) === true)

  if (coreDeviceId && coreDeviceId !== deviceId && !coreAlreadyPlaced) {
    steps.push({ deviceId: coreDeviceId, parentDeviceId: null })
  }
  steps.push({ deviceId, parentDeviceId })
  return steps
}

export function isDuplicateActivePlacementError(error: unknown): boolean {
  if (typeof error === "object" && error && "code" in error) {
    if ((error as { code?: unknown }).code === "DUPLICATE_ACTIVE") return true
  }
  const message = error instanceof Error ? error.message : String(error ?? "")
  return message.includes("ya está colocado")
}

/**
 * Posts the Core root only when it is missing, then the selected device.
 * A duplicate Core is treated as already placed so a retry does not insert it again.
 */
export async function runCuratedAddPlacements(input: {
  mode: "root" | "child"
  deviceId: string
  parentDeviceId: string | null
  coreDeviceId?: string | null
  placedDeviceIds: ReadonlySet<string>
  ensuredCoreIds?: ReadonlySet<string>
  post: (write: CuratedPlacementWrite) => Promise<void>
}): Promise<{ ensuredCoreIds: ReadonlySet<string> }> {
  const ensured = new Set(input.ensuredCoreIds ?? [])
  const coreDeviceId = input.coreDeviceId?.trim() || null
  const steps = planCuratedAddPlacements({
    mode: input.mode,
    deviceId: input.deviceId,
    parentDeviceId: input.parentDeviceId,
    coreDeviceId,
    placedDeviceIds: input.placedDeviceIds,
    ensuredCoreIds: ensured,
  })

  for (const step of steps) {
    const createsCoreRoot =
      coreDeviceId != null &&
      step.deviceId === coreDeviceId &&
      step.parentDeviceId == null
    try {
      await input.post(step)
      if (createsCoreRoot) ensured.add(coreDeviceId)
    } catch (error) {
      if (createsCoreRoot && isDuplicateActivePlacementError(error)) {
        ensured.add(coreDeviceId)
        continue
      }
      throw new CuratedAddPlacementError(
        error instanceof Error
          ? error.message
          : "No se pudo guardar la topología.",
        ensured
      )
    }
  }

  return { ensuredCoreIds: ensured }
}
