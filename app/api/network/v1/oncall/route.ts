import { NextResponse } from "next/server"

import { canManageNetworkOnCall } from "@/lib/network/oncall/access"
import { onCallCalendar, listOnCallDirectory, listOnCallEvents, loadOnCallPlan } from "@/lib/network/oncall/plan"
import { requireNetworkReadContext } from "@/lib/network/route-context"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: Request) {
  const auth = await requireNetworkReadContext()
  if (!auth.ok) return auth.response
  const url = new URL(request.url)
  const from = url.searchParams.get("from")
  const to = url.searchParams.get("to")

  try {
    const client = await createClient()
    const plan = await loadOnCallPlan(client, auth.companyId)
    const canManage = canManageNetworkOnCall(auth.sessionUser)
    const directory = canManage ? await listOnCallDirectory(client, auth.companyId) : []
    const events = await listOnCallEvents(client, auth.companyId)
    const calendar =
      from && to
        ? onCallCalendar({ from, to, assignments: plan.assignments, overrides: plan.overrides })
        : []
    return NextResponse.json({
      success: true,
      canManage,
      directory,
      staff: plan.staff,
      assignments: plan.assignments,
      overrides: plan.overrides,
      events,
      calendar,
    })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo cargar Guardias." },
      { status: 500 }
    )
  }
}
