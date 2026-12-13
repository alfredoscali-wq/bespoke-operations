import type {
  OnCallConfirmation,
  OnCallDelivery,
  OnCallEscalationRoute,
  OnCallWave,
} from "@/lib/network/oncall/contract"
import { ONCALL_CLAIM_LEASE_MS } from "@/lib/network/oncall/contract"

export function openEscalationRoute(input: {
  alarmId: string
  companyId: string
  waves: readonly OnCallWave[]
  escalationMinutes: number
  openedAt: string
}): OnCallEscalationRoute {
  const first = input.waves[0] ?? null
  return {
    alarmId: input.alarmId,
    companyId: input.companyId,
    status: first ? "active" : "exhausted",
    escalationMinutes: input.escalationMinutes,
    waves: input.waves.map((wave) => ({ ...wave, employeeIds: [...wave.employeeIds] })),
    nextLevel: first ? first.level : null,
    nextDueAt: first ? input.openedAt : null,
    claimToken: null,
    claimedAt: null,
    deliveries: [],
    confirmations: [],
  }
}

function leaseExpired(claimedAt: string | null, now: string): boolean {
  if (!claimedAt) return true
  return new Date(now).getTime() - new Date(claimedAt).getTime() >= ONCALL_CLAIM_LEASE_MS
}

export function tryClaimEscalation(
  route: OnCallEscalationRoute,
  now: string,
  token: string
): { claimed: boolean; route: OnCallEscalationRoute } {
  if (route.status !== "active" || route.nextLevel == null || route.nextDueAt == null) {
    return { claimed: false, route }
  }
  if (route.nextDueAt > now) return { claimed: false, route }
  const delivered = route.deliveries.some(
    (delivery) => delivery.level === route.nextLevel && delivery.outcome !== "reserved"
  )
  if (delivered) {
    return { claimed: false, route: advanceWithoutSend(route, now) }
  }
  if (route.claimToken && !leaseExpired(route.claimedAt, now)) {
    return { claimed: false, route }
  }
  return {
    claimed: true,
    route: { ...route, claimToken: token, claimedAt: now },
  }
}

function advanceWithoutSend(route: OnCallEscalationRoute, now: string): OnCallEscalationRoute {
  return scheduleNext({ ...route, claimToken: null, claimedAt: null }, route.nextLevel ?? 0, now)
}

export function employeesPendingOnWave(
  deliveries: readonly OnCallDelivery[],
  level: number,
  employeeIds: readonly string[]
): string[] {
  const taken = new Set(
    deliveries.filter((delivery) => delivery.level === level).map((delivery) => delivery.employeeId)
  )
  return [...new Set(employeeIds.map((id) => id.trim()).filter((id) => id && !taken.has(id)))]
}

export function reserveDeliveries(
  route: OnCallEscalationRoute,
  level: number,
  employeeIds: readonly string[]
): OnCallEscalationRoute {
  const pending = employeesPendingOnWave(route.deliveries, level, employeeIds)
  return {
    ...route,
    deliveries: [
      ...route.deliveries,
      ...pending.map((employeeId) => ({
        employeeId,
        level,
        outcome: "reserved" as const,
      })),
    ],
  }
}

function scheduleNext(
  route: OnCallEscalationRoute,
  completedLevel: number,
  now: string
): OnCallEscalationRoute {
  const next = route.waves.find((wave) => wave.level > completedLevel) ?? null
  if (!next || route.status === "resolved" || route.status === "confirmed") {
    return {
      ...route,
      status: route.status === "active" ? "exhausted" : route.status,
      nextLevel: null,
      nextDueAt: null,
      claimToken: null,
      claimedAt: null,
    }
  }
  const due = new Date(
    new Date(now).getTime() + route.escalationMinutes * 60 * 1000
  ).toISOString()
  return {
    ...route,
    status: "active",
    nextLevel: next.level,
    nextDueAt: due,
    claimToken: null,
    claimedAt: null,
  }
}

export function completeEscalationClaim(
  route: OnCallEscalationRoute,
  input: {
    level: number
    results: readonly { employeeId: string; outcome: OnCallDelivery["outcome"] }[]
    now: string
  }
): OnCallEscalationRoute {
  const results = new Map(input.results.map((result) => [result.employeeId, result.outcome]))
  const deliveries = route.deliveries.map((delivery) => {
    if (delivery.level !== input.level) return delivery
    const outcome = results.get(delivery.employeeId)
    if (!outcome || delivery.outcome !== "reserved") return delivery
    return { ...delivery, outcome }
  })
  return scheduleNext(
    { ...route, deliveries, claimToken: null, claimedAt: null },
    input.level,
    input.now
  )
}

export function confirmEscalation(
  route: OnCallEscalationRoute,
  input: { employeeId: string; at: string }
): { ok: true; route: OnCallEscalationRoute; resolvedAlarm: false } | { ok: false; message: string } {
  const delivery = route.deliveries.find(
    (item) => item.employeeId === input.employeeId && item.outcome !== "reserved"
  )
  if (!delivery) {
    return { ok: false, message: "Esta alarma todavía no fue notificada a este usuario." }
  }
  if (route.confirmations.some((item) => item.employeeId === input.employeeId)) {
    return {
      ok: true,
      resolvedAlarm: false,
      route,
    }
  }
  const confirmation: OnCallConfirmation = {
    employeeId: input.employeeId,
    level: delivery.level,
    confirmedAt: input.at,
  }
  return {
    ok: true,
    resolvedAlarm: false,
    route: {
      ...route,
      status: route.status === "resolved" ? "resolved" : "confirmed",
      nextLevel: null,
      nextDueAt: null,
      claimToken: null,
      claimedAt: null,
      confirmations: [...route.confirmations, confirmation],
    },
  }
}

export function resolveEscalation(route: OnCallEscalationRoute): OnCallEscalationRoute {
  if (route.status === "resolved") return route
  return {
    ...route,
    status: "resolved",
    nextLevel: null,
    nextDueAt: null,
    claimToken: null,
    claimedAt: null,
  }
}
