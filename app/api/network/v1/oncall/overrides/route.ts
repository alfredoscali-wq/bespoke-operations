import { NextResponse } from "next/server"

import { canManageNetworkOnCall } from "@/lib/network/oncall/access"
import { parseOnCallOverride } from "@/lib/network/oncall/parse"
import { createOnCallOverride } from "@/lib/network/oncall/plan"
import { requireNetworkWriteContext } from "@/lib/network/route-context"
import { createClient } from "@/lib/supabase/server"

export async function POST(request: Request) {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth.response
  if (!canManageNetworkOnCall(auth.sessionUser)) {
    return NextResponse.json(
      { success: false, message: "Solo un administrador de Network puede modificar guardias." },
      { status: 403 }
    )
  }
  try {
    const parsed = parseOnCallOverride(await request.json(), auth.companyId, crypto.randomUUID())
    const client = await createClient()
    await createOnCallOverride(client, {
      companyId: auth.companyId,
      actorId: auth.sessionUser.employeeId,
      override: parsed.override,
      reason: parsed.reason,
    })
    return NextResponse.json({ success: true, id: parsed.override.id })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo guardar el cambio." },
      { status: 400 }
    )
  }
}
