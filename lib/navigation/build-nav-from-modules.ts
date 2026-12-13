import { PROFILE_PATH } from "@/lib/auth/routes"
import {
  APP_MODULE_DEFINITIONS,
  type AppModuleKey,
  type ModuleVisibilityMap,
} from "@/lib/roles/app-modules"
import {
  activityNavItem,
  activityTimelineNavItem,
  archivoOtNavItem,
  conexionesNavItem,
  serviciosNavItem,
  crewProductionNavItem,
  dayActivityNavItem,
  executiveCenterNavItem,
  facturacionConfigNavItem,
  facturacionComprobantesNavItem,
  facturacionMensualNavItem,
  liveMapNavItem,
  networkAgentsNavItem,
  networkSitesNavItem,
  networkDevicesNavItem,
  networkTopologyNavItem,
  networkNocNavItem,
  networkAlarmsNavItem,
  networkOnCallNavItem,
  networkDiscoveryNavItem,
  reportsNavItem,
  tesoreriaNavItem,
  workforceMonitorNavItem,
} from "@/lib/navigation/nav-items"
import { arrangeNavItemsIntoAreas } from "@/lib/navigation/sidebar-areas"
import type { NavGroup, NavItem } from "@/lib/navigation/nav-types"

const GROUP_ORDER: Array<{
  id: NavGroup["id"]
  groupId: AppModuleKey extends never ? never : string
  label?: string
}> = [
  { id: "operations", groupId: "operations" },
  { id: "analysis", groupId: "analysis", label: "📊 Análisis" },
  { id: "rrhh", groupId: "rrhh", label: "RRHH" },
  { id: "system", groupId: "system", label: "Sistema" },
  {
    id: "administration",
    groupId: "administration",
    label: "Administración",
  },
]

/**
 * Ops analysis tools — unlocked by history module (same permission model).
 * Resumen Ejecutivo Diario intentionally omitted from nav (route kept).
 */
const OPS_ANALYSIS_NAV_ITEMS: NavItem[] = [
  executiveCenterNavItem,
  activityNavItem,
  workforceMonitorNavItem,
  dayActivityNavItem,
  crewProductionNavItem,
  activityTimelineNavItem,
]

/** Canonical Análisis order for the product architecture. */
const ANALYSIS_NAV_ORDER: readonly string[] = [
  executiveCenterNavItem.href,
  activityNavItem.href,
  workforceMonitorNavItem.href,
  dayActivityNavItem.href,
  crewProductionNavItem.href,
  activityTimelineNavItem.href,
  reportsNavItem.href,
  tesoreriaNavItem.href,
]

function sortAnalysisNavItems(items: NavItem[]): NavItem[] {
  const byHref = new Map(items.map((item) => [item.href, item]))
  const ordered: NavItem[] = []

  for (const href of ANALYSIS_NAV_ORDER) {
    const item = byHref.get(href)
    if (!item) continue
    ordered.push(item)
    byHref.delete(href)
  }

  for (const item of items) {
    if (!byHref.has(item.href)) continue
    ordered.push(item)
    byHref.delete(item.href)
  }

  return ordered
}

function mergeOpsAnalysisItems(group: NavGroup): void {
  const existingHrefs = new Set(group.items.map((item) => item.href))
  const toAdd = OPS_ANALYSIS_NAV_ITEMS.filter(
    (item) => !existingHrefs.has(item.href)
  )
  group.items = sortAnalysisNavItems([...toAdd, ...group.items])
  group.label = group.label ?? "📊 Análisis"
}

export function buildNavGroupsFromModuleVisibility(
  visibility: ModuleVisibilityMap
): NavGroup[] {
  const groups = new Map<string, NavGroup>()

  for (const definition of APP_MODULE_DEFINITIONS) {
    if (!visibility[definition.key]) {
      continue
    }

    const groupKey = definition.groupId
    const existing = groups.get(groupKey)

    if (existing) {
      existing.items.push(definition.navItem)

      if (definition.key === "planificacion") {
        existing.items.push(liveMapNavItem)
      }

      if (definition.key === "work_orders") {
        existing.items.push(archivoOtNavItem)
      }

      if (definition.key === "clientes_360") {
        existing.items.push(conexionesNavItem)
        existing.items.push(serviciosNavItem)
      }

      if (definition.key === "network") {
        existing.items.push(networkAgentsNavItem)
        existing.items.push(networkSitesNavItem)
        existing.items.push(networkDevicesNavItem)
        existing.items.push(networkTopologyNavItem)
        existing.items.push(networkNocNavItem)
        existing.items.push(networkAlarmsNavItem)
        existing.items.push(networkOnCallNavItem)
        existing.items.push(networkDiscoveryNavItem)
      }

      if (definition.key === "facturacion") {
        existing.items.push(facturacionConfigNavItem)
        existing.items.push(facturacionComprobantesNavItem)
        existing.items.push(facturacionMensualNavItem)
      }

      continue
    }

    const items = [definition.navItem]

    if (definition.key === "planificacion") {
      items.push(liveMapNavItem)
    }

    if (definition.key === "work_orders") {
      items.push(archivoOtNavItem)
    }

    if (definition.key === "clientes_360") {
      items.push(conexionesNavItem)
      items.push(serviciosNavItem)
    }

    if (definition.key === "network") {
      items.push(networkAgentsNavItem)
      items.push(networkSitesNavItem)
      items.push(networkDevicesNavItem)
      items.push(networkTopologyNavItem)
      items.push(networkNocNavItem)
      items.push(networkAlarmsNavItem)
      items.push(networkOnCallNavItem)
      items.push(networkDiscoveryNavItem)
    }

    if (definition.key === "facturacion") {
      items.push(facturacionConfigNavItem)
      items.push(facturacionComprobantesNavItem)
      items.push(facturacionMensualNavItem)
    }

    groups.set(groupKey, {
      id: groupKey,
      label: definition.groupLabel,
      items,
    })
  }

  // Keep prior permission model: history module unlocks ops analysis entries.
  if (visibility.history) {
    const analysis = groups.get("analysis")
    if (analysis) {
      mergeOpsAnalysisItems(analysis)
    } else {
      groups.set("analysis", {
        id: "analysis",
        label: "📊 Análisis",
        items: sortAnalysisNavItems([...OPS_ANALYSIS_NAV_ITEMS]),
      })
    }
  } else if (groups.has("analysis")) {
    const analysis = groups.get("analysis")!
    analysis.items = sortAnalysisNavItems(analysis.items)
  }

  return arrangeNavItemsIntoAreas(
    GROUP_ORDER.flatMap(({ groupId }) => {
      const group = groups.get(groupId)
      if (!group || group.items.length === 0) {
        return []
      }

      return group.items
    })
  )
}

export function getAllNavItemsFromModuleVisibility(
  visibility: ModuleVisibilityMap
): NavItem[] {
  return buildNavGroupsFromModuleVisibility(visibility).flatMap(
    (group) => group.items
  )
}

export function resolveHomePathFromModuleVisibility(
  visibility: ModuleVisibilityMap
): string {
  if (visibility.dashboard) {
    return "/"
  }

  const firstItem = getAllNavItemsFromModuleVisibility(visibility)[0]
  return firstItem?.href ?? PROFILE_PATH
}
