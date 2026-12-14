import "server-only"

import { buildAuditDescription } from "@/lib/audit/build-audit-description"
import { recordAuditEventServer } from "@/lib/audit/record-audit-event.server"
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  AUDIT_MODULES,
  type AuditActor,
} from "@/lib/audit/types"

export async function recordNetworkDeviceDisplayNameChangedAudit(input: {
  companyId: string
  deviceId: string
  entityLabel: string
  previousDisplayName: string | null
  nextDisplayName: string | null
  performedBy: AuditActor
}): Promise<void> {
  await recordAuditEventServer({
    module: AUDIT_MODULES.NETWORK,
    action: AUDIT_ACTIONS.NETWORK_DEVICE_DISPLAY_NAME_CHANGED,
    entityType: AUDIT_ENTITY_TYPES.NETWORK_DEVICE,
    entityId: input.deviceId,
    entityLabel: input.entityLabel,
    description: buildAuditDescription({
      action: AUDIT_ACTIONS.NETWORK_DEVICE_DISPLAY_NAME_CHANGED,
      entityLabel: input.entityLabel,
      fallback: input.nextDisplayName
        ? `Nombre visible actualizado: ${input.entityLabel}.`
        : `Nombre visible restablecido: ${input.entityLabel}.`,
    }),
    performedBy: input.performedBy,
    companyId: input.companyId,
    metadata: {
      previousDisplayName: input.previousDisplayName,
      nextDisplayName: input.nextDisplayName,
    },
  })
}
