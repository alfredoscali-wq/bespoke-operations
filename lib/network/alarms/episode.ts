import {
  isActiveNetworkAlarmStatus,
  type NetworkAlarmRecord,
} from "@/lib/network/alarms/contract"
import { networkAlarmMttrMs } from "@/lib/network/alarms/metrics"
import { formatNetworkHistoryDuration } from "@/lib/network/labels"

export const NETWORK_ALARM_EPISODE_DOWN_LABEL = "Equipo sin conexión"
export const NETWORK_ALARM_EPISODE_RECOVERED_LABEL = "Equipo recuperado"

export function networkAlarmEpisodeIsRecovered(
  status: NetworkAlarmRecord["status"]
): boolean {
  return status === "resolved"
}

export function networkAlarmEpisodeHeadline(
  status: NetworkAlarmRecord["status"]
): string {
  return networkAlarmEpisodeIsRecovered(status)
    ? NETWORK_ALARM_EPISODE_RECOVERED_LABEL
    : NETWORK_ALARM_EPISODE_DOWN_LABEL
}

export function networkAlarmEpisodeDurationLabel(
  alarm: Pick<NetworkAlarmRecord, "createdAt" | "resolvedAt" | "status">,
  nowMs?: number
): string {
  if (networkAlarmEpisodeIsRecovered(alarm.status)) {
    const mttrMs = networkAlarmMttrMs(alarm)
    return formatNetworkHistoryDuration(
      mttrMs == null ? null : Math.floor(mttrMs / 1000)
    )
  }
  if (nowMs == null) return formatNetworkHistoryDuration(null)
  const created = Date.parse(alarm.createdAt)
  if (!Number.isFinite(created)) return "—"
  return formatNetworkHistoryDuration(Math.max(0, Math.floor((nowMs - created) / 1000)))
}

export function networkAlarmUsesExistingEpisode(status: string): boolean {
  return isActiveNetworkAlarmStatus(status) || status === "resolved"
}
