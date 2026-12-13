/**
 * Guardias: confiabilidad de despacho, fencing y recuperación.
 * Escenarios obligatorios 1–11 + cobertura de concurrencia previa.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import { confirmOnCallReception } from "../lib/network/oncall/confirm.ts"
import {
  ONCALL_DISPATCH_INTERRUPTED,
  isConfirmableDeliveryOutcome,
  isTerminalDeliveryOutcome,
  ownsRouteClaim,
  planWaveDeliveryActions,
  waveLevelComplete,
} from "../lib/network/oncall/dispatch-guard.ts"
import {
  distributeNetworkAlarmOnCall,
  runDueOnCallEscalations,
  stopOnCallEscalation,
} from "../lib/network/oncall/distribute.ts"
import { notifyNetworkAlarmRecovered } from "../lib/network/push/send-alarm.ts"

const root = resolve(import.meta.dirname, "..")
const COMPANY = "company-a"
const ALARM = "alarm-1"
const NOW = "2026-01-05T10:00:00.000Z"
const LATER = "2026-01-05T10:06:00.000Z"

function read(path) {
  return readFileSync(resolve(root, path), "utf8")
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.col]
    if (filter.op === "eq") return value === filter.val
    if (filter.op === "neq") return value !== filter.val
    if (filter.op === "is") {
      if (filter.val == null) return value == null
      return value === filter.val
    }
    if (filter.op === "in") return Array.isArray(filter.val) && filter.val.includes(value)
    if (filter.op === "lte") return value <= filter.val
    if (filter.op === "lt") return value < filter.val
    if (filter.op === "not_is") {
      if (filter.val == null) return value != null
      return value !== filter.val
    }
    return true
  })
}

function createClient(seed = {}) {
  const db = {
    network_alarms: [],
    network_oncall_alarm_routes: [],
    network_oncall_deliveries: [],
    network_oncall_events: [],
    network_oncall_assignments: [],
    network_oncall_participants: [],
    network_oncall_overrides: [],
    network_oncall_staff: [],
    network_alarm_notifications: [],
    network_push_tokens: [],
    employees: [],
    company_roles: [],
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
      inFilters: [],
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
      lte(col, val) {
        state.filters.push({ op: "lte", col, val })
        return chain
      },
      lt(col, val) {
        state.filters.push({ op: "lt", col, val })
        return chain
      },
      not(col, op, val) {
        if (op === "is") state.filters.push({ op: "not_is", col, val })
        return chain
      },
      order() {
        return chain
      },
      limit() {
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
      delete() {
        state.type = "delete"
        state.filters = []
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
      if (state.type === "delete") {
        const keep = []
        const removed = []
        for (const row of rows) {
          if (matches(row, state.filters)) removed.push(row)
          else keep.push(row)
        }
        db[table] = keep
        return { data: removed, error: null }
      }
      if (state.type === "insert") {
        const rowsToInsert = Array.isArray(state.row) ? state.row : [state.row]
        const inserted = []
        for (const item of rowsToInsert) {
          if (table === "network_oncall_alarm_routes") {
            if (rows.some((row) => row.alarm_id === item.alarm_id)) {
              return { data: null, error: { code: "23505", message: "duplicate key" } }
            }
          }
          if (table === "network_oncall_deliveries") {
            if (
              rows.some(
                (row) => row.alarm_id === item.alarm_id && row.employee_id === item.employee_id
              )
            ) {
              return { data: null, error: { code: "23505", message: "duplicate key" } }
            }
          }
          const row = { id: item.id ?? `row-${seq++}`, ...item }
          rows.push(row)
          inserted.push(row)
        }
        if (mode === "maybeSingle") return { data: inserted[0] ?? null, error: null }
        return { data: inserted, error: null }
      }
      return { data: null, error: null }
    }

    return chain
  }

  return { from, db }
}

function baseSeed(overrides = {}) {
  return {
    network_alarms: [
      {
        id: ALARM,
        company_id: COMPANY,
        status: "open",
        severity: "critical",
        title: "Core offline",
        message: "core pasó a offline.",
        deleted_at: null,
      },
    ],
    network_push_tokens: [
      {
        company_id: COMPANY,
        user_id: "ana",
        push_token: "tok-ana",
        enabled: true,
        deleted_at: null,
      },
      {
        company_id: COMPANY,
        user_id: "leo",
        push_token: "tok-leo",
        enabled: true,
        deleted_at: null,
      },
      {
        company_id: COMPANY,
        user_id: "admin",
        push_token: "tok-admin",
        enabled: true,
        deleted_at: null,
      },
    ],
    employees: [
      {
        id: "ana",
        company_id: COMPANY,
        system_role: "operario",
        role_id: null,
        deleted_at: null,
        employment_status: "active",
      },
      {
        id: "leo",
        company_id: COMPANY,
        system_role: "operario",
        role_id: null,
        deleted_at: null,
        employment_status: "active",
      },
      {
        id: "admin",
        company_id: COMPANY,
        system_role: "administrador",
        role_id: null,
        deleted_at: null,
        employment_status: "active",
      },
    ],
    network_oncall_staff: [
      {
        company_id: COMPANY,
        employee_id: "ana",
        enabled: true,
        can_primary: true,
        can_secondary: true,
      },
      {
        company_id: COMPANY,
        employee_id: "leo",
        enabled: true,
        can_primary: true,
        can_secondary: true,
      },
    ],
    network_oncall_assignments: [
      {
        id: "asg-1",
        company_id: COMPANY,
        mode: "primary_secondary",
        recurrence: "once",
        starts_at: "2026-01-01T00:00:00.000Z",
        ends_at: "2026-12-31T00:00:00.000Z",
        weekdays: [],
        coverage_start_minute: null,
        coverage_end_minute: null,
        time_zone: "UTC",
        escalation_minutes: 5,
        status: "active",
      },
    ],
    network_oncall_participants: [
      {
        company_id: COMPANY,
        assignment_id: "asg-1",
        employee_id: "ana",
        role: "primary",
      },
      {
        company_id: COMPANY,
        assignment_id: "asg-1",
        employee_id: "leo",
        role: "secondary",
      },
    ],
    ...overrides,
  }
}

function recordingMessenger(options = {}) {
  const sentTokens = []
  return {
    sentTokens,
    messenger: {
      async sendEach(messages) {
        if (options.throwOnSend) throw new Error("fcm down")
        if (typeof options.beforeSend === "function") await options.beforeSend(messages)
        for (const message of messages) sentTokens.push(message.token)
        const failAll = Boolean(options.failAll)
        return {
          responses: messages.map(() =>
            failAll
              ? { success: false, errorCode: "messaging/internal-error" }
              : { success: true, errorCode: null }
          ),
        }
      },
    },
  }
}

function activeRoute(overrides = {}) {
  return {
    alarm_id: ALARM,
    company_id: COMPANY,
    assignment_id: "asg-1",
    mode: "primary_secondary",
    escalation_minutes: 5,
    no_coverage: false,
    schedule_conflict: false,
    status: "active",
    waves: [
      { level: 0, kind: "duty", employeeIds: ["ana"] },
      { level: 1, kind: "duty", employeeIds: ["leo"] },
      { level: 2, kind: "administrators", employeeIds: [] },
    ],
    next_level: 0,
    next_due_at: NOW,
    claim_token: null,
    claimed_at: null,
    ...overrides,
  }
}

test("plan: reserved recuperable; dispatching/uncertain no reenvío", () => {
  const plan = planWaveDeliveryActions({
    level: 0,
    employeeIds: ["ana", "leo", "mia", "sam"],
    fence: "fence-b",
    existing: [
      { employeeId: "ana", level: 0, sendOutcome: "reserved", attemptToken: null },
      {
        employeeId: "leo",
        level: 0,
        sendOutcome: "dispatching",
        attemptToken: "fence-a",
      },
      {
        employeeId: "sam",
        level: 0,
        sendOutcome: "uncertain",
        attemptToken: "fence-a",
      },
    ],
  })
  assert.deepEqual(plan.recoverableReserved, ["ana"])
  assert.deepEqual(plan.uncertainDispatching, ["leo"])
  assert.deepEqual(plan.missing, ["mia"])
  assert.deepEqual(plan.alreadyTerminal, ["sam"])
  assert.equal(isTerminalDeliveryOutcome("uncertain"), true)
  assert.equal(isConfirmableDeliveryOutcome("uncertain"), false)
  assert.equal(isConfirmableDeliveryOutcome("sent"), true)
  assert.equal(
    waveLevelComplete(0, ["ana", "leo"], [
      { employeeId: "ana", level: 0, sendOutcome: "uncertain", attemptToken: "t" },
      { employeeId: "leo", level: 0, sendOutcome: "failed", attemptToken: null },
    ]),
    true
  )
})

test("1. reserva abandonada antes de dispatching: recuperación segura", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute()],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "reserved",
          attempt_token: null,
        },
      ],
    })
  )
  const rec = recordingMessenger()
  const result = await runDueOnCallEscalations(client, NOW, {
    resolveMessenger: () => rec.messenger,
  })
  assert.equal(result.claimed, 1)
  assert.deepEqual(rec.sentTokens, ["tok-ana"])
  assert.equal(client.db.network_oncall_deliveries[0].send_outcome, "sent")
  assert.equal(client.db.network_oncall_alarm_routes[0].next_level, 1)
})

test("2. interrupción después de dispatching y antes de Firebase: uncertain sin reenvío", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute()],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "dispatching",
          attempt_token: "old-fence",
        },
      ],
    })
  )
  const rec = recordingMessenger()
  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  assert.deepEqual(rec.sentTokens, [])
  const delivery = client.db.network_oncall_deliveries[0]
  assert.equal(delivery.send_outcome, "uncertain")
  assert.equal(delivery.error_code, ONCALL_DISPATCH_INTERRUPTED)
  assert.equal(delivery.attempt_token, "old-fence")
  assert.equal(delivery.sent_at, null)
  const uncertainEvent = client.db.network_oncall_events.find(
    (row) => row.event_type === "notification_uncertain"
  )
  assert.ok(uncertainEvent)
  assert.equal(uncertainEvent.detail.attemptToken, "old-fence")
  assert.equal(uncertainEvent.detail.level, 0)
  assert.equal(client.db.network_oncall_alarm_routes[0].next_level, 1)
})

test("3. interrupción después de aceptación Firebase: uncertain sin reenvío automático", async () => {
  // Desde PostgreSQL no se puede distinguir de (2): ambos quedan en dispatching.
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute()],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "dispatching",
          attempt_token: "accepted-but-unfinalized",
        },
      ],
      network_alarm_notifications: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          send_outcome: "sent",
          recovery_send_outcome: null,
        },
      ],
    })
  )
  const rec = recordingMessenger()
  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  assert.deepEqual(rec.sentTokens, [])
  assert.equal(client.db.network_oncall_deliveries[0].send_outcome, "uncertain")
  assert.notEqual(client.db.network_oncall_deliveries[0].send_outcome, "sent")
  assert.equal(client.db.network_oncall_alarm_routes[0].next_level, 1)
})

test("4. error explícito de Firebase: estado failed", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute()],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "reserved",
          attempt_token: null,
        },
      ],
    })
  )
  const rec = recordingMessenger({ failAll: true })
  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  assert.equal(client.db.network_oncall_deliveries[0].send_outcome, "failed")
  assert.notEqual(client.db.network_oncall_deliveries[0].send_outcome, "uncertain")
  assert.ok(client.db.network_oncall_deliveries[0].error_code)
})

test("5. entrega incierta no se interpreta como confirmada", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [
        activeRoute({
          next_level: 1,
          next_due_at: LATER,
          claim_token: null,
        }),
      ],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "uncertain",
          error_code: ONCALL_DISPATCH_INTERRUPTED,
          attempt_token: "old-fence",
          confirmed_at: null,
        },
      ],
    })
  )
  const result = await confirmOnCallReception(client, {
    companyId: COMPANY,
    employeeId: "ana",
    alarmId: ALARM,
    confirmedAt: NOW,
  })
  assert.equal(result, null)
  assert.equal(client.db.network_oncall_deliveries[0].confirmed_at, null)
  assert.equal(client.db.network_oncall_alarm_routes[0].status, "active")
})

test("6. entrega incierta no bloquea indefinidamente el escalamiento", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute()],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "dispatching",
          attempt_token: "old-fence",
        },
      ],
    })
  )
  const rec = recordingMessenger()
  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  assert.equal(client.db.network_oncall_deliveries[0].send_outcome, "uncertain")
  assert.equal(client.db.network_oncall_alarm_routes[0].next_level, 1)
  assert.equal(client.db.network_oncall_alarm_routes[0].status, "active")
  assert.ok(client.db.network_oncall_alarm_routes[0].next_due_at)

  await runDueOnCallEscalations(client, LATER, { resolveMessenger: () => rec.messenger })
  assert.ok(rec.sentTokens.includes("tok-leo"))
  assert.equal(
    client.db.network_oncall_deliveries.some(
      (row) => row.employee_id === "leo" && row.send_outcome === "sent"
    ),
    true
  )
})

test("7. se respetan los plazos configurados para avanzar de nivel", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [activeRoute({ escalation_minutes: 5 })],
    })
  )
  const rec = recordingMessenger()
  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  const due = client.db.network_oncall_alarm_routes[0].next_due_at
  assert.equal(due, "2026-01-05T10:05:00.000Z")
  assert.equal(client.db.network_oncall_alarm_routes[0].next_level, 1)

  const early = recordingMessenger()
  await runDueOnCallEscalations(client, "2026-01-05T10:04:00.000Z", {
    resolveMessenger: () => early.messenger,
  })
  assert.deepEqual(early.sentTokens, [])

  const onTime = recordingMessenger()
  await runDueOnCallEscalations(client, "2026-01-05T10:05:00.000Z", {
    resolveMessenger: () => onTime.messenger,
  })
  assert.ok(onTime.sentTokens.includes("tok-leo"))
})

test("8. dos workers no despachan simultáneamente el mismo escalón", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [
        activeRoute({
          mode: "individual",
          waves: [{ level: 0, kind: "duty", employeeIds: ["ana"] }],
        }),
      ],
    })
  )
  const first = recordingMessenger()
  const second = recordingMessenger()
  const a = await runDueOnCallEscalations(client, NOW, {
    resolveMessenger: () => first.messenger,
  })
  const b = await runDueOnCallEscalations(client, NOW, {
    resolveMessenger: () => second.messenger,
  })
  assert.equal(first.sentTokens.length + second.sentTokens.length, 1)
  assert.equal(a.claimed, 1)
  assert.equal(b.claimed, 0)
})

test("9. worker sin propiedad no puede iniciar ni finalizar un envío", () => {
  assert.equal(
    ownsRouteClaim({ status: "active", claim_token: "fence-a" }, "fence-b"),
    false
  )
  assert.equal(
    ownsRouteClaim({ status: "confirmed", claim_token: "fence-a" }, "fence-a"),
    false
  )
  assert.equal(
    ownsRouteClaim({ status: "active", claim_token: "fence-a" }, "fence-a"),
    true
  )
  const source = read("lib/network/oncall/distribute.ts")
  assert.match(source, /assertOwnedActive/)
  assert.match(source, /eq\("claim_token", fence\)/)
  assert.match(source, /eq\("status", "active"\)/)
  assert.match(source, /rollbackDispatchingBeforeSend/)
  assert.match(source, /send_outcome: "uncertain"/)
  assert.match(source, /notification_uncertain/)
})

test("10. confirmación y resolución detienen los escalones posteriores", async () => {
  const confirmClient = createClient(
    baseSeed({
      network_oncall_alarm_routes: [
        activeRoute({
          mode: "individual",
          waves: [
            { level: 0, kind: "duty", employeeIds: ["ana"] },
            { level: 1, kind: "administrators", employeeIds: [] },
          ],
          next_level: 1,
        }),
      ],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "sent",
          confirmed_at: null,
          attempt_token: null,
        },
      ],
    })
  )
  const originalFrom = confirmClient.from.bind(confirmClient)
  confirmClient.from = (table) => {
    const chain = originalFrom(table)
    if (table !== "network_oncall_deliveries") return chain
    const originalUpdate = chain.update.bind(chain)
    chain.update = (patch) => {
      const next = originalUpdate(patch)
      const originalSelect = next.select.bind(next)
      next.select = (...args) => {
        const selected = originalSelect(...args)
        const run = selected.then.bind(selected)
        selected.then = (resolve, reject) =>
          run(async (result) => {
            if (patch.send_outcome === "dispatching") {
              await confirmOnCallReception(confirmClient, {
                companyId: COMPANY,
                employeeId: "ana",
                alarmId: ALARM,
                confirmedAt: NOW,
              })
            }
            return result
          }).then(resolve, reject)
        return selected
      }
      return next
    }
    return chain
  }
  const confirmRec = recordingMessenger()
  await runDueOnCallEscalations(confirmClient, NOW, {
    resolveMessenger: () => confirmRec.messenger,
  })
  assert.equal(confirmClient.db.network_oncall_alarm_routes[0].status, "confirmed")
  assert.equal(confirmRec.sentTokens.includes("tok-admin"), false)

  const resolveClient = createClient(
    baseSeed({
      network_oncall_alarm_routes: [
        activeRoute({
          mode: "individual",
          waves: [
            { level: 0, kind: "duty", employeeIds: ["ana"] },
            { level: 1, kind: "administrators", employeeIds: [] },
          ],
          next_level: 1,
        }),
      ],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "sent",
          attempt_token: null,
        },
      ],
    })
  )
  const resolveFrom = resolveClient.from.bind(resolveClient)
  resolveClient.from = (table) => {
    const chain = resolveFrom(table)
    if (table !== "network_oncall_deliveries") return chain
    const originalUpdate = chain.update.bind(chain)
    chain.update = (patch) => {
      const next = originalUpdate(patch)
      const originalSelect = next.select.bind(next)
      next.select = (...args) => {
        const selected = originalSelect(...args)
        const run = selected.then.bind(selected)
        selected.then = (resolve, reject) =>
          run(async (result) => {
            if (patch.send_outcome === "dispatching") {
              resolveClient.db.network_alarms[0].status = "resolved"
              await stopOnCallEscalation(resolveClient, COMPANY, ALARM)
            }
            return result
          }).then(resolve, reject)
        return selected
      }
      return next
    }
    return chain
  }
  const resolveRec = recordingMessenger()
  await runDueOnCallEscalations(resolveClient, NOW, {
    resolveMessenger: () => resolveRec.messenger,
  })
  assert.equal(resolveRec.sentTokens.includes("tok-admin"), false)
  assert.equal(resolveClient.db.network_oncall_alarm_routes[0].status, "resolved")
})

test("11. recuperación ONLINE conserva los destinatarios originales", async () => {
  const client = createClient({
    network_alarm_notifications: [
      {
        company_id: COMPANY,
        alarm_id: ALARM,
        employee_id: "ana",
        send_outcome: "sent",
        recovery_send_outcome: null,
        recovery_error_code: null,
        recovery_attempted_at: null,
        recovery_sent_at: null,
        error_code: null,
        attempted_at: NOW,
        sent_at: NOW,
        opened_at: null,
      },
      {
        company_id: COMPANY,
        alarm_id: ALARM,
        employee_id: "leo",
        send_outcome: "failed",
        recovery_send_outcome: null,
        recovery_error_code: null,
        recovery_attempted_at: null,
        recovery_sent_at: null,
        error_code: "send_failed",
        attempted_at: NOW,
        sent_at: null,
        opened_at: null,
      },
    ],
    network_push_tokens: [
      {
        company_id: COMPANY,
        user_id: "ana",
        push_token: "tok-ana",
        enabled: true,
        deleted_at: null,
      },
      {
        company_id: COMPANY,
        user_id: "leo",
        push_token: "tok-leo",
        enabled: true,
        deleted_at: null,
      },
      {
        company_id: COMPANY,
        user_id: "admin",
        push_token: "tok-admin",
        enabled: true,
        deleted_at: null,
      },
    ],
  })
  const rec = recordingMessenger()
  await notifyNetworkAlarmRecovered(
    client,
    {
      id: ALARM,
      companyId: COMPANY,
      severity: "critical",
      title: "Core offline",
      message: "core pasó a offline.",
    },
    { resolveMessenger: () => rec.messenger }
  )
  assert.deepEqual(rec.sentTokens.sort(), ["tok-ana", "tok-leo"])
  assert.equal(rec.sentTokens.includes("tok-admin"), false)
  const send = read("lib/network/push/send-alarm.ts")
  const recovery = send.slice(send.indexOf("export async function notifyNetworkAlarmRecovered"))
  assert.doesNotMatch(recovery, /resolveOnCallCoverage/)
  assert.doesNotMatch(recovery, /selectNetworkAlarmPushRecipients/)
})

test("confirmación del principal antes de FCM del secundario cancela el envío", async () => {
  const client = createClient(
    baseSeed({
      network_oncall_alarm_routes: [
        activeRoute({
          next_level: 1,
        }),
      ],
      network_oncall_deliveries: [
        {
          company_id: COMPANY,
          alarm_id: ALARM,
          employee_id: "ana",
          level: 0,
          recipient_role: "duty",
          send_outcome: "sent",
          confirmed_at: null,
          attempt_token: null,
        },
      ],
    })
  )
  const rec = recordingMessenger()
  const originalFrom = client.from.bind(client)
  let promoted = false
  client.from = (table) => {
    const chain = originalFrom(table)
    if (table !== "network_oncall_deliveries") return chain
    const originalUpdate = chain.update.bind(chain)
    chain.update = (patch) => {
      const next = originalUpdate(patch)
      const originalSelect = next.select.bind(next)
      next.select = (...args) => {
        const selected = originalSelect(...args)
        const run = selected.then.bind(selected)
        selected.then = (resolve, reject) =>
          run(async (result) => {
            if (!promoted && patch.send_outcome === "dispatching") {
              promoted = true
              await confirmOnCallReception(client, {
                companyId: COMPANY,
                employeeId: "ana",
                alarmId: ALARM,
                confirmedAt: NOW,
              })
            }
            return result
          }).then(resolve, reject)
        return selected
      }
      return next
    }
    return chain
  }

  await runDueOnCallEscalations(client, NOW, { resolveMessenger: () => rec.messenger })
  assert.equal(client.db.network_oncall_alarm_routes[0].status, "confirmed")
  assert.deepEqual(rec.sentTokens, [])
  assert.equal(
    client.db.network_oncall_deliveries.some(
      (row) => row.employee_id === "leo" && row.send_outcome === "sent"
    ),
    false
  )
})

test("distribute inicial crea la ruta con fencing token propio", async () => {
  const client = createClient(baseSeed())
  const rec = recordingMessenger()
  const result = await distributeNetworkAlarmOnCall(
    client,
    {
      id: ALARM,
      companyId: COMPANY,
      severity: "critical",
      title: "Core offline",
      message: "core pasó a offline.",
    },
    { now: NOW, resolveMessenger: () => rec.messenger }
  )
  assert.equal(result.sent >= 1, true)
  assert.equal(client.db.network_oncall_deliveries[0].employee_id, "ana")
  assert.equal(client.db.network_oncall_deliveries[0].send_outcome, "sent")
})

test("scheduleNext no pisa confirmed ni resolved; migración uncertain presente", () => {
  const source = read("lib/network/oncall/distribute.ts")
  assert.match(source, /eq\("status", "active"\)/)
  assert.match(source, /eq\("claim_token", fence\)/)
  assert.match(source, /ONCALL_DISPATCH_INTERRUPTED|dispatch_interrupted/)
  const migration = read(
    "supabase/migrations/20270124140000_network_oncall_delivery_uncertain.sql"
  )
  assert.match(migration, /uncertain/)
})
