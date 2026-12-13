import type { SupabaseClient } from "@supabase/supabase-js"

import type { NetworkAlarmRecord } from "@/lib/network/alarms/contract"
import { listNetworkAdministratorIds } from "@/lib/network/oncall/admins"
import type { OnCallWave } from "@/lib/network/oncall/contract"
import { ONCALL_CLAIM_LEASE_MS } from "@/lib/network/oncall/contract"
import { resolveOnCallCoverage } from "@/lib/network/oncall/coverage"
import {
  ONCALL_DISPATCH_INTERRUPTED,
  ONCALL_ESCALATION_STOPPED,
  ownsRouteClaim,
  planWaveDeliveryActions,
  waveLevelComplete,
  type OnCallDeliverySnapshot,
} from "@/lib/network/oncall/dispatch-guard"
import { loadOnCallPlan } from "@/lib/network/oncall/plan"
import type { AlarmPushMessenger } from "@/lib/network/push/dispatch"
import { fetchEnabledPushTokensForEmployees } from "@/lib/network/push/fetch-recipients"
import {
  persistNetworkAlarmNotificationSends,
  sanitizeNotificationErrorCode,
} from "@/lib/network/push/persist-notifications"
import {
  notifyNetworkAlarmOpened,
  type NetworkAlarmPushSendResult,
} from "@/lib/network/push/send-alarm"
import type { Json } from "@/lib/supabase/database.types"

type AlarmRef = Pick<NetworkAlarmRecord, "id" | "companyId" | "severity" | "title" | "message">

type RouteRow = {
  alarm_id: string
  company_id: string
  status: string
  escalation_minutes: number
  waves: Json
  next_level: number | null
  next_due_at: string | null
  claim_token: string | null
}

function isUniqueViolation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return error.code === "23505" || /duplicate key|unique constraint/i.test(error.message ?? "")
}

function parseWaves(value: Json): OnCallWave[] {
  if (!Array.isArray(value)) return []
  const waves: OnCallWave[] = []
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const level = item.level
    const kind = item.kind
    const employeeIds = item.employeeIds
    if (typeof level !== "number") continue
    if (kind !== "duty" && kind !== "administrators") continue
    if (!Array.isArray(employeeIds)) continue
    waves.push({
      level,
      kind,
      employeeIds: employeeIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0),
    })
  }
  return waves.sort((left, right) => left.level - right.level)
}

function emptyResult(outcome: NetworkAlarmPushSendResult["outcome"]): NetworkAlarmPushSendResult {
  return {
    attempted: false,
    outcome,
    recipientCount: 0,
    sent: 0,
    failed: 0,
    invalidTokens: 0,
    results: [],
  }
}

async function writeEvent(
  client: SupabaseClient,
  input: {
    companyId: string
    alarmId: string
    assignmentId?: string | null
    employeeId?: string | null
    eventType: string
    detail?: Json
  }
) {
  const { error } = await client.from("network_oncall_events").insert({
    company_id: input.companyId,
    alarm_id: input.alarmId,
    assignment_id: input.assignmentId ?? null,
    employee_id: input.employeeId ?? null,
    event_type: input.eventType,
    detail: input.detail ?? {},
  })
  if (error) throw new Error(error.message)
}

