import { NextResponse } from "next/server"

import { canManageNetworkOnCall } from "@/lib/network/oncall/access"
import { saveOnCallStaff } from "@/lib/network/oncall/plan"
import { requireNetworkWriteContext } from "@/lib/network/route-context"
import { createClient } from "@/lib/supabase/server"

export async function PUT(request: Request) {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth.response
  if (!canManageNetworkOnCall(auth.sessionUser)) {
    return NextResponse.json(
      { success: false, message: "Solo un administrador de Network puede modificar guardias." },
      { status: 403 }
    )
  }
  try {
    const body = (await request.json()) as {
      companyId?: string
      employeeId?: string
      enabled?: boolean
      canPrimary?: boolean
      canSecondary?: boolean
    }
    if (body.companyId && body.companyId !== auth.companyId) {
      return NextResponse.json(
        { success: false, message: "La empresa de la solicitud no coincide con la sesión." },
        { status: 403 }
      )
    }
    if (!body.employeeId) {
      return NextResponse.json({ success: false, message: "Falta la persona." }, { status: 400 })
    }
    const client = await createClient()
    await saveOnCallStaff(client, {
      companyId: auth.companyId,
      actorId: auth.sessionUser.employeeId,
      employeeId: body.employeeId,
      enabled: Boolean(body.enabled),
      canPrimary: Boolean(body.canPrimary),
      canSecondary: Boolean(body.canSecondary),
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo guardar el personal." },
      { status: 400 }
    )
  }
}
