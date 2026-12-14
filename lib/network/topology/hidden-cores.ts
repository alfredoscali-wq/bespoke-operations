import type { SupabaseClient } from "@supabase/supabase-js"

import { resolveNetworkDeviceDisplayName } from "@/lib/network/devices/display-name"
import type { Database } from "@/lib/supabase/database.types"
import type { LocalTopologyCoreOption } from "@/lib/network/topology/local-view"

type Client = SupabaseClient<Database>

export class HiddenTopologyCoreError extends Error {
  readonly code: "DEVICE_NOT_FOUND" | "NOT_SELECTABLE_CORE"

  constructor(
    code: HiddenTopologyCoreError["code"],
    message: string
  ) {
    super(message)
    this.name = "HiddenTopologyCoreError"
    this.code = code
  }
}

/**
 * Split the Core selector. Hidden ids are company-wide, not per user.
 * A hidden device stays in `hidden` only while it is still a selectable Core.
 */
export function partitionSelectableTopologyCores<T extends { id: string }>(
  cores: readonly T[],
  hiddenDeviceIds: ReadonlySet<string>
): { visible: T[]; hidden: T[] } {
  const visible: T[] = []
  const hidden: T[] = []
  for (const core of cores) {
    if (hiddenDeviceIds.has(core.id)) hidden.push(core)
    else visible.push(core)
  }
  return { visible, hidden }
}

/**
 * Keep an explicit Core selection, including one just hidden.
 * Otherwise open the first Core that is still listed.
 */
export function resolveActiveTopologyCoreId(input: {
  requestedDeviceId?: string | null
  selectableCores: readonly { id: string }[]
  visibleCores: readonly { id: string }[]
}): string | null {
  const requested = input.requestedDeviceId?.trim() || null
  if (
    requested &&
    input.selectableCores.some((core) => core.id === requested)
  ) {
    return requested
  }
  return input.visibleCores[0]?.id ?? null
}

export function resolveDisplayedTopologyCoreId(input: {
  selectedCoreId?: string | null
  visibleCores: readonly { id: string }[]
  hiddenCores: readonly { id: string }[]
}): string | null {
  const selected = input.selectedCoreId?.trim() || null
  if (
    selected &&
    (input.visibleCores.some((core) => core.id === selected) ||
      input.hiddenCores.some((core) => core.id === selected))
  ) {
    return selected
  }
  return input.visibleCores[0]?.id ?? null
}

export async function listHiddenTopologyCoreIds(
  client: Client,
  companyId: string
): Promise<Set<string>> {
  const { data, error } = await client
    .from("network_topology_hidden_cores")
    .select("device_id")
    .eq("company_id", companyId)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map((row) => row.device_id))
}

export async function hideTopologyCore(
  client: Client,
  input: { companyId: string; deviceId: string }
): Promise<void> {
  const deviceId = input.deviceId.trim()
  const { data: device, error: deviceError } = await client
    .from("network_devices")
    .select("id")
    .eq("company_id", input.companyId)
    .eq("id", deviceId)
    .is("deleted_at", null)
    .maybeSingle()
  if (deviceError) throw new Error(deviceError.message)
  if (!device) {
    throw new HiddenTopologyCoreError(
      "DEVICE_NOT_FOUND",
      "No se encontró el equipo."
    )
  }

  const { error } = await client.from("network_topology_hidden_cores").insert({
    company_id: input.companyId,
    device_id: deviceId,
  })
  if (!error || error.code === "23505") return
  throw new Error(error.message)
}

export async function restoreTopologyCore(
  client: Client,
  input: { companyId: string; deviceId: string }
): Promise<void> {
  const { error } = await client
    .from("network_topology_hidden_cores")
    .delete()
    .eq("company_id", input.companyId)
    .eq("device_id", input.deviceId.trim())
  if (error) throw new Error(error.message)
}

export function topologyCoreLabel(
  core: Pick<
    LocalTopologyCoreOption,
    "id" | "hostname" | "managementIp" | "displayName"
  >
): string {
  return resolveNetworkDeviceDisplayName(core, core.id)
}
