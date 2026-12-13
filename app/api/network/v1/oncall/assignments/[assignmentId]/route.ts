import { NextResponse } from "next/server"

import { canManageNetworkOnCall } from "@/lib/network/oncall/access"
import { parseOnCallAssignment } from "@/lib/network/oncall/parse"
import { finishOnCallAssignment, updateOnCallAssignment } from "@/lib/network/oncall/plan"
import { requireNetworkWriteContext } from "@/lib/network/route-context"
import { createClient } from "@/lib/supabase/server"

type RouteContext = { params: Promise<{ assignmentId: string }> }

async function authorize() {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth
  if (!canManageNetworkOnCall(auth.sessionUser)) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { success: false, message: "Solo un administrador de Network puede modificar guardias." },
        { status: 403 }
      ),
    }
  }
  return auth
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await authorize()
  if (!auth.ok) return auth.response
  const { assignmentId } = await context.params
  try {
    const assignment = parseOnCallAssignment(await request.json(), auth.companyId, assignmentId)
    const client = await createClient()
    await updateOnCallAssignment(client, {
      companyId: auth.companyId,
      actorId: auth.sessionUser.employeeId,
      assignment,
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo editar la asignación." },
      { status: 400 }
    )
  }
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await authorize()
  if (!auth.ok) return auth.response
  const { assignmentId } = await context.params
  const body = (await request.json().catch(() => null)) as { action?: string; companyId?: string } | null
  if (body?.companyId && body.companyId !== auth.companyId) {
    return NextResponse.json(
      { success: false, message: "La empresa de la solicitud no coincide con la sesión." },
      { status: 403 }
    )
  }
  if (body?.action !== "finish") {
    return NextResponse.json({ success: false, message: "Acción inválida." }, { status: 400 })
  }
  try {
    const client = await createClient()
    await finishOnCallAssignment(client, {
      companyId: auth.companyId,
      actorId: auth.sessionUser.employeeId,
      assignmentId,
      finishedAt: new Date().toISOString(),
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "No se pudo finalizar la asignación." },
      { status: 400 }
    )
  }
}
