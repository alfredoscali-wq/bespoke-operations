const WEEKDAY_BY_NAME: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
}

export type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  isoWeekday: number
  date: string
  minuteOfDay: number
}

export function zonedParts(iso: string, timeZone: string): ZonedParts {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    throw new Error("Fecha inválida.")
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ""
  const year = Number(value("year"))
  const month = Number(value("month"))
  const day = Number(value("day"))
  const hour = Number(value("hour"))
  const minute = Number(value("minute"))
  const isoWeekday = WEEKDAY_BY_NAME[value("weekday")]
  if (!isoWeekday || [year, month, day, hour, minute].some((part) => Number.isNaN(part))) {
    throw new Error("No se pudo interpretar el horario de la guardia.")
  }
  return {
    year,
    month,
    day,
    hour,
    minute,
    isoWeekday,
    date: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    minuteOfDay: hour * 60 + minute,
  }
}

export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day + days))
  return utc.toISOString().slice(0, 10)
}

export function previousIsoWeekday(isoWeekday: number): number {
  return isoWeekday === 1 ? 7 : isoWeekday - 1
}

export function zonedLocalToUtc(date: string, minuteOfDay: number, timeZone: string): string {
  const [year, month, day] = date.split("-").map(Number)
  const hour = Math.floor(minuteOfDay / 60)
  const minute = minuteOfDay % 60
  let utc = Date.UTC(year, month - 1, day, hour, minute)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedParts(new Date(utc).toISOString(), timeZone)
    const observed = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
    const desired = Date.UTC(year, month - 1, day, hour, minute)
    const delta = desired - observed
    if (delta === 0) return new Date(utc).toISOString()
    utc += delta
  }
  return new Date(utc).toISOString()
}

export function rangesOverlap(
  leftStart: string,
  leftEnd: string | null,
  rightStart: string,
  rightEnd: string | null
): boolean {
  const leftTo = leftEnd ?? "9999-12-31T00:00:00.000Z"
  const rightTo = rightEnd ?? "9999-12-31T00:00:00.000Z"
  return leftStart < rightTo && rightStart < leftTo
}

export function instantInRange(
  at: string,
  startsAt: string,
  endsAt: string | null
): boolean {
  return at >= startsAt && (endsAt == null || at < endsAt)
}
