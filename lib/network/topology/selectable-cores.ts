import { isManagedNetworkDevice } from "@/lib/network/devices/managed"
import { buildNetworkDiscoveryObservationView } from "@/lib/network/discovery/observations"
import type {
  NetworkObservationDeviceRow,
  NetworkObservationInterfaceRow,
  NetworkObservationLinkRow,
  NetworkObservationTargetRow,
} from "@/lib/network/discovery/observations"
import type { MonitoringOperationalStatus } from "@/lib/network/monitoring/contract"
import type { LocalTopologyCoreOption } from "@/lib/network/topology/local-view"

export type SelectableTopologyCoreDevice = {
  id: string
  companyId: string
  agentId: string | null
  managementIp: string | null
  displayName?: string | null
  hostname: string | null
  operationalStatus?: MonitoringOperationalStatus | null
  deletedAt?: string | null
}

export type SelectableTopologyCoreTarget = {
  companyId: string
  agentId: string
  host: string
  deletedAt?: string | null
}

/**
 * Device ids Discovery already classifies as CORE.
 * A credentialed device seen on LAN/VLAN of another managed device is not a Core.
 * Vendor and board name are not inputs.
 */
export function discoveryClassifiedCoreIds(input: {
  devices: readonly NetworkObservationDeviceRow[]
  targets: readonly NetworkObservationTargetRow[]
  links: readonly NetworkObservationLinkRow[]
  interfaces: readonly NetworkObservationInterfaceRow[]
}): ReadonlySet<string> {
  const view = buildNetworkDiscoveryObservationView({
    devices: [...input.devices],
    targets: [...input.targets],
    links: [...input.links],
    interfaces: [...input.interfaces],
  })
  const ids = new Set<string>()
  for (const item of view.items) {
    if (item.scope === "core") ids.add(item.id)
  }
  return ids
}

/**
 * Cores offered by the Topology selector.
 * A device must match an active Discovery target and be classified CORE
 * by the existing Discovery observation scope. MNDP hierarchy is not an input.
 */
export function selectSelectableTopologyCores(
  devices: readonly SelectableTopologyCoreDevice[],
  targets: readonly SelectableTopologyCoreTarget[],
  discoveryCoreIds: ReadonlySet<string>
): LocalTopologyCoreOption[] {
  const activeTargets = targets.filter((target) => target.deletedAt == null)
  const seen = new Set<string>()
  const cores: LocalTopologyCoreOption[] = []

  for (const device of devices) {
    if (device.deletedAt) continue
    if (seen.has(device.id)) continue
    if (!discoveryCoreIds.has(device.id)) continue
    const matches = activeTargets.some((target) =>
      isManagedNetworkDevice(
        {
          companyId: device.companyId,
          agentId: device.agentId,
          managementIp: device.managementIp,
        },
        target
      )
    )
    if (!matches) continue
    seen.add(device.id)
    cores.push({
      id: device.id,
      displayName: device.displayName ?? null,
      hostname: device.hostname,
      managementIp: device.managementIp,
      operationalStatus: device.operationalStatus ?? null,
    })
  }

  return cores
}
