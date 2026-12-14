import {
  networkAlarmEpisodeDurationLabel,
  networkAlarmEpisodeHeadline,
  networkAlarmEpisodeIsRecovered,
} from "@/lib/network/alarms/episode"
import type { NetworkAlarmDto } from "@/lib/network/alarms/contract"
import { resolveNetworkDeviceDisplayName } from "@/lib/network/devices/display-name"
import { formatNetworkTimestamp } from "@/lib/network/labels"
import type { NetworkDevice } from "@/lib/network/types"
import { cn } from "@/lib/utils"

export function deviceLabelForAlarm(
  device: NetworkDevice | undefined,
  deviceId: string
): string {
  if (!device) return deviceId
  return resolveNetworkDeviceDisplayName(device, deviceId)
}

export function NetworkAlarmEpisodeSummary({
  alarm,
  device,
  nowMs,
}: {
  alarm: NetworkAlarmDto
  device: NetworkDevice | undefined
  nowMs?: number
}) {
  const recovered = networkAlarmEpisodeIsRecovered(alarm.status)
  const name = deviceLabelForAlarm(device, alarm.deviceId)
  const ip = device?.managementIp
  const showIp = Boolean(ip) && ip !== name
  const duration = networkAlarmEpisodeDurationLabel(alarm, nowMs)

  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-2.5 shrink-0 rounded-full",
          recovered ? "bg-emerald-500" : "bg-red-500"
        )}
      />
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium">{name}</p>
        {showIp ? <p className="text-xs text-muted-foreground">{ip}</p> : null}
        <p
          className={cn(
            "text-base font-semibold",
            recovered ? "text-emerald-800 dark:text-emerald-300" : "text-red-700"
          )}
        >
          {networkAlarmEpisodeHeadline(alarm.status)}
        </p>
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>Caída: {formatNetworkTimestamp(alarm.createdAt)}</p>
          {recovered ? (
            <>
              <p>
                Recuperación:{" "}
                {formatNetworkTimestamp(alarm.resolvedAt)}
              </p>
              {duration !== "abierta" ? <p>Duración: {duration}</p> : null}
            </>
          ) : (
            <p className="tabular-nums">Sin conexión: {duration}</p>
          )}
        </div>
      </div>
    </div>
  )
}
