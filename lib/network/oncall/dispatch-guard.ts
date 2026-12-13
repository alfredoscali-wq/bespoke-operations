export const ONCALL_DISPATCH_INTERRUPTED = "dispatch_interrupted"
export const ONCALL_ESCALATION_STOPPED = "escalation_stopped"

export type OnCallDeliverySendOutcome =
  | "reserved"
  | "dispatching"
  | "sent"
  | "failed"
  | "not_attempted"
  | "uncertain"

export type OnCallDeliverySnapshot = {
  employeeId: string
  level: number
  sendOutcome: string
  attemptToken: string | null
}

export function isTerminalDeliveryOutcome(outcome: string): boolean {
  return (
    outcome === "sent" ||
    outcome === "failed" ||
    outcome === "not_attempted" ||
    outcome === "uncertain"
  )
}

export function isConfirmableDeliveryOutcome(outcome: string): boolean {
  return (
    outcome === "sent" ||
    outcome === "failed" ||
    outcome === "not_attempted"
  )
}

export function isRouteRunnable(status: string | null | undefined): boolean {
  return status === "active"
}

export function ownsRouteClaim(
  route: { status: string; claim_token: string | null },
  fence: string | null | undefined
): boolean {
  return Boolean(
    fence &&
      isRouteRunnable(route.status) &&
      route.claim_token != null &&
      route.claim_token === fence
  )
}

export function planWaveDeliveryActions(input: {
  level: number
  employeeIds: readonly string[]
  existing: readonly OnCallDeliverySnapshot[]
  fence: string
}): {
  recoverableReserved: string[]
  uncertainDispatching: string[]
  missing: string[]
  alreadyTerminal: string[]
} {
  void input.fence
  const wanted = [...new Set(input.employeeIds.map((id) => id.trim()).filter(Boolean))]
  const byEmployee = new Map(
    input.existing.map((row) => [row.employeeId, row] as const)
  )
  const recoverableReserved: string[] = []
  const uncertainDispatching: string[] = []
  const missing: string[] = []
  const alreadyTerminal: string[] = []

  for (const employeeId of wanted) {
    const row = byEmployee.get(employeeId)
    if (!row) {
      missing.push(employeeId)
      continue
    }
    if (row.level !== input.level) {
      alreadyTerminal.push(employeeId)
      continue
    }
    if (row.sendOutcome === "reserved") {
      recoverableReserved.push(employeeId)
      continue
    }
    if (row.sendOutcome === "dispatching") {
      // Resultado desconocido: no reenviar. Se cierra como uncertain.
      uncertainDispatching.push(employeeId)
      continue
    }
    if (row.sendOutcome === "uncertain") {
      alreadyTerminal.push(employeeId)
      continue
    }
    if (isTerminalDeliveryOutcome(row.sendOutcome)) {
      alreadyTerminal.push(employeeId)
    } else {
      uncertainDispatching.push(employeeId)
    }
  }

  return { recoverableReserved, uncertainDispatching, missing, alreadyTerminal }
}

export function waveLevelComplete(
  level: number,
  employeeIds: readonly string[],
  existing: readonly OnCallDeliverySnapshot[]
): boolean {
  const wanted = [...new Set(employeeIds.map((id) => id.trim()).filter(Boolean))]
  if (wanted.length === 0) return true
  const byEmployee = new Map(existing.map((row) => [row.employeeId, row] as const))
  return wanted.every((employeeId) => {
    const row = byEmployee.get(employeeId)
    if (!row || row.level !== level) return false
    return isTerminalDeliveryOutcome(row.sendOutcome)
  })
}
