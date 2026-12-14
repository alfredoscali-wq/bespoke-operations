export type CuratedPlacementWrite = {
  deviceId: string
  parentDeviceId: string | null
}

export type CuratedAddParentOption = {
  deviceId: string
  label: string
}

export type CuratedAddCoreOption = {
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

function topologyCoreOptionLabel(input: {
  displayName?: string | null
  hostname?: string | null
  managementIp?: string | null
  fallback?: string
}): string {
  return (
    input.displayName?.trim() ||
    input.hostname?.trim() ||
    input.managementIp?.trim() ||
    input.fallback?.trim() ||
    "Core"
  )
}

/**
 * Selectable Cores that are not yet placed in the curated topology.
 * Used by «Agregar Core» so a root can exist without children.
 */
export function listUnplacedTopologyCores(input: {
  cores: readonly {
    id: string
    displayName?: string | null
    hostname?: string | null
    managementIp?: string | null
  }[]
  placedDeviceIds: ReadonlySet<string>
}): CuratedAddCoreOption[] {
  const options: CuratedAddCoreOption[] = []
  const seen = new Set<string>()
  for (const core of input.cores) {
    const deviceId = core.id?.trim()
    if (!deviceId || seen.has(deviceId) || input.placedDeviceIds.has(deviceId)) {
      continue
    }
    seen.add(deviceId)
    options.push({
      deviceId,
      label: topologyCoreOptionLabel(core),
    })
  }
  return options
}

/**
 * Place a selectable Core as an independent curated root (no parent, no children).
 */
export function planCuratedAddCoreRoot(input: {
  coreDeviceId: string
  placedDeviceIds: ReadonlySet<string>
}): CuratedPlacementWrite[] {
  const coreDeviceId = input.coreDeviceId.trim()
  if (!coreDeviceId) return []
  if (input.placedDeviceIds.has(coreDeviceId)) return []
  return [{ deviceId: coreDeviceId, parentDeviceId: null }]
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
 * Posts a selectable Core as an independent root. No-op when already placed.
 * Duplicate active placements are treated as success so retries stay idempotent.
 */
export async function runCuratedAddCoreRoot(input: {
  coreDeviceId: string
  placedDeviceIds: ReadonlySet<string>
  ensuredCoreIds?: ReadonlySet<string>
  post: (write: CuratedPlacementWrite) => Promise<void>
}): Promise<{ ensuredCoreIds: ReadonlySet<string> }> {
  const coreDeviceId = input.coreDeviceId.trim()
  const steps = planCuratedAddCoreRoot({
    coreDeviceId,
    placedDeviceIds: input.placedDeviceIds,
  })
  if (steps.length === 0) {
    const ensured = new Set(input.ensuredCoreIds ?? [])
    if (coreDeviceId) ensured.add(coreDeviceId)
    return { ensuredCoreIds: ensured }
  }
  return runCuratedAddPlacements({
    mode: "root",
    deviceId: coreDeviceId,
    parentDeviceId: null,
    coreDeviceId,
    placedDeviceIds: input.placedDeviceIds,
    ensuredCoreIds: input.ensuredCoreIds,
    post: input.post,
  })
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
