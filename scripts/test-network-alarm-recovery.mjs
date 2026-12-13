/**
 * Recovery push when an offline alarm returns online.
 * Firebase is mocked. These tests never send a live FCM message.
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import assert from "node:assert/strict"
import test from "node:test"

import {
  NETWORK_ALARM_AUTO_RESOLVE_NOTE,
} from "../lib/network/alarms/contract.ts"
import { listNetworkAlarmEvents } from "../lib/network/alarms/events.ts"
import {
  applyNetworkAlarmActions,
  resolveNetworkAlarm,
} from "../lib/network/alarms/queries.ts"
import { syncNetworkAlarmsAfterMonitoringTransition } from "../lib/network/alarms/sync.ts"
import { MONITORING_OFFLINE_FAILURE_THRESHOLD } from "../lib/network/monitoring/contract.ts"
import { persistMonitoringSnapshot } from "../lib/network/monitoring/persist-snapshot.ts"
import {
  buildNetworkAlarmRecoveryPushPayload,
  networkAlarmRecoveryMessage,
  networkAlarmRecoveryTitle,
} from "../lib/network/push/payload.ts"
import { notifyNetworkAlarmRecovered } from "../lib/network/push/send-alarm.ts"

const ROOT = resolve(import.meta.dirname, "..")
const COMPANY = "company-abnet"
const OTHER_COMPANY = "company-other"
const AGENT = "agent-1"
const DEVICE = "dev-core"
const JOB = "job-1"
const EMP_A = "emp-a"
const EMP_B = "emp-b"
const EMP_C = "emp-c"
const ALARM_ID = "alarm-recovery-1"
const NOW = "2026-10-05T18:00:00.000Z"

function read(relativePath) {
  return readFileSync(resolve(ROOT, relativePath), "utf8")
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.col]
    if (filter.op === "is") {
      if (filter.val == null) return value == null
      return value === filter.val
    }
    if (filter.op === "neq") return value !== filter.val
    if (filter.op === "in") return Array.isArray(filter.val) && filter.val.includes(value)
    return value === filter.val
  })
}

function createClient(seed = {}, options = {}) {
  const db = {
    network_devices: [
      {
        id: DEVICE,
        company_id: COMPANY,
        agent_id: AGENT,
        management_ip: "10.0.0.1",
        device_type: "core",
        hostname: "core-1",
        deleted_at: null,
      },
    ],
    network_discovery_targets: [
      {
        id: "tgt-1",
        company_id: COMPANY,
        agent_id: AGENT,
        host: "10.0.0.1",
        deleted_at: null,
      },
    ],
    network_device_status: [],
    network_device_status_events: [],
    network_alarms: [],
    network_alarm_events: [],
    network_alarm_notifications: [],
    network_push_tokens: [],
    network_interfaces: [],
    network_interface_status: [],
    ...seed,
  }
  let seq = 1

  function from(table) {
    if (!db[table]) db[table] = []
    const state = {
      type: "select",
      patch: null,
      row: null,
      filters: [],
    }
    const chain = {
      select() {
        return chain
      },
      eq(col, val) {
        state.filters.push({ op: "eq", col, val })
        return chain
      },
      neq(col, val) {
        state.filters.push({ op: "neq", col, val })
        return chain
      },
      is(col, val) {
        state.filters.push({ op: "is", col, val })
        return chain
      },
      in(col, val) {
        state.filters.push({ op: "in", col, val })
        return chain
      },
      order() {
        return chain
      },
      update(patch) {
        state.type = "update"
        state.patch = patch
        state.filters = []
        return chain
      },
      insert(row) {
        state.type = "insert"
        state.row = row
        return chain
      },
      maybeSingle() {
        return execute("maybeSingle")
      },
      then(resolve, reject) {
        return execute("many").then(resolve, reject)
      },
    }

    async function execute(mode) {
      const rows = db[table]
      if (state.type === "select") {
        const found = rows.filter((row) => matches(row, state.filters))
        if (mode === "maybeSingle") return { data: found[0] ?? null, error: null }
        return { data: found, error: null }
      }
      if (state.type === "update") {
        const matched = rows.filter((row) => matches(row, state.filters))
        for (const row of matched) Object.assign(row, state.patch)
        if (mode === "maybeSingle") return { data: matched[0] ?? null, error: null }
        return { data: matched, error: null }
      }
      if (state.type === "insert") {
        if (table === "network_alarm_events" && options.failEventInserts > 0) {
          options.failEventInserts -= 1
          return { data: null, error: { message: "event insert failed" } }
        }
        if (table === "network_device_status") {
          const exists = rows.some(
            (row) => row.device_id === state.row.device_id && row.deleted_at == null
          )
          if (exists) {
            return { data: null, error: { code: "23505", message: "duplicate key" } }
          }
        }
        if (table === "network_alarms") {
          const status = state.row.status
          if (status === "open" || status === "acknowledged") {
            const exists = rows.some(
              (row) =>
                row.device_id === state.row.device_id &&
                row.deleted_at == null &&
                (row.status === "open" || row.status === "acknowledged")
            )
            if (exists) {
              return { data: null, error: { code: "23505", message: "duplicate key" } }
            }
          }
        }
        const inserted = {
          id: state.row.id ?? `row-${seq++}`,
          deleted_at: null,
          ...state.row,
        }
        rows.push(inserted)
        if (mode === "maybeSingle") return { data: inserted, error: null }
        return { data: [inserted], error: null }
      }
      return { data: null, error: null }
    }

    return chain
  }

  return { from, db }
}

function snapshot() {
  return {
    vendor: "mikrotik",
    deviceId: DEVICE,
    targetId: "tgt-1",
    host: "10.0.0.1",
    hostname: "core-1",
    routerosVersion: "7.16",
    uptime: "1d",
    cpuLoad: 1,
    memoryTotal: 1000,
    memoryAvailable: 500,
    temperature: null,
    interfaces: [],
    warnings: [],
  }
}

function persist(client, input) {
  return persistMonitoringSnapshot(client, {
    companyId: COMPANY,
    deviceId: DEVICE,
    snapshot: input.success ? snapshot() : null,
    jobId: JOB,
    ...input,
  })
}

async function bringOffline(client) {
  await persist(client, { success: true })
  await persist(client, { success: false, errorMessage: "fail-1" })
  await persist(client, { success: false, errorMessage: "fail-2" })
  return persist(client, { success: false, errorMessage: "fail-3" })
}

function activeAlarms(client) {
  return client.db.network_alarms.filter(
    (row) =>
      row.deleted_at == null && (row.status === "open" || row.status === "acknowledged")
  )
}

function notification(employeeId, overrides = {}) {
  return {
    id: `notif-${employeeId}`,
    company_id: COMPANY,
    alarm_id: ALARM_ID,
    employee_id: employeeId,
    device_id: null,
    send_outcome: "sent",
    error_code: null,
    attempted_at: NOW,
    sent_at: NOW,
    opened_at: null,
    recovery_send_outcome: null,
    recovery_error_code: null,
    recovery_attempted_at: null,
    recovery_sent_at: null,
    ...overrides,
  }
}

function token(userId, pushToken, overrides = {}) {
  return {
    company_id: COMPANY,
    user_id: userId,
    push_token: pushToken,
    enabled: true,
    deleted_at: null,
    ...overrides,
  }
}

function alarmRecord(overrides = {}) {
  return {
    id: ALARM_ID,
    companyId: COMPANY,
    deviceId: DEVICE,
    severity: "critical",
    status: "open",
    title: "Core offline",
    message: "core-1 (core) pasó a offline.",
    rootAlarmId: null,
    isRoot: true,
    createdAt: NOW,
    seenAt: null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    ...overrides,
  }
}

function recordingMessenger(responses = []) {
  const sentTokens = []
  const payloads = []
  let calls = 0
  return {
    sentTokens,
    payloads,
    get calls() {
      return calls
    },
    messenger: {
      async sendEach(messages) {
        calls += 1
        for (const message of messages) {
          sentTokens.push(message.token)
          payloads.push(message)
        }
        return {
          responses: messages.map((_, index) => responses[index] ?? { success: true }),
        }
      },
    },
  }
}

function failingMessenger() {
  let calls = 0
  return {
    get calls() {
      return calls
    },
    messenger: {
      async sendEach() {
        calls += 1
        throw new Error("FCM unavailable")
      },
    },
  }
}

test("contrato: la recuperación no cambia el umbral ni la selección de la caída", () => {
  const migration = read(
    "supabase/migrations/20270123120000_network_alarm_recovery_notification_audit.sql"
  )
  const status = read("lib/network/monitoring/status.ts")
  const send = read("lib/network/push/send-alarm.ts")
  const queries = read("lib/network/alarms/queries.ts")
  const evaluate = read("lib/network/alarms/evaluate.ts")
  const recoveryStart = send.indexOf("export async function notifyNetworkAlarmRecovered")
  const recovery = send.slice(recoveryStart)

  assert.equal(MONITORING_OFFLINE_FAILURE_THRESHOLD, 3)
  assert.match(status, /MONITORING_OFFLINE_FAILURE_THRESHOLD/)
  assert.match(migration, /recovery_send_outcome/)
  assert.doesNotMatch(migration, /network_device_status/)
  assert.doesNotMatch(migration, /ALTER TABLE public\.network_alarms/)
  assert.doesNotMatch(migration, /network_alarm_events/)
  assert.match(queries, /notifyNetworkAlarmRecovered/)
  assert.match(queries, /NETWORK_ALARM_AUTO_RESOLVE_NOTE/)
  assert.doesNotMatch(queries, /network_push_tokens/)
  assert.doesNotMatch(evaluate, /notifyNetworkAlarm|firebase-admin/)
  assert.match(send.slice(0, recoveryStart), /selectNetworkAlarmPushRecipients/)
  assert.doesNotMatch(recovery, /selectNetworkAlarmPushRecipients/)
  assert.doesNotMatch(recovery, /fetchNetworkAlarmPushCandidates/)
  assert.match(
    migration,
    /recovery_send_outcome IN \('reserved', 'sent', 'failed', 'not_attempted'\)/
  )
  const claimAt = recovery.indexOf("claimNetworkAlarmRecoverySends")
  const dispatchAt = recovery.indexOf("dispatchNetworkAlarmPush")
  assert.ok(claimAt > 0 && claimAt < dispatchAt)
  const persist = read("lib/network/push/persist-notifications.ts")
  assert.match(
    persist,
    /NETWORK_ALARM_NOTIFICATION_OUTCOMES/
  )
})

test("payload: informa recuperación y conserva el tipo de la alarma", () => {
  assert.equal(networkAlarmRecoveryTitle("Core offline"), "Core recuperó conexión")
  assert.equal(
    networkAlarmRecoveryMessage("core-1 (core) pasó a offline."),
    "core-1 (core) recuperó conexión."
  )
  const payload = buildNetworkAlarmRecoveryPushPayload(alarmRecord())
  assert.equal(payload.type, "network_alarm")
  assert.equal(payload.alarmId, ALARM_ID)
  assert.equal(payload.companyId, COMPANY)
  assert.equal(payload.title, "Core recuperó conexión")
  assert.equal(payload.message, "core-1 (core) recuperó conexión.")
  assert.equal("pushToken" in payload, false)
})

test("1: ONLINE → OFFLINE conserva el umbral de tres polls y una sola alarma", async () => {
  const client = createClient()
  await persist(client, { success: true })
  await persist(client, { success: false, errorMessage: "fail-1" })
  assert.equal(activeAlarms(client).length, 0)
  await persist(client, { success: false, errorMessage: "fail-2" })
  assert.equal(activeAlarms(client).length, 0)
  await persist(client, { success: false, errorMessage: "fail-3" })
  assert.equal(activeAlarms(client).length, 1)
  assert.equal(client.db.network_alarms[0].title, "Core offline")
  assert.match(client.db.network_alarms[0].message, /pasó a offline/)
  await persist(client, { success: false, errorMessage: "fail-4" })
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(activeAlarms(client).length, 1)
})

test("2-6: OFFLINE → ONLINE resuelve, notifica una vez y registra el historial", async () => {
  const client = createClient()
  await bringOffline(client)
  const alarm = client.db.network_alarms[0]
  client.db.network_alarm_notifications.push(
    notification(EMP_A, { alarm_id: alarm.id, send_outcome: "sent" }),
    notification(EMP_B, {
      alarm_id: alarm.id,
      send_outcome: "failed",
      error_code: "messaging/internal-error",
      sent_at: null,
    })
  )

  const recovered = await persist(client, { success: true })
  assert.equal(recovered.previousStatus, "offline")
  assert.equal(recovered.status, "online")
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(alarm.status, "resolved")
  assert.equal(alarm.resolved_by, null)
  assert.equal(alarm.resolution_note, NETWORK_ALARM_AUTO_RESOLVE_NOTE)
  assert.match(alarm.message, /pasó a offline/)

  const events = await listNetworkAlarmEvents(client, COMPANY, alarm.id)
  const resolved = events?.filter((event) => event.eventType === "resolved") ?? []
  assert.equal(resolved.length, 1)
  assert.equal(resolved[0].note, NETWORK_ALARM_AUTO_RESOLVE_NOTE)
  assert.equal(resolved[0].userId, null)

  for (const row of client.db.network_alarm_notifications) {
    assert.equal(row.recovery_send_outcome, "failed")
    assert.equal(row.recovery_error_code, "no_device")
    assert.equal(row.recovery_sent_at, null)
    assert.ok(row.recovery_attempted_at)
  }
  assert.equal(client.db.network_alarm_notifications[0].send_outcome, "sent")
  assert.equal(client.db.network_alarm_notifications[0].sent_at, NOW)
  assert.equal(client.db.network_alarm_notifications[1].send_outcome, "failed")

  const afterFirst = JSON.stringify(client.db.network_alarm_notifications)
  const eventsAfterFirst = events?.length
  await persist(client, { success: true })
  await syncNetworkAlarmsAfterMonitoringTransition(client, {
    companyId: COMPANY,
    deviceId: DEVICE,
    previousStatus: "offline",
    nextStatus: "online",
    occurredAt: "2026-10-05T18:05:00.000Z",
  })
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(activeAlarms(client).length, 0)
  assert.equal(JSON.stringify(client.db.network_alarm_notifications), afterFirst)
  const eventsAgain = await listNetworkAlarmEvents(client, COMPANY, alarm.id)
  assert.equal(eventsAgain?.length, eventsAfterFirst)

  await bringOffline(client)
  assert.equal(client.db.network_alarms.length, 2)
  assert.equal(client.db.network_alarms[1].status, "open")
  assert.match(client.db.network_alarms[1].message, /pasó a offline/)
  assert.equal(client.db.network_alarm_notifications.length, 2)
})

test("3: la recuperación llega solo a los usuarios de la caída", async () => {
  const client = createClient({
    network_alarms: [
      {
        id: ALARM_ID,
        company_id: COMPANY,
        device_id: DEVICE,
        severity: "critical",
        status: "open",
        title: "Core offline",
        message: "core-1 (core) pasó a offline.",
        root_alarm_id: null,
        is_root: true,
        created_at: NOW,
        deleted_at: null,
        seen_at: null,
        acknowledged_at: null,
        acknowledged_by: null,
        resolved_at: null,
        resolved_by: null,
        resolution_note: null,
      },
    ],
    network_alarm_notifications: [
      notification(EMP_A),
      notification(EMP_B, { send_outcome: "not_attempted", attempted_at: null, sent_at: null }),
    ],
    network_push_tokens: [
      token(EMP_A, "tok-a2"),
      token(EMP_A, "tok-a1"),
      token(EMP_A, "tok-a-disabled", { enabled: false }),
      token(EMP_A, "tok-a-deleted", { deleted_at: NOW }),
      token(EMP_A, "tok-a-other-company", { company_id: OTHER_COMPANY }),
      token(EMP_B, "tok-b"),
      token(EMP_C, "tok-c-new-operator"),
    ],
  })
  const rec = recordingMessenger()
  await applyNetworkAlarmActions(
    client,
    [
      {
        type: "resolve",
        alarmId: ALARM_ID,
        resolvedAt: "2026-10-05T18:10:00.000Z",
        resolvedBy: null,
        resolutionNote: NETWORK_ALARM_AUTO_RESOLVE_NOTE,
      },
    ],
    undefined,
    (nextClient, alarm) =>
      notifyNetworkAlarmRecovered(nextClient, alarm, {
        resolveMessenger: () => rec.messenger,
      })
  )

  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(client.db.network_alarms[0].status, "resolved")
  assert.deepEqual(rec.sentTokens, ["tok-a1", "tok-a2", "tok-b"])
  assert.equal(rec.payloads[0].notification.title, "Core recuperó conexión")
  assert.equal(rec.payloads[0].notification.body, "core-1 (core) recuperó conexión.")
  assert.equal(rec.payloads[0].data.type, "network_alarm")
  assert.equal(rec.payloads[0].data.alarmId, ALARM_ID)
  assert.equal(client.db.network_alarm_notifications.length, 2)
  assert.equal(
    client.db.network_alarm_notifications.every((row) => row.recovery_send_outcome === "sent"),
    true
  )
  assert.equal(client.db.network_alarm_notifications[0].send_outcome, "sent")
  assert.equal(client.db.network_alarm_notifications[1].send_outcome, "not_attempted")
  assert.equal(client.db.network_alarm_notifications[1].sent_at, null)

  const events = await listNetworkAlarmEvents(client, COMPANY, ALARM_ID)
  assert.equal(events?.some((event) => event.eventType === "resolved"), true)

  const again = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => rec.messenger,
  })
  assert.equal(again.outcome, "already_notified")
  assert.equal(rec.calls, 1)
  assert.deepEqual(rec.sentTokens, ["tok-a1", "tok-a2", "tok-b"])

  await applyNetworkAlarmActions(
    client,
    [
      {
        type: "resolve",
        alarmId: ALARM_ID,
        resolvedAt: "2026-10-05T18:11:00.000Z",
        resolvedBy: null,
        resolutionNote: NETWORK_ALARM_AUTO_RESOLVE_NOTE,
      },
    ],
    undefined,
    (nextClient, alarm) =>
      notifyNetworkAlarmRecovered(nextClient, alarm, {
        resolveMessenger: () => rec.messenger,
      })
  )
  assert.equal(rec.calls, 1)
  assert.equal(client.db.network_alarms.length, 1)
})

test("4: un token fallido no impide al resto y no pisa la caída", async () => {
  const client = createClient({
    network_alarm_notifications: [notification(EMP_A), notification(EMP_B)],
    network_push_tokens: [token(EMP_A, "tok-a"), token(EMP_B, "tok-b")],
  })
  const rec = recordingMessenger([
    { success: false, errorCode: "messaging/internal-error" },
    { success: true },
  ])
  const result = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => rec.messenger,
  })
  assert.equal(result.outcome, "sent")
  assert.equal(result.sent, 1)
  assert.equal(result.failed, 1)
  const byEmployee = Object.fromEntries(
    client.db.network_alarm_notifications.map((row) => [row.employee_id, row])
  )
  assert.equal(byEmployee[EMP_A].recovery_send_outcome, "failed")
  assert.equal(byEmployee[EMP_A].recovery_error_code, "messaging/internal-error")
  assert.equal(byEmployee[EMP_A].recovery_sent_at, null)
  assert.equal(byEmployee[EMP_A].send_outcome, "sent")
  assert.equal(byEmployee[EMP_B].recovery_send_outcome, "sent")
  assert.equal(byEmployee[EMP_B].recovery_error_code, null)
  assert.ok(byEmployee[EMP_B].recovery_sent_at)
})

test("5: fallo global de FCM queda registrado y el reintento no reenvía", async () => {
  const client = createClient({
    network_alarms: [
      {
        id: ALARM_ID,
        company_id: COMPANY,
        device_id: DEVICE,
        severity: "critical",
        status: "acknowledged",
        title: "Core offline",
        message: "core-1 (core) pasó a offline.",
        root_alarm_id: null,
        is_root: true,
        created_at: NOW,
        deleted_at: null,
      },
    ],
    network_alarm_notifications: [notification(EMP_A)],
    network_push_tokens: [token(EMP_A, "tok-a")],
  })
  const fcm = failingMessenger()
  await applyNetworkAlarmActions(
    client,
    [
      {
        type: "resolve",
        alarmId: ALARM_ID,
        resolvedAt: "2026-10-05T18:12:00.000Z",
        resolvedBy: null,
        resolutionNote: NETWORK_ALARM_AUTO_RESOLVE_NOTE,
      },
    ],
    undefined,
    (nextClient, alarm) =>
      notifyNetworkAlarmRecovered(nextClient, alarm, {
        resolveMessenger: () => fcm.messenger,
      })
  )
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(client.db.network_alarms[0].status, "resolved")
  assert.equal(fcm.calls, 1)
  assert.equal(
    client.db.network_alarm_notifications[0].recovery_send_outcome,
    "failed"
  )
  assert.equal(
    client.db.network_alarm_notifications[0].recovery_error_code,
    "firebase_unavailable"
  )
  assert.equal(client.db.network_alarm_notifications[0].send_outcome, "sent")
  assert.equal(client.db.network_alarm_notifications[0].error_code, null)
  assert.equal(client.db.network_alarm_notifications[0].attempted_at, NOW)
  assert.equal(client.db.network_alarm_notifications[0].sent_at, NOW)
  assert.equal(client.db.network_alarms[0].message, "core-1 (core) pasó a offline.")

  const retry = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => fcm.messenger,
  })
  assert.equal(retry.outcome, "already_notified")
  assert.equal(fcm.calls, 1)
  const events = await listNetworkAlarmEvents(client, COMPANY, ALARM_ID)
  assert.equal(events?.filter((event) => event.eventType === "resolved").length, 1)
})

test("6: Firebase no configurado no intenta enviar y el reintento tampoco", async () => {
  const client = createClient({
    network_alarm_notifications: [notification(EMP_A), notification(EMP_B)],
    network_push_tokens: [token(EMP_A, "tok-a")],
  })
  let calls = 0
  const first = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => {
      calls += 1
      return null
    },
  })
  assert.equal(first.outcome, "firebase_unconfigured")
  assert.equal(first.attempted, false)
  assert.equal(calls, 1)
  const byEmployee = Object.fromEntries(
    client.db.network_alarm_notifications.map((row) => [row.employee_id, row])
  )
  assert.equal(byEmployee[EMP_A].recovery_send_outcome, "not_attempted")
  assert.equal(byEmployee[EMP_A].recovery_attempted_at, null)
  assert.equal(byEmployee[EMP_A].recovery_sent_at, null)
  assert.equal(byEmployee[EMP_B].recovery_send_outcome, "failed")
  assert.equal(byEmployee[EMP_B].recovery_error_code, "no_device")

  const second = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => {
      calls += 1
      return null
    },
  })
  assert.equal(second.outcome, "already_notified")
  assert.equal(calls, 1)
})

test("7: un cierre manual no envía la recuperación", async () => {
  const client = createClient()
  await bringOffline(client)
  const alarm = client.db.network_alarms[0]
  client.db.network_alarm_notifications.push(notification(EMP_A, { alarm_id: alarm.id }))
  client.db.network_push_tokens.push(token(EMP_A, "tok-a"))

  const resolved = await resolveNetworkAlarm(client, {
    companyId: COMPANY,
    alarmId: alarm.id,
    actor: { employeeId: EMP_A, authUserId: "auth-a" },
    resolutionNote: "Cierre manual",
    resolvedAt: "2026-10-05T18:20:00.000Z",
  })
  assert.equal(resolved.ok, true)
  assert.equal(alarm.status, "resolved")
  assert.equal(client.db.network_alarm_notifications[0].recovery_send_outcome, null)

  let calls = 0
  const opened = alarmRecord({ id: "alarm-manual-note" })
  client.db.network_alarms.push({
    id: opened.id,
    company_id: COMPANY,
    device_id: "dev-other",
    severity: "warning",
    status: "open",
    title: opened.title,
    message: opened.message,
    root_alarm_id: null,
    is_root: true,
    created_at: NOW,
    deleted_at: null,
  })
  await applyNetworkAlarmActions(
    client,
    [
      {
        type: "resolve",
        alarmId: opened.id,
        resolvedAt: NOW,
        resolvedBy: EMP_A,
        resolutionNote: "Cierre manual",
      },
    ],
    undefined,
    async () => {
      calls += 1
    }
  )
  assert.equal(calls, 0)
  assert.equal(
    client.db.network_alarms.find((row) => row.id === opened.id).status,
    "resolved"
  )
})

function openAlarmRow(id = ALARM_ID) {
  return {
    id,
    company_id: COMPANY,
    device_id: DEVICE,
    severity: "critical",
    status: "open",
    title: "Core offline",
    message: "core-1 (core) pasó a offline.",
    root_alarm_id: null,
    is_root: true,
    created_at: NOW,
    deleted_at: null,
    seen_at: null,
    acknowledged_at: null,
    acknowledged_by: null,
    resolved_at: null,
    resolved_by: null,
    resolution_note: null,
  }
}

function autoResolveAction(alarmId = ALARM_ID) {
  return {
    type: "resolve",
    alarmId,
    resolvedAt: "2026-10-05T18:30:00.000Z",
    resolvedBy: null,
    resolutionNote: NETWORK_ALARM_AUTO_RESOLVE_NOTE,
  }
}

test("destinatarios: sent, failed y not_attempted entran; otro estado no", async () => {
  const client = createClient({
    network_alarms: [openAlarmRow()],
    network_alarm_notifications: [
      notification(EMP_A, { send_outcome: "sent" }),
      notification(EMP_B, {
        send_outcome: "failed",
        error_code: "messaging/internal-error",
        sent_at: null,
      }),
      notification(EMP_C, {
        send_outcome: "not_attempted",
        attempted_at: null,
        sent_at: null,
      }),
      notification("emp-other", { send_outcome: "queued" }),
    ],
    network_push_tokens: [
      token(EMP_A, "tok-a"),
      token(EMP_B, "tok-b"),
      token(EMP_C, "tok-c"),
      token("emp-other", "tok-other"),
    ],
  })
  const rec = recordingMessenger()
  const result = await notifyNetworkAlarmRecovered(client, alarmRecord(), {
    resolveMessenger: () => rec.messenger,
  })
  assert.equal(result.outcome, "sent")
  assert.equal(result.sent, 3)
  assert.deepEqual(rec.sentTokens, ["tok-a", "tok-b", "tok-c"])
  const byEmployee = Object.fromEntries(
    client.db.network_alarm_notifications.map((row) => [row.employee_id, row])
  )
  assert.equal(byEmployee[EMP_A].send_outcome, "sent")
  assert.equal(byEmployee[EMP_A].sent_at, NOW)
  assert.equal(byEmployee[EMP_A].recovery_send_outcome, "sent")
  assert.equal(byEmployee[EMP_B].send_outcome, "failed")
  assert.equal(byEmployee[EMP_B].error_code, "messaging/internal-error")
  assert.equal(byEmployee[EMP_B].sent_at, null)
  assert.equal(byEmployee[EMP_B].recovery_send_outcome, "sent")
  assert.equal(byEmployee[EMP_C].send_outcome, "not_attempted")
  assert.equal(byEmployee[EMP_C].attempted_at, null)
  assert.equal(byEmployee[EMP_C].recovery_send_outcome, "sent")
  assert.equal(byEmployee["emp-other"].send_outcome, "queued")
  assert.equal(byEmployee["emp-other"].recovery_send_outcome, null)
  assert.equal(client.db.network_alarms.length, 1)
})

test("concurrencia: dos pushes simultáneos se reservan una sola vez", async () => {
  const client = createClient({
    network_alarm_notifications: [notification(EMP_A), notification(EMP_B)],
    network_push_tokens: [token(EMP_A, "tok-a"), token(EMP_B, "tok-b")],
  })
  let calls = 0
  const messenger = {
    async sendEach(messages) {
      calls += 1
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
      return { responses: messages.map(() => ({ success: true })) }
    },
  }
  const [first, second] = await Promise.all([
    notifyNetworkAlarmRecovered(client, alarmRecord(), {
      resolveMessenger: () => messenger,
    }),
    notifyNetworkAlarmRecovered(client, alarmRecord(), {
      resolveMessenger: () => messenger,
    }),
  ])
  assert.deepEqual([first.outcome, second.outcome].sort(), ["already_notified", "sent"])
  assert.equal(calls, 1)
  assert.equal(
    client.db.network_alarm_notifications.every((row) => row.send_outcome === "sent"),
    true
  )
  assert.equal(
    client.db.network_alarm_notifications.every(
      (row) => row.recovery_send_outcome === "sent"
    ),
    true
  )
  assert.equal(client.db.network_alarms.length, 0)
})

test("concurrencia: dos resoluciones de la misma alarma notifican una vez", async () => {
  const client = createClient({
    network_alarms: [openAlarmRow()],
    network_alarm_notifications: [notification(EMP_A)],
    network_push_tokens: [token(EMP_A, "tok-a")],
  })
  let calls = 0
  const messenger = {
    async sendEach(messages) {
      calls += 1
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 30))
      return { responses: messages.map(() => ({ success: true })) }
    },
  }
  const notify = (nextClient, alarm) =>
    notifyNetworkAlarmRecovered(nextClient, alarm, {
      resolveMessenger: () => messenger,
    })
  await Promise.all([
    applyNetworkAlarmActions(client, [autoResolveAction()], undefined, notify),
    applyNetworkAlarmActions(client, [autoResolveAction()], undefined, notify),
  ])
  assert.equal(calls, 1)
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(client.db.network_alarms[0].status, "resolved")
  assert.equal(client.db.network_alarms[0].message, "core-1 (core) pasó a offline.")
  assert.equal(client.db.network_alarm_notifications[0].send_outcome, "sent")
  assert.equal(client.db.network_alarm_notifications[0].sent_at, NOW)
  assert.equal(client.db.network_alarm_notifications[0].recovery_send_outcome, "sent")
  const events = await listNetworkAlarmEvents(client, COMPANY, ALARM_ID)
  assert.equal(events?.filter((event) => event.eventType === "resolved").length, 1)
})

test("fallo al registrar resolved: no envía y conserva la auditoría de caída", async () => {
  const options = { failEventInserts: 1 }
  const client = createClient(
    {
      network_alarms: [openAlarmRow()],
      network_alarm_notifications: [notification(EMP_A)],
      network_push_tokens: [token(EMP_A, "tok-a")],
    },
    options
  )
  let calls = 0
  await assert.rejects(
    () =>
      applyNetworkAlarmActions(
        client,
        [autoResolveAction()],
        undefined,
        async () => {
          calls += 1
        }
      ),
    /event insert failed/
  )
  assert.equal(calls, 0)
  assert.equal(client.db.network_alarms.length, 1)
  assert.equal(client.db.network_alarms[0].status, "resolved")
  assert.equal(client.db.network_alarms[0].message, "core-1 (core) pasó a offline.")
  assert.equal(client.db.network_alarm_events.length, 0)
  assert.equal(client.db.network_alarm_notifications[0].send_outcome, "sent")
  assert.equal(client.db.network_alarm_notifications[0].error_code, null)
  assert.equal(client.db.network_alarm_notifications[0].attempted_at, NOW)
  assert.equal(client.db.network_alarm_notifications[0].sent_at, NOW)
  assert.equal(client.db.network_alarm_notifications[0].recovery_send_outcome, null)
})
