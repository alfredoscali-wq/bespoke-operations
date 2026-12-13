import "server-only"

import type { MobileAuthContext } from "@/lib/mobile/v1/auth/mobile-auth-context"
import { requireEmployee } from "@/lib/mobile/v1/auth/mobile-auth-helpers"
import {
  assertCanReadMobileNetworkAlarms,
  resolveMobileNetworkAlarmsCompanyId,
} from "@/lib/mobile/v1/alarms/can-read-mobile-network-alarms"
import {
  mapMobileNetworkAlarm,
  type MobileNetworkAlarm,
} from "@/lib/mobile/v1/alarms/map-mobile-network-alarm"
import { listNetworkAlarms } from "@/lib/network/alarms/queries"
import { createAdminClient } from "@/lib/supabase/admin"

export async function listMobileNetworkAlarms(
  auth: MobileAuthContext,
  requestedCompanyId?: string | null
): Promise<{ alarms: MobileNetworkAlarm[] }> {
  requireEmployee(auth)
  const companyId = resolveMobileNetworkAlarmsCompanyId(
    auth.companyId,
    requestedCompanyId
  )
  assertCanReadMobileNetworkAlarms(auth.role)

  const client = createAdminClient()
  const employeeId = auth.employeeId
  const alarms = await listNetworkAlarms(client, companyId)
  const [{ data: notifications, error: notificationError }, { data: deliveries, error: deliveryError }] =
    await Promise.all([
      client
        .from("network_alarm_notifications")
        .select("alarm_id")
        .eq("company_id", companyId)
        .eq("employee_id", employeeId),
      client
        .from("network_oncall_deliveries")
        .select("alarm_id, level, confirmed_at, send_outcome")
        .eq("company_id", companyId)
        .eq("employee_id", employeeId)
        .neq("send_outcome", "reserved"),
    ])
  if (notificationError) throw new Error(notificationError.message)
  if (deliveryError) throw new Error(deliveryError.message)

  const reception = new Map<string, { level: number; confirmedAt: string | null }>()
  for (const delivery of deliveries ?? []) {
    reception.set(delivery.alarm_id, {
      level: delivery.level,
      confirmedAt: delivery.confirmed_at,
    })
  }
  const visible = new Set<string>([
    ...(notifications ?? []).map((row) => row.alarm_id),
    ...reception.keys(),
  ])
  return {
    alarms: alarms
      .filter((alarm) => visible.has(alarm.id))
      .map((alarm) => mapMobileNetworkAlarm(alarm, reception.get(alarm.id) ?? null)),
  }
}
