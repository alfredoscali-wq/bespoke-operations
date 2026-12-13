import type {
  OnCallAssignment,
  OnCallConflict,
  OnCallOverride,
  OnCallRole,
  OnCallSlot,
  OnCallWave,
  ResolvedOnCallCoverage,
} from "@/lib/network/oncall/contract"
import { ONCALL_DEFAULT_ESCALATION_MINUTES } from "@/lib/network/oncall/contract"
import {
  addCalendarDays,
  instantInRange,
  previousIsoWeekday,
  rangesOverlap,
  zonedLocalToUtc,
  zonedParts,
} from "@/lib/network/oncall/time"

type Interval = {
  start: string
  end: string
}

function activeAssignments(
  assignments: readonly OnCallAssignment[],
  at: string
): OnCallAssignment[] {
  return assignments.filter(
    (assignment) =>
      assignment.status === "active" &&
      instantInRange(at, assignment.startsAt, assignment.endsAt)
  )
}

function shiftTouches(
  minuteOfDay: number,
  isoWeekday: number,
  weekdays: readonly number[],
  startMinute: number,
  endMinute: number
): boolean {
  const selected = new Set(weekdays)
  if (startMinute < endMinute) {
    return selected.has(isoWeekday) && minuteOfDay >= startMinute && minuteOfDay < endMinute
  }
  const morningEnd = startMinute === endMinute ? startMinute : endMinute
  if (selected.has(isoWeekday) && minuteOfDay >= startMinute) return true
  return selected.has(previousIsoWeekday(isoWeekday)) && minuteOfDay < morningEnd
}

export function assignmentCoversAt(assignment: OnCallAssignment, at: string): boolean {
  if (assignment.status !== "active") return false
  if (!instantInRange(at, assignment.startsAt, assignment.endsAt)) return false
  if (
    assignment.recurrence === "once" &&
    assignment.coverageStartMinute == null &&
    assignment.coverageEndMinute == null
  ) {
    if (assignment.weekdays.length === 0) return true
    return assignment.weekdays.includes(zonedParts(at, assignment.timeZone).isoWeekday)
  }
  const start = assignment.coverageStartMinute
  const end = assignment.coverageEndMinute
  if (start == null || end == null) return false
  const parts = zonedParts(at, assignment.timeZone)
  if (assignment.recurrence === "once" && assignment.weekdays.length > 0) {
    const onListedDay =
      assignment.weekdays.includes(parts.isoWeekday) ||
      (start >= end &&
        assignment.weekdays.includes(previousIsoWeekday(parts.isoWeekday)) &&
        parts.minuteOfDay < (start === end ? start : end))
    if (!onListedDay) return false
  }
  return shiftTouches(parts.minuteOfDay, parts.isoWeekday, assignment.weekdays, start, end)
}

function applicableOverride(
  overrides: readonly OnCallOverride[],
  assignmentId: string,
  employeeId: string,
  at: string
): OnCallOverride | null {
  const matches = overrides
    .filter(
      (override) =>
        override.assignmentId === assignmentId &&
        override.replacedEmployeeId === employeeId &&
        instantInRange(at, override.startsAt, override.endsAt)
    )
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  return matches[0] ?? null
}

export function resolveAssignmentSlots(
  assignment: OnCallAssignment,
  overrides: readonly OnCallOverride[],
  at: string
): OnCallSlot[] {
  const slots: OnCallSlot[] = []
  for (const participant of assignment.participants) {
    const override = applicableOverride(overrides, assignment.id, participant.employeeId, at)
    if (!override) {
      slots.push({
        employeeId: participant.employeeId,
        role: participant.role,
        source: "assignment",
      })
      continue
    }
    if (!override.replacementEmployeeId) continue
    slots.push({
      employeeId: override.replacementEmployeeId,
      role: participant.role,
      source: override.kind,
    })
  }
  return slots
}

function dutyWaves(mode: OnCallAssignment["mode"], slots: readonly OnCallSlot[]): OnCallWave[] {
  const ids = (role: OnCallRole) =>
    [...new Set(slots.filter((slot) => slot.role === role).map((slot) => slot.employeeId))]
  if (mode === "group") {
    const members = ids("member")
    return members.length === 0
      ? []
      : [{ level: 0, kind: "duty", employeeIds: members }]
  }
  if (mode === "individual") {
    const members = ids("member")
    return members.length === 0
      ? []
      : [{ level: 0, kind: "duty", employeeIds: [members[0]] }]
  }
  const waves: OnCallWave[] = []
  const primary = ids("primary")
  const secondary = ids("secondary")
  if (primary.length > 0) waves.push({ level: waves.length, kind: "duty", employeeIds: [primary[0]] })
  if (secondary.length > 0) {
    waves.push({ level: waves.length, kind: "duty", employeeIds: [secondary[0]] })
  }
  return waves
}

