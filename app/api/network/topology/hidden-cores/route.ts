import { NextResponse } from "next/server"

import { requireNetworkWriteContext } from "@/lib/network/route-context"
import {
  HiddenTopologyCoreError,
  hideTopologyCore,
  restoreTopologyCore,
} from "@/lib/network/topology/hidden-cores"
import { getNetworkTopologyPage } from "@/lib/network/topology/queries"
import { createClient } from "@/lib/supabase/server"

function jsonError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status })
}

function deviceIdFrom(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

async function readDeviceId(request: Request): Promise<
  { ok: true; deviceId: string } | { ok: false; response: NextResponse }
> {
  try {
    const body = await request.json()
    const deviceId =
      body && typeof body === "object" && !Array.isArray(body)
        ? deviceIdFrom((body as { deviceId?: unknown }).deviceId)
        : null
    if (!deviceId) {
      return { ok: false, response: jsonError("deviceId es obligatorio.", 400) }
    }
    return { ok: true, deviceId }
  } catch {
    return { ok: false, response: jsonError("Cuerpo JSON inválido.", 400) }
  }
}

export async function POST(request: Request) {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth.response

  const parsed = await readDeviceId(request)
  if (!parsed.ok) return parsed.response

  try {
    const client = await createClient()
    const page = await getNetworkTopologyPage(
      client,
      auth.companyId,
      parsed.deviceId
    )
    const listed = [...page.cores, ...page.hiddenCores]
    if (!listed.some((core) => core.id === parsed.deviceId)) {
      throw new HiddenTopologyCoreError(
        "NOT_SELECTABLE_CORE",
        "Ese equipo no está en el selector de Core."
      )
    }
    await hideTopologyCore(client, {
      companyId: auth.companyId,
      deviceId: parsed.deviceId,
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof HiddenTopologyCoreError) {
      const status = error.code === "DEVICE_NOT_FOUND" ? 404 : 400
      return jsonError(error.message, status)
    }
    return jsonError(
      error instanceof Error ? error.message : "No se pudo ocultar el Core.",
      500
    )
  }
}

export async function DELETE(request: Request) {
  const auth = await requireNetworkWriteContext()
  if (!auth.ok) return auth.response

  const parsed = await readDeviceId(request)
  if (!parsed.ok) return parsed.response

  try {
    const client = await createClient()
    await restoreTopologyCore(client, {
      companyId: auth.companyId,
      deviceId: parsed.deviceId,
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : "No se pudo restaurar el Core.",
      500
    )
  }
}