async function alarmIsResolved(client: SupabaseClient, companyId: string, alarmId: string) {
  const { data, error } = await client
    .from("network_alarms")
    .select("status")
    .eq("company_id", companyId)
    .eq("id", alarmId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.status === "resolved" || data == null
}

async function readRoute(
  client: SupabaseClient,
  companyId: string,
  alarmId: string
): Promise<RouteRow | null> {
  const { data, error } = await client
    .from("network_oncall_alarm_routes")
    .select(
      "alarm_id, company_id, status, escalation_minutes, waves, next_level, next_due_at, claim_token"
    )
    .eq("company_id", companyId)
    .eq("alarm_id", alarmId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as RouteRow | null) ?? null
}

async function assertOwnedActive(
  client: SupabaseClient,
  companyId: string,
  alarmId: string,
  fence: string
): Promise<RouteRow | null> {
  const route = await readRoute(client, companyId, alarmId)
  if (!route || !ownsRouteClaim(route, fence)) return null
  return route
}

async function stopRoute(client: SupabaseClient, companyId: string, alarmId: string) {
  const { data, error } = await client
    .from("network_oncall_alarm_routes")
    .update({
      status: "resolved",
      next_level: null,
      next_due_at: null,
      claim_token: null,
      claimed_at: null,
    })
    .eq("company_id", companyId)
    .eq("alarm_id", alarmId)
    .eq("status", "active")
    .select("alarm_id")
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

export async function stopOnCallEscalation(
  client: SupabaseClient,
  companyId: string,
  alarmId: string
) {
  const stopped = await stopRoute(client, companyId, alarmId)
  if (!stopped) return
  await writeEvent(client, {
    companyId,
    alarmId,
    eventType: "escalation_cancelled",
    detail: { reason: "alarm_resolved" },
  })
}

async function listDeliverySnapshots(
  client: SupabaseClient,
  companyId: string,
  alarmId: string
): Promise<OnCallDeliverySnapshot[]> {
  const { data, error } = await client
    .from("network_oncall_deliveries")
    .select("employee_id, send_outcome, level, attempt_token")
    .eq("company_id", companyId)
    .eq("alarm_id", alarmId)
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({
    employeeId: row.employee_id,
    level: row.level,
    sendOutcome: row.send_outcome,
    attemptToken: row.attempt_token ?? null,
  }))
}

async function closeUncertainDispatching(
  client: SupabaseClient,
  alarm: AlarmRef,
  level: number,
  employeeIds: readonly string[],
  now: string
) {
  for (const employeeId of employeeIds) {
    const { data: beforeRows, error: beforeError } = await client
      .from("network_oncall_deliveries")
      .select("employee_id, attempt_token, level")
      .eq("company_id", alarm.companyId)
      .eq("alarm_id", alarm.id)
      .eq("employee_id", employeeId)
      .eq("level", level)
      .eq("send_outcome", "dispatching")
      .limit(1)
    if (beforeError) throw new Error(beforeError.message)
    const before = beforeRows?.[0]
    if (!before) continue

    const { data, error } = await client
      .from("network_oncall_deliveries")
      .update({
        send_outcome: "uncertain",
        error_code: ONCALL_DISPATCH_INTERRUPTED,
        attempted_at: now,
        sent_at: null,
        // Conservar attempt_token para auditoría; no se reutiliza como idempotencia FCM.
      })
      .eq("company_id", alarm.companyId)
      .eq("alarm_id", alarm.id)
      .eq("employee_id", employeeId)
      .eq("level", level)
      .eq("send_outcome", "dispatching")
      .select("employee_id")
    if (error) throw new Error(error.message)
    if ((data ?? []).length === 0) continue
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      employeeId,
      eventType: "notification_uncertain",
      detail: {
        level: before.level ?? level,
        errorCode: ONCALL_DISPATCH_INTERRUPTED,
        reason: "dispatch_interrupted_before_result",
        attemptToken: before.attempt_token,
        at: now,
      },
    })
  }
}

async function rollbackDispatchingBeforeSend(
  client: SupabaseClient,
  alarm: AlarmRef,
  fence: string,
  reason: string
) {
  const { data, error } = await client
    .from("network_oncall_deliveries")
    .update({
      send_outcome: "reserved",
      attempt_token: null,
      error_code: null,
      attempted_at: null,
      sent_at: null,
    })
    .eq("company_id", alarm.companyId)
    .eq("alarm_id", alarm.id)
    .eq("send_outcome", "dispatching")
    .eq("attempt_token", fence)
    .select("employee_id")
  if (error) throw new Error(error.message)
  for (const row of data ?? []) {
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      employeeId: row.employee_id,
      eventType: "dispatch_rolled_back",
      detail: { reason },
    })
  }
}

async function stopDispatchingWithoutSend(
  client: SupabaseClient,
  alarm: AlarmRef,
  fence: string,
  now: string
) {
  const { data, error } = await client
    .from("network_oncall_deliveries")
    .update({
      send_outcome: "not_attempted",
      error_code: ONCALL_ESCALATION_STOPPED,
      attempted_at: null,
      sent_at: null,
      attempt_token: null,
    })
    .eq("company_id", alarm.companyId)
    .eq("alarm_id", alarm.id)
    .eq("send_outcome", "dispatching")
    .eq("attempt_token", fence)
    .select("employee_id")
  if (error) throw new Error(error.message)
  for (const row of data ?? []) {
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      employeeId: row.employee_id,
      eventType: "notification_not_attempted",
      detail: { errorCode: ONCALL_ESCALATION_STOPPED, at: now },
    })
  }
}

