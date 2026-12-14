import { NextResponse } from "next/server"

import { recordNetworkDeviceDisplayNameChangedAudit } from "@/lib/network/devices/audit"
import {
  normalizeNetworkDeviceDisplayName,
  resolveNetworkDeviceDisplayName,
} from "@/lib/network/devices/display-name"
import {
  getNetworkDeviceDetail,
  updateNetworkDeviceDisplayName,
} from "@/lib/network/devices/queries"
import {
  requireNetworkReadContext,
  requireNetworkWriteContext,
} from "@/lib/network/route-context"
import { createClient } from "@/lib/supabase/server"

type RouteContext = { params: Promise<{ deviceId: string }> }

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireNetworkReadContext()
  if (!auth.ok) return auth.response

  const { deviceId } = await context.params

  try {
    const client = await createClient()
    const device = await getNetworkDeviceDetail(client, auth.companyId, deviceId)
    if (!device) {
      return NextResponse.json(
        { success: false, message: "Dispositivo no encontrado." },
        { status: 404 }
      )
    }
    return NextResponse.json({ success: true, device })
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "No se pudo cargar el dispositivo.",
      },
      { status: 500 }
    )
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth.response

  const { deviceId } = await context.params

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { success: false, message: "Cuerpo JSON inválido." },
      { status: 400 }
    )
  }

  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}

  if (!("displayName" in record)) {
    return NextResponse.json(
      { success: false, message: "Indicá el nombre visible a actualizar." },
      { status: 400 }
    )
  }

  const parsed = normalizeNetworkDeviceDisplayName(record.displayName)
  if (!parsed.ok) {
    return NextResponse.json(
      { success: false, message: parsed.message },
      { status: 400 }
    )
  }

  try {
    const client = await createClient()
    const existing = await getNetworkDeviceDetail(client, auth.companyId, deviceId)
    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Dispositivo no encontrado." },
        { status: 404 }
      )
    }

    const previousDisplayName = existing.displayName
    if ((previousDisplayName ?? null) === (parsed.displayName ?? null)) {
      return NextResponse.json({
        success: true,
        message: "Nombre visible sin cambios.",
        device: existing,
      })
    }

    const updated = await updateNetworkDeviceDisplayName(
      client,
      auth.companyId,
      deviceId,
      parsed.displayName
    )

    try {
      await recordNetworkDeviceDisplayNameChangedAudit({
        companyId: auth.companyId,
        deviceId,
        entityLabel: resolveNetworkDeviceDisplayName(updated, deviceId),
        previousDisplayName,
        nextDisplayName: updated.displayName,
        performedBy: { kind: "user", sessionUser: auth.sessionUser },
      })
    } catch (auditError) {
      console.error("[Network API] display name audit failed", auditError)
    }

    const detail = await getNetworkDeviceDetail(client, auth.companyId, deviceId)
    return NextResponse.json({
      success: true,
      message: parsed.displayName
        ? "Nombre visible actualizado."
        : "Nombre visible restablecido.",
      device: detail ?? updated,
    })
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "No se pudo actualizar el nombre visible.",
      },
      { status: 500 }
    )
  }
}
