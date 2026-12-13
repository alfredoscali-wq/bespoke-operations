import { handleProtectedMobileRoute } from "@/lib/mobile/v1/handle-mobile-route"
import {
  requireAuthenticatedUser,
  requireEmployee,
} from "@/lib/mobile/v1/auth/mobile-auth-helpers"
import { assertCanReadMobileNetworkAlarms } from "@/lib/mobile/v1/alarms/can-read-mobile-network-alarms"
import { mobileApiErrorResponse } from "@/lib/mobile/v1/error-factory"
import { mobileApiSuccessResponse } from "@/lib/mobile/v1/response-factory"
import { confirmOnCallReception } from "@/lib/network/oncall/confirm"
import { createAdminClient } from "@/lib/supabase/admin"

type RouteContext = {
  params: Promise<{ alarmId: string }>
}

export async function POST(request: Request, context: RouteContext) {
  return handleProtectedMobileRoute(request, async (mobileContext) => {
    const auth = requireAuthenticatedUser(mobileContext)
    requireEmployee(auth)
    assertCanReadMobileNetworkAlarms(auth.role)
    void (await request.json().catch(() => null))

    const { alarmId } = await context.params
    const trimmedAlarmId = alarmId.trim()
    if (!trimmedAlarmId) {
      return mobileApiErrorResponse(mobileContext.request, "INVALID_REQUEST", "Alarma inválida.", 400)
    }

    const confirmation = await confirmOnCallReception(createAdminClient(), {
      companyId: auth.companyId,
      employeeId: auth.employeeId,
      alarmId: trimmedAlarmId,
      confirmedAt: new Date().toISOString(),
    })
    if (!confirmation) {
      return mobileApiErrorResponse(
        mobileContext.request,
        "INVALID_REQUEST",
        "Esta alarma todavía no fue notificada a este usuario.",
        404
      )
    }
    return mobileApiSuccessResponse(mobileContext.request, confirmation)
  })
}