async function scheduleNextLevel(
  client: SupabaseClient,
  alarm: AlarmRef,
  route: RouteRow,
  level: number,
  fence: string,
  now: string
) {
  const next = parseWaves(route.waves).find((item) => item.level > level) ?? null
  const due = next
    ? new Date(new Date(now).getTime() + route.escalation_minutes * 60 * 1000).toISOString()
    : null
  const { data, error } = await client
    .from("network_oncall_alarm_routes")
    .update({
      status: next ? "active" : "exhausted",
      next_level: next?.level ?? null,
      next_due_at: due,
      claim_token: null,
      claimed_at: null,
    })
    .eq("alarm_id", alarm.id)
    .eq("company_id", alarm.companyId)
    .eq("claim_token", fence)
    .eq("status", "active")
    .select("alarm_id")
  if (error) throw new Error(error.message)
  if ((data ?? []).length === 0) return false
  if (next) {
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      eventType: "escalation_scheduled",
      detail: { level: next.level, dueAt: due },
    })
  }
  return true
}

async function finalizeWave(
  client: SupabaseClient,
  alarm: AlarmRef,
  route: RouteRow,
  level: number,
  deps: { resolveMessenger?: () => AlarmPushMessenger | null; now: string }
): Promise<NetworkAlarmPushSendResult> {
  const fence = route.claim_token
  if (!fence) return emptyResult("already_notified")

  const owned = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
  if (!owned) return emptyResult("already_notified")

  if (await alarmIsResolved(client, alarm.companyId, alarm.id)) {
    await stopRoute(client, alarm.companyId, alarm.id)
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      eventType: "escalation_cancelled",
      detail: { reason: "alarm_resolved", level },
    })
    return emptyResult("already_notified")
  }

  const wave = parseWaves(owned.waves).find((item) => item.level === level)
  if (!wave) {
    await client
      .from("network_oncall_alarm_routes")
      .update({
        status: "exhausted",
        next_level: null,
        next_due_at: null,
        claim_token: null,
        claimed_at: null,
      })
      .eq("alarm_id", alarm.id)
      .eq("company_id", alarm.companyId)
      .eq("claim_token", fence)
      .eq("status", "active")
    return emptyResult("no_recipients")
  }

  const employeeIds =
    wave.kind === "administrators"
      ? await listNetworkAdministratorIds(client, alarm.companyId)
      : wave.employeeIds
  const recipientRole = wave.kind === "administrators" ? "administrator" : "duty"

  const existing = await listDeliverySnapshots(client, alarm.companyId, alarm.id)
  const plan = planWaveDeliveryActions({
    level,
    employeeIds,
    existing,
    fence,
  })

  await closeUncertainDispatching(
    client,
    alarm,
    level,
    plan.uncertainDispatching,
    deps.now
  )

  for (const employeeId of plan.missing) {
    const { error } = await client.from("network_oncall_deliveries").insert({
      company_id: alarm.companyId,
      alarm_id: alarm.id,
      employee_id: employeeId,
      level,
      recipient_role: recipientRole,
      send_outcome: "reserved",
    })
    if (isUniqueViolation(error)) continue
    if (error) throw new Error(error.message)
  }

  const stillOwned = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
  if (!stillOwned) return emptyResult("already_notified")
  if (await alarmIsResolved(client, alarm.companyId, alarm.id)) {
    await stopRoute(client, alarm.companyId, alarm.id)
    return emptyResult("already_notified")
  }

  const afterInsert = await listDeliverySnapshots(client, alarm.companyId, alarm.id)
  const retryPlan = planWaveDeliveryActions({
    level,
    employeeIds,
    existing: afterInsert,
    fence,
  })

  if (retryPlan.recoverableReserved.length > 0) {
    const { data: promoted, error: promoteError } = await client
      .from("network_oncall_deliveries")
      .update({
        send_outcome: "dispatching",
        attempt_token: fence,
        error_code: null,
        attempted_at: deps.now,
        sent_at: null,
      })
      .eq("company_id", alarm.companyId)
      .eq("alarm_id", alarm.id)
      .eq("level", level)
      .eq("send_outcome", "reserved")
      .in("employee_id", retryPlan.recoverableReserved)
      .select("employee_id")
    if (promoteError) throw new Error(promoteError.message)

    const dispatchIds = (promoted ?? []).map((row) => row.employee_id)
    const preSend = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
    if (!preSend) {
      await rollbackDispatchingBeforeSend(client, alarm, fence, "lost_claim")
      return emptyResult("already_notified")
    }
    if (await alarmIsResolved(client, alarm.companyId, alarm.id)) {
      await stopDispatchingWithoutSend(client, alarm, fence, deps.now)
      await stopRoute(client, alarm.companyId, alarm.id)
      return emptyResult("already_notified")
    }

    const tokens =
      dispatchIds.length === 0
        ? []
        : await fetchEnabledPushTokensForEmployees(client, alarm.companyId, dispatchIds)
    const covered = new Set(tokens.map((token) => token.userId))
    const missingDevices = dispatchIds.filter((employeeId) => !covered.has(employeeId))
    if (missingDevices.length > 0) {
      await persistNetworkAlarmNotificationSends(client, {
        companyId: alarm.companyId,
        alarmId: alarm.id,
        mode: "dispatched",
        now: deps.now,
        results: missingDevices.map((employeeId) => ({
          employeeId,
          success: false,
          errorCode: "no_device",
        })),
      })
    }

    const postTokenCheck = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
    if (!postTokenCheck) {
      await rollbackDispatchingBeforeSend(client, alarm, fence, "lost_claim_before_fcm")
      return emptyResult("already_notified")
    }
    if (await alarmIsResolved(client, alarm.companyId, alarm.id)) {
      await stopDispatchingWithoutSend(client, alarm, fence, deps.now)
      await stopRoute(client, alarm.companyId, alarm.id)
      return emptyResult("already_notified")
    }

    const sent = tokens.length
      ? await notifyNetworkAlarmOpened(client, alarm, {
          recipients: tokens,
          resolveMessenger: deps.resolveMessenger,
        })
      : emptyResult(dispatchIds.length === 0 ? "already_notified" : "no_recipients")

    const resultByEmployee = new Map(sent.results.map((result) => [result.userId, result]))
    for (const employeeId of dispatchIds) {
      const push = resultByEmployee.get(employeeId)
      const outcome = missingDevices.includes(employeeId)
        ? "failed"
        : push?.success
          ? "sent"
          : sent.outcome === "firebase_unconfigured" || tokens.length === 0
            ? "not_attempted"
            : "failed"
      const errorCode = missingDevices.includes(employeeId)
        ? "no_device"
        : sanitizeNotificationErrorCode(push?.errorCode)
      const { data: finalized, error: finalizeError } = await client
        .from("network_oncall_deliveries")
        .update({
          send_outcome: outcome,
          error_code: errorCode,
          attempted_at: outcome === "not_attempted" ? null : deps.now,
          sent_at: outcome === "sent" ? deps.now : null,
          attempt_token: null,
        })
        .eq("company_id", alarm.companyId)
        .eq("alarm_id", alarm.id)
        .eq("employee_id", employeeId)
        .eq("send_outcome", "dispatching")
        .eq("attempt_token", fence)
        .select("employee_id")
      if (finalizeError) throw new Error(finalizeError.message)
      if ((finalized ?? []).length === 0) continue

      await writeEvent(client, {
        companyId: alarm.companyId,
        alarmId: alarm.id,
        employeeId,
        eventType:
          outcome === "sent"
            ? "notification_sent"
            : outcome === "failed"
              ? "notification_failed"
              : "notification_not_attempted",
        detail: { level, errorCode },
      })
    }

    const finalOwned = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
    if (!finalOwned) return sent

    const snapshots = await listDeliverySnapshots(client, alarm.companyId, alarm.id)
    if (!waveLevelComplete(level, employeeIds, snapshots)) {
      return sent
    }
    await scheduleNextLevel(client, alarm, finalOwned, level, fence, deps.now)
    return sent
  }

  const snapshots = await listDeliverySnapshots(client, alarm.companyId, alarm.id)
  if (!waveLevelComplete(level, employeeIds, snapshots)) {
    return emptyResult("already_notified")
  }
  const ready = await assertOwnedActive(client, alarm.companyId, alarm.id, fence)
  if (!ready) return emptyResult("already_notified")
  await scheduleNextLevel(client, alarm, ready, level, fence, deps.now)
  return emptyResult("already_notified")
}

