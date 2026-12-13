import { NextResponse } from "next/server"

import { canManageNetworkOnCall } from "@/lib/network/oncall/access"
import { parseOnCallAssignment } from "@/lib/network/oncall/parse"
import { createOnCallAssignment } from "@/lib/network/oncall/plan"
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
    const assignment = parseOnCallAssignment(await request.json(), auth.companyId, crypto.randomUUID())
    const client = await createClient()
    await createOnCallAssignment(client, {
      companyId: auth.companyId,
      actorId: auth.sessionUser.employeeId,
      assignment,
    })
    return NextResponse.json({ success: true, id: assignment.id })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo crear la asignación." },
      { status: 400 }
    )
  }
}
