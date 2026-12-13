import { NextResponse } from "next/server"

import { isNetworkRetentionCronAuthorized } from "@/lib/network/jobs/retention"
import { runDueOnCallEscalations } from "@/lib/network/oncall/distribute"
import { getCronSecret } from "@/lib/reports/automatic/config"
import { createAdminClient } from "@/lib/supabase/admin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(request: Request) {
  if (!isNetworkRetentionCronAuthorized(request.headers.get("authorization"), getCronSecret())) {
    return NextResponse.json({ success: false, message: "No autorizado." }, { status: 401 })
  }
  try {
    const result = await runDueOnCallEscalations(createAdminClient())
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "No se pudo ejecutar el escalamiento.",
      },
      { status: 500 }
    )
  }
}