export function resolveOnCallCoverage(input: {
  at: string
  assignments: readonly OnCallAssignment[]
  overrides: readonly OnCallOverride[]
}): ResolvedOnCallCoverage {
  const covering = activeAssignments(input.assignments, input.at).filter((assignment) =>
    assignmentCoversAt(assignment, input.at)
  )
  if (covering.length === 0) {
    return {
      assignmentId: null,
      mode: null,
      escalationMinutes: ONCALL_DEFAULT_ESCALATION_MINUTES,
      noCoverage: true,
      conflict: false,
      slots: [],
      waves: [{ level: 0, kind: "administrators", employeeIds: [] }],
    }
  }
  if (covering.length > 1) {
    return {
      assignmentId: null,
      mode: null,
      escalationMinutes: ONCALL_DEFAULT_ESCALATION_MINUTES,
      noCoverage: true,
      conflict: true,
      slots: [],
      waves: [{ level: 0, kind: "administrators", employeeIds: [] }],
    }
  }
  const assignment = covering[0]
  const slots = resolveAssignmentSlots(assignment, input.overrides, input.at)
  const duty = dutyWaves(assignment.mode, slots)
  if (duty.length === 0) {
    return {
      assignmentId: assignment.id,
      mode: assignment.mode,
      escalationMinutes: assignment.escalationMinutes,
      noCoverage: true,
      conflict: false,
      slots,
      waves: [{ level: 0, kind: "administrators", employeeIds: [] }],
    }
  }
  return {
    assignmentId: assignment.id,
    mode: assignment.mode,
    escalationMinutes: assignment.escalationMinutes,
    noCoverage: false,
    conflict: false,
    slots,
    waves: [
      ...duty,
      { level: duty.length, kind: "administrators", employeeIds: [] },
    ],
  }
}

function localIntervalsOnDate(assignment: OnCallAssignment, date: string): Interval[] {
  if (assignment.status !== "active") return []
  const startMinute = assignment.coverageStartMinute
  const endMinute = assignment.coverageEndMinute
  const [year, month, day] = date.split("-").map(Number)
  const noon = zonedLocalToUtc(date, 12 * 60, assignment.timeZone)
  const weekday = zonedParts(noon, assignment.timeZone).isoWeekday
  const intervals: Interval[] = []

  if (
    assignment.recurrence === "once" &&
    startMinute == null &&
    endMinute == null
  ) {
    if (assignment.weekdays.length > 0 && !assignment.weekdays.includes(weekday)) return []
    const dayStart = zonedLocalToUtc(date, 0, assignment.timeZone)
    const dayEnd = zonedLocalToUtc(addCalendarDays(date, 1), 0, assignment.timeZone)
    const start = assignment.startsAt > dayStart ? assignment.startsAt : dayStart
    const endLimit = assignment.endsAt ?? dayEnd
    const end = endLimit < dayEnd ? endLimit : dayEnd
    if (start < end) intervals.push({ start, end })
    return intervals
  }
  if (startMinute == null || endMinute == null || assignment.weekdays.length === 0) return []

  const pushShift = (startDay: string, fromMinute: number, toMinute: number) => {
    const start = zonedLocalToUtc(startDay, fromMinute, assignment.timeZone)
    const end =
      toMinute === 1440
        ? zonedLocalToUtc(addCalendarDays(startDay, 1), 0, assignment.timeZone)
        : zonedLocalToUtc(startDay, toMinute, assignment.timeZone)
    const clippedStart = start > assignment.startsAt ? start : assignment.startsAt
    const assignmentEnd = assignment.endsAt
    const clippedEnd = assignmentEnd != null && assignmentEnd < end ? assignmentEnd : end
    if (clippedStart < clippedEnd) intervals.push({ start: clippedStart, end: clippedEnd })
  }

  if (startMinute < endMinute) {
    if (assignment.weekdays.includes(weekday)) pushShift(date, startMinute, endMinute)
    return intervals
  }

  const morningEnd = startMinute === endMinute ? startMinute : endMinute
  if (assignment.weekdays.includes(weekday)) pushShift(date, startMinute, 1440)
  if (
    morningEnd > 0 &&
    assignment.weekdays.includes(previousIsoWeekday(weekday))
  ) {
    pushShift(date, 0, morningEnd)
  }
  void year
  void month
  void day
  return intervals
}

