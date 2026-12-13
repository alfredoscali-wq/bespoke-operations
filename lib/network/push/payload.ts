import type { NetworkAlarmRecord } from "@/lib/network/alarms/contract"

export const NETWORK_ALARM_PUSH_TYPE = "network_alarm"

export type NetworkAlarmPushDataPayload = {
  type: typeof NETWORK_ALARM_PUSH_TYPE
  alarmId: string
  companyId: string
  severity: string
  title: string
  message: string
}

export function buildNetworkAlarmPushPayload(
  alarm: Pick<
    NetworkAlarmRecord,
    "id" | "companyId" | "severity" | "title" | "message"
  >
): NetworkAlarmPushDataPayload {
  return {
    type: NETWORK_ALARM_PUSH_TYPE,
    alarmId: alarm.id,
    companyId: alarm.companyId,
    severity: alarm.severity,
    title: alarm.title,
    message: alarm.message,
  }
}

const OFFLINE_TITLE_SUFFIX = " offline"
const OFFLINE_MESSAGE_SUFFIX = " pasó a offline."

export function networkAlarmRecoveryTitle(title: string): string {
  const trimmed = title.trim()
  if (trimmed.endsWith(OFFLINE_TITLE_SUFFIX)) {
    return `${trimmed.slice(0, -OFFLINE_TITLE_SUFFIX.length)} recuperó conexión`
  }
  return "Equipo recuperó conexión"
}

export function networkAlarmRecoveryMessage(message: string): string {
  const trimmed = message.trim()
  if (trimmed.endsWith(OFFLINE_MESSAGE_SUFFIX)) {
    return `${trimmed.slice(0, -OFFLINE_MESSAGE_SUFFIX.length)} recuperó conexión.`
  }
  return "El equipo recuperó conexión."
}

export function buildNetworkAlarmRecoveryPushPayload(
  alarm: Pick<NetworkAlarmRecord, "id" | "companyId" | "title" | "message"> & {
    severity: string
  }
): NetworkAlarmPushDataPayload {
  return {
    type: NETWORK_ALARM_PUSH_TYPE,
    alarmId: alarm.id,
    companyId: alarm.companyId,
    severity: alarm.severity,
    title: networkAlarmRecoveryTitle(alarm.title),
    message: networkAlarmRecoveryMessage(alarm.message),
  }
}