export async function distributeNetworkAlarmOnCall(
  client: SupabaseClient,
  alarm: AlarmRef,
  deps: { resolveMessenger?: () => AlarmPushMessenger | null; now?: string } = {}
): Promise<NetworkAlarmPushSendResult> {
  const now = deps.now ?? new Date().toISOString()
  const { data: existing, error: existingError } = await client
    .from("network_oncall_alarm_routes")
    .select("alarm_id")
    .eq("company_id", alarm.companyId)
    .eq("alarm_id", alarm.id)
    .maybeSingle()
  if (existingError) throw new Error(existingError.message)
  if (existing) return emptyResult("already_notified")

  const plan = await loadOnCallPlan(client, alarm.companyId)
  const coverage = resolveOnCallCoverage({
    at: now,
    assignments: plan.assignments,
    overrides: plan.overrides,
  })
  const claimToken = crypto.randomUUID()
  const { error: insertError } = await client.from("network_oncall_alarm_routes").insert({
    alarm_id: alarm.id,
    company_id: alarm.companyId,
    assignment_id: coverage.assignmentId,
    mode: coverage.mode,
    escalation_minutes: coverage.escalationMinutes,
    no_coverage: coverage.noCoverage,
    schedule_conflict: coverage.conflict,
    status: "active",
    waves: coverage.waves as unknown as Json,
    next_level: 0,
    next_due_at: now,
    claim_token: claimToken,
    claimed_at: now,
  })
  if (isUniqueViolation(insertError)) return emptyResult("already_notified")
  if (insertError) throw new Error(insertError.message)

  if (coverage.noCoverage) {
    await writeEvent(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      assignmentId: coverage.assignmentId,
      eventType: coverage.conflict ? "schedule_conflict" : "no_coverage",
      detail: { at: now },
    })
  }

  const route = await readRoute(client, alarm.companyId, alarm.id)
  if (!route || !ownsRouteClaim(route, claimToken)) return emptyResult("already_notified")
  return finalizeWave(client, alarm, route, 0, { ...deps, now })
}

