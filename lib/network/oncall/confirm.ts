import type { SupabaseClient } from "@supabase/supabase-js"
import { isConfirmableDeliveryOutcome } from "@/lib/network/oncall/dispatch-guard"

export type OnCallConfirmationResult = {
  alarmId: string
  confirmedAt: string
  level: number
  resolvedAlarm: false
}

export async function confirmOnCallReception(
  client: SupabaseClient,
  input: { companyId: string; employeeId: string; alarmId: string; confirmedAt: string }
): Promise<OnCallConfirmationResult | null> {
  const { data: delivery, error } = await client
    .from("network_oncall_deliveries")
    .select("level, send_outcome, confirmed_at")
    .eq("company_id", input.companyId)
    .eq("alarm_id", input.alarmId)
    .eq("employee_id", input.employeeId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!delivery || !isConfirmableDeliveryOutcome(delivery.send_outcome)) {
    return null
  }

  const confirmedAt = delivery.confirmed_at ?? input.confirmedAt
  if (!delivery.confirmed_at) {
    const { error: updateError } = await client
      .from("network_oncall_deliveries")
      .update({ confirmed_at: confirmedAt })
      .eq("company_id", input.companyId)
      .eq("alarm_id", input.alarmId)
      .eq("employee_id", input.employeeId)
      .is("confirmed_at", null)
    if (updateError) throw new Error(updateError.message)

    await client
      .from("network_oncall_alarm_routes")
      .update({
        status: "confirmed",
        next_level: null,
        next_due_at: null,
        claim_token: null,
        claimed_at: null,
      })
      .eq("company_id", input.companyId)
      .eq("alarm_id", input.alarmId)
      .eq("status", "active")

    await client.from("network_oncall_events").insert({
      company_id: input.companyId,
      alarm_id: input.alarmId,
      employee_id: input.employeeId,
      actor_id: input.employeeId,
      event_type: "reception_confirmed",
      detail: { level: delivery.level, confirmedAt },
    })
  }

  return {
    alarmId: input.alarmId,
    confirmedAt,
    level: delivery.level,
    resolvedAlarm: false,
  }
}