function eachDate(startIso: string, endIso: string, timeZone: string): string[] {
  const dates: string[] = []
  let cursor = zonedParts(startIso, timeZone).date
  const last = zonedParts(new Date(new Date(endIso).getTime() - 1).toISOString(), timeZone).date
  for (let guard = 0; guard < 21 && cursor <= last; guard += 1) {
    dates.push(cursor)
    cursor = addCalendarDays(cursor, 1)
  }
  return dates
}

function intervalsConflict(left: readonly Interval[], right: readonly Interval[]): boolean {
  return left.some((item) =>
    right.some((other) => item.start < other.end && other.start < item.end)
  )
}

export function findScheduleConflicts(input: {
  candidate: OnCallAssignment
  existing: readonly OnCallAssignment[]
  overrides?: readonly OnCallOverride[]
}): OnCallConflict[] {
  const conflicts: OnCallConflict[] = []
  const overrides = input.overrides ?? []
  for (const other of input.existing) {
    if (other.id === input.candidate.id) continue
    if (other.status !== "active" || input.candidate.status !== "active") continue
    if (
      !rangesOverlap(
        input.candidate.startsAt,
        input.candidate.endsAt,
        other.startsAt,
        other.endsAt
      )
    ) {
      continue
    }
    const overlapStart =
      input.candidate.startsAt > other.startsAt ? input.candidate.startsAt : other.startsAt
    const overlapEnd =
      input.candidate.endsAt == null
        ? other.endsAt
        : other.endsAt == null
          ? input.candidate.endsAt
          : input.candidate.endsAt < other.endsAt
            ? input.candidate.endsAt
            : other.endsAt
    const probeEnd =
      overlapEnd ??
      new Date(new Date(overlapStart).getTime() + 8 * 24 * 60 * 60 * 1000).toISOString()
    const boundedEnd =
      new Date(probeEnd).getTime() - new Date(overlapStart).getTime() > 8 * 24 * 60 * 60 * 1000
        ? new Date(new Date(overlapStart).getTime() + 8 * 24 * 60 * 60 * 1000).toISOString()
        : probeEnd
    const dates = eachDate(overlapStart, boundedEnd, input.candidate.timeZone)
    const sharesTime = dates.some((date) =>
      intervalsConflict(
        localIntervalsOnDate(input.candidate, date),
        localIntervalsOnDate({ ...other, timeZone: input.candidate.timeZone }, date)
      )
    )
    if (!sharesTime) continue
    const candidatePeople = new Set(
      resolveAssignmentSlots(input.candidate, overrides, overlapStart).map((slot) => slot.employeeId)
    )
    for (const participant of input.candidate.participants) {
      candidatePeople.add(participant.employeeId)
    }
    const otherPeople = new Set(
      resolveAssignmentSlots(other, overrides, overlapStart).map((slot) => slot.employeeId)
    )
    for (const participant of other.participants) otherPeople.add(participant.employeeId)
    for (const employeeId of candidatePeople) {
      if (!otherPeople.has(employeeId)) continue
      conflicts.push({
        employeeId,
        assignmentId: input.candidate.id,
        otherAssignmentId: other.id,
      })
    }
  }
  return conflicts
}

export type CalendarEntry = {
  assignmentId: string
  startsAt: string
  endsAt: string
  mode: OnCallAssignment["mode"]
  slots: OnCallSlot[]
}

export function expandOnCallCalendar(input: {
  from: string
  to: string
  assignments: readonly OnCallAssignment[]
  overrides: readonly OnCallOverride[]
}): CalendarEntry[] {
  const entries: CalendarEntry[] = []
  for (const assignment of input.assignments) {
    if (assignment.status === "finished") continue
    if (!rangesOverlap(assignment.startsAt, assignment.endsAt, input.from, input.to)) continue
    const dates = eachDate(input.from, input.to, assignment.timeZone)
    for (const date of dates) {
      for (const interval of localIntervalsOnDate(assignment, date)) {
        const start = interval.start > input.from ? interval.start : input.from
        const end = interval.end < input.to ? interval.end : input.to
        if (start >= end) continue
        entries.push({
          assignmentId: assignment.id,
          startsAt: start,
          endsAt: end,
          mode: assignment.mode,
          slots: resolveAssignmentSlots(assignment, input.overrides, start),
        })
      }
    }
  }
  entries.sort((left, right) => left.startsAt.localeCompare(right.startsAt))
  return entries
}