export async function runDueOnCallEscalations(
  client: SupabaseClient,
  now = new Date().toISOString(),
  deps: { resolveMessenger?: () => AlarmPushMessenger | null } = {}
): Promise<{ claimed: number; sent: number }> {
  const cutoff = new Date(new Date(now).getTime() - ONCALL_CLAIM_LEASE_MS).toISOString()
  const token = crypto.randomUUID()

  const { data: fresh, error: freshError } = await client
    .from("network_oncall_alarm_routes")
    .update({ claim_token: token, claimed_at: now })
    .eq("status", "active")
    .lte("next_due_at", now)
    .is("claim_token", null)
    .select(
      "alarm_id, company_id, status, escalation_minutes, waves, next_level, next_due_at, claim_token"
    )
  if (freshError) throw new Error(freshError.message)

  const { data: stale, error: staleError } = await client
    .from("network_oncall_alarm_routes")
    .update({ claim_token: token, claimed_at: now })
    .eq("status", "active")
    .lte("next_due_at", now)
    .not("claim_token", "is", null)
    .lt("claimed_at", cutoff)
    .select(
      "alarm_id, company_id, status, escalation_minutes, waves, next_level, next_due_at, claim_token"
    )
  if (staleError) throw new Error(staleError.message)

  const routes = [...(fresh ?? []), ...(stale ?? [])].filter(
    (route) => route.claim_token === token
  )
  let sent = 0
  for (const route of routes) {
    if (route.next_level == null) continue
    const owned = await assertOwnedActive(client, route.company_id, route.alarm_id, token)
    if (!owned) continue
    const { data: alarm, error } = await client
      .from("network_alarms")
      .select("id, company_id, severity, title, message, status")
      .eq("id", route.alarm_id)
      .eq("company_id", route.company_id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!alarm || alarm.status === "resolved") {
      await stopRoute(client, route.company_id, route.alarm_id)
      continue
    }
    const result = await finalizeWave(
      client,
      {
        id: alarm.id,
        companyId: alarm.company_id,
        severity: alarm.severity,
        title: alarm.title,
        message: alarm.message,
      },
      owned,
      route.next_level,
      { now, resolveMessenger: deps.resolveMessenger }
    )
    sent += result.sent
  }
  return { claimed: routes.length, sent }
}
