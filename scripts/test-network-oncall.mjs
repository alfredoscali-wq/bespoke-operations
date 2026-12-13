/**
 * Guardias: planificación, escalamiento y confirmación.
 * No envía FCM ni toca producción.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import test from "node:test"

import { canManageNetworkOnCall, rejectClientCompany } from "../lib/network/oncall/access.ts"
import {
  assignmentCoversAt,
  findScheduleConflicts,
  resolveOnCallCoverage,
} from "../lib/network/oncall/coverage.ts"
import {
  completeEscalationClaim,
  confirmEscalation,
  employeesPendingOnWave,
  openEscalationRoute,
  reserveDeliveries,
  resolveEscalation,
  tryClaimEscalation,
} from "../lib/network/oncall/escalation.ts"
import { validateAssignment, validateOverride } from "../lib/network/oncall/validate.ts"

const root = resolve(import.meta.dirname, "..")
const COMPANY = "company-a"
const OTHER = "company-b"

function read(relativePath) {
  return readFileSync(resolve(root, relativePath), "utf8")
}

function staff(employeeId, flags = {}) {
  return {
    employeeId,
    enabled: true,
    canPrimary: true,
    canSecondary: true,
    ...flags,
  }
}

function assignment(overrides = {}) {
  return {
    id: "asg-1",
    companyId: COMPANY,
    mode: "individual",
    recurrence: "weekly",
    startsAt: "2026-01-01T00:00:00.000Z",
    endsAt: null,
    weekdays: [1, 2, 3, 4, 5],
    coverageStartMinute: 9 * 60,
    coverageEndMinute: 18 * 60,
    timeZone: "UTC",
    escalationMinutes: 5,
    status: "active",
    participants: [{ employeeId: "ana", role: "member" }],
    ...overrides,
  }
}

function atMonday(hour, minute = 0) {
  return new Date(Date.UTC(2026, 0, 5, hour, minute)).toISOString()
}

test("1. guardia individual con confirmación no escala ni resuelve la alarma", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment()],
    overrides: [],
  })
  assert.deepEqual(coverage.waves[0].employeeIds, ["ana"])
  const route = reserveDeliveries(
    openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }),
    0,
    ["ana"]
  )
  const sent = completeEscalationClaim(route, {
    level: 0,
    now: atMonday(10),
    results: [{ employeeId: "ana", outcome: "sent" }],
  })
  const confirmed = confirmEscalation(sent, { employeeId: "ana", at: atMonday(10, 1) })
  assert.equal(confirmed.ok, true)
  if (!confirmed.ok) return
  assert.equal(confirmed.resolvedAlarm, false)
  assert.equal(confirmed.route.status, "confirmed")
  assert.equal(confirmed.route.nextLevel, null)
  assert.equal(tryClaimEscalation(confirmed.route, atMonday(10, 6), "other").claimed, false)
})

test("2. individual sin confirmación escala a administradores", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment()],
    overrides: [],
  })
  assert.equal(coverage.waves[1].kind, "administrators")
  const opened = openEscalationRoute({
    alarmId: "alarm-1",
    companyId: COMPANY,
    waves: coverage.waves,
    escalationMinutes: 5,
    openedAt: atMonday(10),
  })
  const sent = completeEscalationClaim(
    reserveDeliveries(opened, 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  assert.equal(sent.nextLevel, 1)
  assert.equal(tryClaimEscalation(sent, atMonday(10, 4), "early").claimed, false)
  assert.equal(tryClaimEscalation(sent, sent.nextDueAt, "due").claimed, true)
})

test("3. grupal: una confirmación detiene el escalamiento", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "group",
      participants: [
        { employeeId: "ana", role: "member" },
        { employeeId: "leo", role: "member" },
      ],
    })],
    overrides: [],
  })
  assert.deepEqual(coverage.waves[0].employeeIds, ["ana", "leo"])
  const sent = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, coverage.waves[0].employeeIds),
    {
      level: 0,
      now: atMonday(10),
      results: [
        { employeeId: "ana", outcome: "sent" },
        { employeeId: "leo", outcome: "sent" },
      ],
    }
  )
  const confirmed = confirmEscalation(sent, { employeeId: "leo", at: atMonday(10, 2) })
  assert.equal(confirmed.ok && confirmed.route.status, "confirmed")
})

test("4. grupal sin confirmación queda listo para avisar administradores", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "group",
      participants: [
        { employeeId: "ana", role: "member" },
        { employeeId: "leo", role: "member" },
      ],
    })],
    overrides: [],
  })
  const sent = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana", "leo"]),
    {
      level: 0,
      now: atMonday(10),
      results: [
        { employeeId: "ana", outcome: "sent" },
        { employeeId: "leo", outcome: "failed" },
      ],
    }
  )
  assert.equal(sent.waves.at(-1).kind, "administrators")
  assert.equal(sent.status, "active")
})

test("5. principal confirma y no se notifica a la secundaria", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "primary_secondary",
      participants: [
        { employeeId: "ana", role: "primary" },
        { employeeId: "leo", role: "secondary" },
      ],
    })],
    overrides: [],
  })
  assert.deepEqual(coverage.waves.map((wave) => wave.employeeIds), [["ana"], ["leo"], []])
  const sent = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  const confirmed = confirmEscalation(sent, { employeeId: "ana", at: atMonday(10, 1) })
  assert.equal(confirmed.ok && confirmed.route.nextLevel, null)
  assert.equal(employeesPendingOnWave(confirmed.ok ? confirmed.route.deliveries : [], 1, ["leo"]).includes("leo"), true)
  assert.equal(confirmed.ok && confirmed.route.deliveries.some((row) => row.employeeId === "leo"), false)
})

test("6. principal no confirma y el siguiente nivel es la secundaria", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "primary_secondary",
      participants: [
        { employeeId: "ana", role: "primary" },
        { employeeId: "leo", role: "secondary" },
      ],
    })],
    overrides: [],
  })
  const sent = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  const claim = tryClaimEscalation(sent, sent.nextDueAt, "step-2")
  assert.equal(claim.claimed, true)
  assert.deepEqual(claim.route.waves[claim.route.nextLevel].employeeIds, ["leo"])
})

test("7. secundaria confirma y no se avisa a administradores", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "primary_secondary",
      participants: [
        { employeeId: "ana", role: "primary" },
        { employeeId: "leo", role: "secondary" },
      ],
    })],
    overrides: [],
  })
  let route = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  route = reserveDeliveries(route, 1, ["leo"])
  route = completeEscalationClaim(route, {
    level: 1,
    now: route.nextDueAt,
    results: [{ employeeId: "leo", outcome: "sent" }],
  })
  const confirmed = confirmEscalation(route, { employeeId: "leo", at: atMonday(10, 7) })
  assert.equal(confirmed.ok && confirmed.route.status, "confirmed")
  assert.equal(confirmed.ok && confirmed.route.waves.some((wave) => wave.kind === "administrators" && confirmed.route.deliveries.some((row) => row.level === wave.level)), false)
})

test("8. nadie confirma y el último nivel es administradores", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "primary_secondary",
      participants: [
        { employeeId: "ana", role: "primary" },
        { employeeId: "leo", role: "secondary" },
      ],
    })],
    overrides: [],
  })
  let route = openEscalationRoute({
    alarmId: "alarm-1",
    companyId: COMPANY,
    waves: coverage.waves,
    escalationMinutes: 5,
    openedAt: atMonday(10),
  })
  route = completeEscalationClaim(reserveDeliveries(route, 0, ["ana"]), {
    level: 0,
    now: atMonday(10),
    results: [{ employeeId: "ana", outcome: "sent" }],
  })
  route = completeEscalationClaim(reserveDeliveries(route, 1, ["leo"]), {
    level: 1,
    now: route.nextDueAt,
    results: [{ employeeId: "leo", outcome: "sent" }],
  })
  assert.equal(route.waves[route.nextLevel].kind, "administrators")
})

test("9. ausencia de cobertura avisa administradores y lo registra", () => {
  const coverage = resolveOnCallCoverage({ at: atMonday(10), assignments: [], overrides: [] })
  assert.equal(coverage.noCoverage, true)
  assert.equal(coverage.waves[0].kind, "administrators")
  assert.match(read("lib/network/oncall/distribute.ts"), /no_coverage/)
})

test("10. reemplazo puntual sustituye a la persona solo en el período", () => {
  const plan = assignment()
  const during = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [plan],
    overrides: [{
      id: "ov-1",
      companyId: COMPANY,
      assignmentId: plan.id,
      kind: "replacement",
      replacedEmployeeId: "ana",
      replacementEmployeeId: "leo",
      startsAt: atMonday(9),
      endsAt: atMonday(12),
      createdAt: atMonday(8),
    }],
  })
  const after = resolveOnCallCoverage({
    at: atMonday(13),
    assignments: [plan],
    overrides: during.slots.length ? [{
      id: "ov-1",
      companyId: COMPANY,
      assignmentId: plan.id,
      kind: "replacement",
      replacedEmployeeId: "ana",
      replacementEmployeeId: "leo",
      startsAt: atMonday(9),
      endsAt: atMonday(12),
      createdAt: atMonday(8),
    }] : [],
  })
  assert.equal(during.slots[0].employeeId, "leo")
  assert.equal(during.slots[0].source, "replacement")
  assert.equal(after.slots[0].employeeId, "ana")
  assert.equal(after.slots[0].source, "assignment")
})

test("11. excepción sin reemplazante deja el turno sin esa persona", () => {
  const plan = assignment()
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [plan],
    overrides: [{
      id: "ov-2",
      companyId: COMPANY,
      assignmentId: plan.id,
      kind: "exception",
      replacedEmployeeId: "ana",
      replacementEmployeeId: null,
      startsAt: atMonday(0),
      endsAt: atMonday(23),
      createdAt: atMonday(0),
    }],
  })
  assert.equal(coverage.noCoverage, true)
  assert.equal(coverage.waves[0].kind, "administrators")
})

test("12. asignación semanal cubre el día elegido y no el fin de semana", () => {
  const plan = assignment({ weekdays: [1] })
  assert.equal(assignmentCoversAt(plan, atMonday(10)), true)
  assert.equal(assignmentCoversAt(plan, "2026-01-06T10:00:00.000Z"), false)
  const validation = validateAssignment({
    candidate: plan,
    existing: [],
    staff: [staff("ana")],
  })
  assert.equal(validation.ok, true)
})

test("13. turno que atraviesa la medianoche", () => {
  const plan = assignment({
    weekdays: [1],
    coverageStartMinute: 22 * 60,
    coverageEndMinute: 6 * 60,
  })
  assert.equal(assignmentCoversAt(plan, "2026-01-05T22:30:00.000Z"), true)
  assert.equal(assignmentCoversAt(plan, "2026-01-06T05:30:00.000Z"), true)
  assert.equal(assignmentCoversAt(plan, "2026-01-06T06:00:00.000Z"), false)
  assert.equal(assignmentCoversAt(plan, "2026-01-05T21:00:00.000Z"), false)
})

test("14. conflicto horario bloquea el guardado; el grupal del mismo turno no", () => {
  const first = assignment()
  const second = assignment({ id: "asg-2", participants: [{ employeeId: "ana", role: "member" }] })
  const conflicts = findScheduleConflicts({ candidate: second, existing: [first] })
  assert.equal(conflicts.length > 0, true)
  const group = assignment({
    mode: "group",
    participants: [
      { employeeId: "ana", role: "member" },
      { employeeId: "leo", role: "member" },
    ],
  })
  assert.equal(findScheduleConflicts({ candidate: group, existing: [] }).length, 0)
  const rejected = validateAssignment({
    candidate: second,
    existing: [first],
    staff: [staff("ana")],
  })
  assert.equal(rejected.ok, false)
})

test("15. alarma resuelta antes del primer escalamiento no reclama el envío", () => {
  const route = resolveEscalation(openEscalationRoute({
    alarmId: "alarm-1",
    companyId: COMPANY,
    waves: [{ level: 0, kind: "duty", employeeIds: ["ana"] }, { level: 1, kind: "administrators", employeeIds: [] }],
    escalationMinutes: 5,
    openedAt: atMonday(10),
  }))
  assert.equal(route.status, "resolved")
  assert.equal(tryClaimEscalation(route, atMonday(10, 6), "late").claimed, false)
})

test("16. alarma resuelta después de la secundaria no avisa administradores", () => {
  const coverage = resolveOnCallCoverage({
    at: atMonday(10),
    assignments: [assignment({
      mode: "primary_secondary",
      participants: [
        { employeeId: "ana", role: "primary" },
        { employeeId: "leo", role: "secondary" },
      ],
    })],
    overrides: [],
  })
  let route = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: coverage.waves,
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  route = completeEscalationClaim(reserveDeliveries(route, 1, ["leo"]), {
    level: 1,
    now: route.nextDueAt,
    results: [{ employeeId: "leo", outcome: "sent" }],
  })
  route = resolveEscalation(route)
  assert.equal(route.nextLevel, null)
  assert.equal(tryClaimEscalation(route, atMonday(12), "admins").claimed, false)
  assert.equal(route.deliveries.some((row) => row.employeeId === "leo"), true)
})

test("17. dos procesos concurrentes: solo uno reclama el escalamiento", () => {
  const route = openEscalationRoute({
    alarmId: "alarm-1",
    companyId: COMPANY,
    waves: [{ level: 0, kind: "duty", employeeIds: ["ana"] }],
    escalationMinutes: 5,
    openedAt: atMonday(10),
  })
  const first = tryClaimEscalation(route, atMonday(10), "token-a")
  const second = tryClaimEscalation(first.route, atMonday(10), "token-b")
  assert.equal(first.claimed, true)
  assert.equal(second.claimed, false)
  assert.equal(first.route.claimToken, "token-a")
})

test("18. un reintento no vuelve a reservar al mismo destinatario", () => {
  const route = reserveDeliveries(openEscalationRoute({
    alarmId: "alarm-1",
    companyId: COMPANY,
    waves: [{ level: 0, kind: "duty", employeeIds: ["ana"] }],
    escalationMinutes: 5,
    openedAt: atMonday(10),
  }), 0, ["ana"])
  assert.deepEqual(employeesPendingOnWave(route.deliveries, 0, ["ana"]), [])
  const again = reserveDeliveries(route, 0, ["ana"])
  assert.equal(again.deliveries.length, 1)
})

test("19. confirmar recepción no resuelve la alarma", () => {
  const confirm = read("lib/network/oncall/confirm.ts")
  assert.equal(confirm.includes("resolvedAlarm: false"), true)
  assert.equal(confirm.includes('from("network_alarms")'), false)
  assert.equal(confirm.includes("status: \"resolved\""), false)
  const route = completeEscalationClaim(
    reserveDeliveries(openEscalationRoute({
      alarmId: "alarm-1",
      companyId: COMPANY,
      waves: [{ level: 0, kind: "duty", employeeIds: ["ana"] }],
      escalationMinutes: 5,
      openedAt: atMonday(10),
    }), 0, ["ana"]),
    { level: 0, now: atMonday(10), results: [{ employeeId: "ana", outcome: "sent" }] }
  )
  const confirmed = confirmEscalation(route, { employeeId: "ana", at: atMonday(10, 1) })
  assert.equal(confirmed.ok && confirmed.resolvedAlarm, false)
  assert.notEqual(confirmed.ok && confirmed.route.status, "resolved")
})

test("20. permisos de administrador y aislamiento de empresa", () => {
  assert.equal(canManageNetworkOnCall({ systemRole: "administrador", roleCode: "operario" }), true)
  assert.equal(canManageNetworkOnCall({ systemRole: "operario", roleCode: "operario" }), false)
  assert.equal(rejectClientCompany(OTHER, COMPANY), true)
  assert.equal(rejectClientCompany(COMPANY, COMPANY), false)
  const plan = read("lib/network/oncall/plan.ts")
  const mobile = read("lib/mobile/v1/alarms/list-mobile-network-alarms.ts")
  assert.match(plan, /eq\("company_id", companyId\)/)
  assert.match(mobile, /auth\.companyId/)
  assert.match(mobile, /eq\("employee_id", employeeId\)/)
  assert.doesNotMatch(mobile, /requestedCompanyId\)/)
  const override = validateOverride({
    override: {
      id: "ov-3",
      companyId: OTHER,
      assignmentId: "asg-1",
      kind: "replacement",
      replacedEmployeeId: "ana",
      replacementEmployeeId: "leo",
      startsAt: atMonday(9),
      endsAt: atMonday(12),
      createdAt: atMonday(8),
    },
    assignment: assignment(),
    existingOverrides: [],
    existingAssignments: [],
    staff: [staff("ana"), staff("leo")],
  })
  assert.equal(override.ok, false)
})

test("la recuperación publicada no recalcula destinatarios de la caída", () => {
  const send = read("lib/network/push/send-alarm.ts")
  const recoveryStart = send.indexOf("export async function notifyNetworkAlarmRecovered")
  const recovery = send.slice(recoveryStart)
  assert.doesNotMatch(recovery, /selectNetworkAlarmPushRecipients/)
  assert.doesNotMatch(recovery, /resolveOnCallCoverage/)
  assert.match(read("lib/network/alarms/queries.ts"), /stopOnCallEscalation/)
  assert.match(read("lib/network/alarms/queries.ts"), /notifyNetworkAlarmRecovered/)
})
