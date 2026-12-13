import type { NetworkAlarmDto } from "@/lib/network/alarms/contract"

export type MobileNetworkAlarmReception = {
  level: number
  confirmedAt: string | null
}

export type MobileNetworkAlarm = {
  id: string
  deviceId: string
  severity: NetworkAlarmDto["severity"]
  status: NetworkAlarmDto["status"]
  title: string
  message: string
  createdAt: string
  seenAt: string | null
  acknowledgedAt: string | null
  resolvedAt: string | null
  notifiedLevel: number | null
  confirmedAt: string | null
  canConfirmReception: boolean
}

export function mapMobileNetworkAlarm(
  alarm: NetworkAlarmDto,
  reception?: MobileNetworkAlarmReception | null
): MobileNetworkAlarm {
  const confirmedAt = reception?.confirmedAt ?? null
  return {
    id: alarm.id,
    deviceId: alarm.deviceId,
    severity: alarm.severity,
    status: alarm.status,
    title: alarm.title,
    message: alarm.message,
    createdAt: alarm.createdAt,
    seenAt: alarm.seenAt,
    acknowledgedAt: alarm.acknowledgedAt,
    resolvedAt: alarm.resolvedAt,
    notifiedLevel: reception?.level ?? null,
    confirmedAt,
    canConfirmReception: Boolean(
      reception && confirmedAt == null && alarm.status !== "resolved"
    ),
  }
}
