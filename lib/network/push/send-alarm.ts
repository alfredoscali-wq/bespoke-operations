import type { SupabaseClient } from "@supabase/supabase-js"
import { getMessaging } from "firebase-admin/messaging"

import type { NetworkAlarmRecord } from "@/lib/network/alarms/contract"
import { getFirebaseAdminApp } from "@/lib/firebase/admin"
import { firebaseAdminUnavailableMessage } from "@/lib/firebase/service-account"
import {
  dispatchNetworkAlarmPush,
  type AlarmPushMessenger,
  type NetworkAlarmPushDispatchResult,
} from "@/lib/network/push/dispatch"
import { fetchEnabledPushTokensForEmployees } from "@/lib/network/push/fetch-recipients"
import {
  claimNetworkAlarmRecoverySends,
  listNetworkAlarmNotificationRecipientStates,
  persistNetworkAlarmRecoveryNotificationSends,
  persistNetworkAlarmNotificationSends,
  type NetworkAlarmNotificationRecipientState,
} from "@/lib/network/push/persist-notifications"
import {
  buildNetworkAlarmPushPayload,
  buildNetworkAlarmRecoveryPushPayload,
} from "@/lib/network/push/payload"
import {
  selectNetworkAlarmPushRecipients,
  type NetworkAlarmPushCandidate,
  type NetworkAlarmPushRecipient,
} from "@/lib/network/push/recipients"

export type NetworkAlarmPushSendResult = NetworkAlarmPushDispatchResult & {
  attempted: boolean
  outcome:
    | "sent"
    | "no_recipients"
    | "firebase_unconfigured"
    | "firebase_unavailable"
    | "already_notified"
    | "error"
}

export type NotifyNetworkAlarmOpenedDeps = {
  loadCandidates?: (
    companyId: string
  ) => Promise<NetworkAlarmPushCandidate[]>
  recipients?: readonly NetworkAlarmPushRecipient[]
  resolveMessenger?: () => AlarmPushMessenger | null
}

export type NetworkAlarmRecoveryPushAlarm = {
  id: string
  companyId: string
  severity: string
  title: string
  message: string
}

export type NotifyNetworkAlarmRecoveredDeps = {
  loadRecipients?: (
    companyId: string,
    alarmId: string
  ) => Promise<NetworkAlarmNotificationRecipientState[]>
  loadTokens?: (
    companyId: string,
    employeeIds: readonly string[]
  ) => Promise<NetworkAlarmPushRecipient[]>
  resolveMessenger?: () => AlarmPushMessenger | null
}

export function createFirebasePushMessenger(): AlarmPushMessenger | null {
  const admin = getFirebaseAdminApp()
  if (admin.status !== "ready") {
    return null
  }

  const messaging = getMessaging(admin.app)
  return {
    async sendEach(messages) {
      const batch = await messaging.sendEach(messages)
      return {
        responses: batch.responses.map((response) => ({
          success: response.success,
          errorCode: response.error?.code ?? null,
        })),
      }
    },
  }
}

function emptyResult(
  outcome: NetworkAlarmPushSendResult["outcome"]
): NetworkAlarmPushSendResult {
  return {
    attempted: false,
    outcome,
    recipientCount: 0,
    sent: 0,
    failed: 0,
    invalidTokens: 0,
    results: [],
  }
}

function logPushOutcome(
  alarm: { id: string; companyId: string; severity: string },
  result: NetworkAlarmPushSendResult
) {
  const line = {
    alarmId: alarm.id,
    companyId: alarm.companyId,
    severity: alarm.severity,
    recipients: result.recipientCount,
    sent: result.sent,
    failed: result.failed,
    outcome: result.outcome,
  }
  if (
    result.outcome === "error" ||
    result.outcome === "firebase_unconfigured" ||
    result.outcome === "firebase_unavailable"
  ) {
    console.error("[network-push]", line)
    return
  }
  console.info("[network-push]", line)
}

function logPersistFailure(
  alarm: Pick<NetworkAlarmRecord, "id" | "companyId">,
  error: unknown
) {
  console.error("[network-push] Failed to persist alarm notifications.", {
    alarmId: alarm.id,
    companyId: alarm.companyId,
    message: error instanceof Error ? error.message : "unknown",
  })
}

async function persistNotificationAudit(
  client: SupabaseClient,
  alarm: Pick<NetworkAlarmRecord, "id" | "companyId">,
  input: {
    results: Array<{ employeeId: string; success: boolean; errorCode: string | null }>
    mode: "dispatched" | "not_attempted"
  }
) {
  try {
    await persistNetworkAlarmNotificationSends(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      results: input.results,
      mode: input.mode,
    })
  } catch (error) {
    logPersistFailure(alarm, error)
  }
}

export async function notifyNetworkAlarmOpened(
  client: SupabaseClient,
  alarm: Pick<
    NetworkAlarmRecord,
    "id" | "companyId" | "severity" | "title" | "message"
  >,
  deps: NotifyNetworkAlarmOpenedDeps = {}
): Promise<NetworkAlarmPushSendResult> {
  try {
    if (!deps.loadCandidates && !deps.recipients) {
      const { distributeNetworkAlarmOnCall } = await import(
        "@/lib/network/oncall/distribute"
      )
      return distributeNetworkAlarmOnCall(client, alarm, {
        resolveMessenger: deps.resolveMessenger,
      })
    }
    const recipients = deps.recipients
      ? [...deps.recipients]
      : selectNetworkAlarmPushRecipients(
          alarm.companyId,
          await deps.loadCandidates!(alarm.companyId)
        )

    if (recipients.length === 0) {
      return emptyResult("no_recipients")
    }

    const resolveMessenger = deps.resolveMessenger ?? createFirebasePushMessenger
    const messenger = resolveMessenger()
    if (!messenger) {
      await persistNotificationAudit(client, alarm, {
        mode: "not_attempted",
        results: recipients.map((recipient) => ({
          employeeId: recipient.userId,
          success: false,
          errorCode: null,
        })),
      })
      const result: NetworkAlarmPushSendResult = {
        attempted: false,
        outcome: "firebase_unconfigured",
        recipientCount: recipients.length,
        sent: 0,
        failed: 0,
        invalidTokens: 0,
        results: [],
      }
      console.error(
        "[network-push]",
        firebaseAdminUnavailableMessage("missing"),
        {
          alarmId: alarm.id,
          companyId: alarm.companyId,
          severity: alarm.severity,
          recipients: recipients.length,
        }
      )
      return result
    }

    try {
      const dispatched = await dispatchNetworkAlarmPush(
        recipients,
        buildNetworkAlarmPushPayload(alarm),
        messenger
      )
      await persistNotificationAudit(client, alarm, {
        mode: "dispatched",
        results: dispatched.results.map((item) => ({
          employeeId: item.userId,
          success: item.success,
          errorCode: item.errorCode,
        })),
      })
      const result: NetworkAlarmPushSendResult = {
        ...dispatched,
        attempted: true,
        outcome: "sent",
      }
      logPushOutcome(alarm, result)
      return result
    } catch {
      await persistNotificationAudit(client, alarm, {
        mode: "dispatched",
        results: recipients.map((recipient) => ({
          employeeId: recipient.userId,
          success: false,
          errorCode: "firebase_unavailable",
        })),
      })
      const result: NetworkAlarmPushSendResult = {
        attempted: true,
        outcome: "firebase_unavailable",
        recipientCount: recipients.length,
        sent: 0,
        failed: recipients.length,
        invalidTokens: 0,
        results: [],
      }
      console.error("[network-push] FCM send failed.", {
        alarmId: alarm.id,
        companyId: alarm.companyId,
        severity: alarm.severity,
        recipients: recipients.length,
      })
      return result
    }
  } catch {
    const result = emptyResult("error")
    console.error("[network-push] Failed to notify opened alarm.", {
      alarmId: alarm.id,
      companyId: alarm.companyId,
      severity: alarm.severity,
    })
    return result
  }
}

function dedupeRecoveryRecipients(
  recipients: readonly NetworkAlarmPushRecipient[],
  allowedEmployeeIds: ReadonlySet<string>
): NetworkAlarmPushRecipient[] {
  const seenTokens = new Set<string>()
  const selected: NetworkAlarmPushRecipient[] = []
  for (const recipient of recipients) {
    const pushToken = recipient.pushToken.trim()
    if (!pushToken || seenTokens.has(pushToken)) continue
    if (!allowedEmployeeIds.has(recipient.userId)) continue
    seenTokens.add(pushToken)
    selected.push({
      userId: recipient.userId,
      pushToken,
    })
  }
  return selected
}

async function persistRecoveryAudit(
  client: SupabaseClient,
  alarm: Pick<NetworkAlarmRecoveryPushAlarm, "id" | "companyId">,
  input: {
    results: Array<{ employeeId: string; success: boolean; errorCode: string | null }>
    mode: "dispatched" | "not_attempted"
  }
) {
  if (input.results.length === 0) return
  try {
    await persistNetworkAlarmRecoveryNotificationSends(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      results: input.results,
      mode: input.mode,
    })
  } catch (error) {
    logPersistFailure(alarm, error)
  }
}

export async function notifyNetworkAlarmRecovered(
  client: SupabaseClient,
  alarm: NetworkAlarmRecoveryPushAlarm,
  deps: NotifyNetworkAlarmRecoveredDeps = {}
): Promise<NetworkAlarmPushSendResult> {
  let claimedIds: string[] = []
  try {
    const states = deps.loadRecipients
      ? await deps.loadRecipients(alarm.companyId, alarm.id)
      : await listNetworkAlarmNotificationRecipientStates(client, {
          companyId: alarm.companyId,
          alarmId: alarm.id,
        })
    if (states.length === 0) return emptyResult("no_recipients")

    const pending = states.filter((state) => !state.recoverySendOutcome)
    if (pending.length === 0) return emptyResult("already_notified")

    claimedIds = await claimNetworkAlarmRecoverySends(client, {
      companyId: alarm.companyId,
      alarmId: alarm.id,
      employeeIds: pending.map((state) => state.employeeId),
    })
    if (claimedIds.length === 0) return emptyResult("already_notified")

    const pendingIds = claimedIds
    const allowed = new Set(pendingIds)
    const loaded = deps.loadTokens
      ? await deps.loadTokens(alarm.companyId, pendingIds)
      : await fetchEnabledPushTokensForEmployees(
          client,
          alarm.companyId,
          pendingIds
        )
    const recipients = dedupeRecoveryRecipients(loaded, allowed)
    const covered = new Set(recipients.map((recipient) => recipient.userId))
    const missing = pendingIds.filter((employeeId) => !covered.has(employeeId))
    const missingResults = missing.map((employeeId) => ({
      employeeId,
      success: false,
      errorCode: "no_device",
    }))

    if (recipients.length === 0) {
      await persistRecoveryAudit(client, alarm, {
        mode: "dispatched",
        results: missingResults,
      })
      return {
        attempted: true,
        outcome: "sent",
        recipientCount: 0,
        sent: 0,
        failed: missing.length,
        invalidTokens: 0,
        results: missing.map((userId) => ({
          userId,
          success: false,
          errorCode: "no_device",
        })),
      }
    }

    const resolveMessenger = deps.resolveMessenger ?? createFirebasePushMessenger
    const messenger = resolveMessenger()
    if (!messenger) {
      await persistRecoveryAudit(client, alarm, {
        mode: "not_attempted",
        results: recipients.map((recipient) => ({
          employeeId: recipient.userId,
          success: false,
          errorCode: null,
        })),
      })
      await persistRecoveryAudit(client, alarm, {
        mode: "dispatched",
        results: missingResults,
      })
      console.error(
        "[network-push]",
        firebaseAdminUnavailableMessage("missing"),
        {
          alarmId: alarm.id,
          companyId: alarm.companyId,
          severity: alarm.severity,
          recipients: recipients.length,
        }
      )
      return {
        attempted: false,
        outcome: "firebase_unconfigured",
        recipientCount: recipients.length,
        sent: 0,
        failed: 0,
        invalidTokens: 0,
        results: [],
      }
    }

    try {
      const dispatched = await dispatchNetworkAlarmPush(
        recipients,
        buildNetworkAlarmRecoveryPushPayload(alarm),
        messenger
      )
      await persistRecoveryAudit(client, alarm, {
        mode: "dispatched",
        results: [
          ...dispatched.results.map((item) => ({
            employeeId: item.userId,
            success: item.success,
            errorCode: item.errorCode,
          })),
          ...missingResults,
        ],
      })
      const result: NetworkAlarmPushSendResult = {
        ...dispatched,
        failed: dispatched.failed + missing.length,
        results: [
          ...dispatched.results,
          ...missing.map((userId) => ({
            userId,
            success: false,
            errorCode: "no_device",
          })),
        ],
        attempted: true,
        outcome: "sent",
      }
      logPushOutcome(alarm, result)
      return result
    } catch {
      await persistRecoveryAudit(client, alarm, {
        mode: "dispatched",
        results: [
          ...recipients.map((recipient) => ({
            employeeId: recipient.userId,
            success: false,
            errorCode: "firebase_unavailable",
          })),
          ...missingResults,
        ],
      })
      const result: NetworkAlarmPushSendResult = {
        attempted: true,
        outcome: "firebase_unavailable",
        recipientCount: recipients.length,
        sent: 0,
        failed: recipients.length + missing.length,
        invalidTokens: 0,
        results: [],
      }
      console.error("[network-push] FCM recovery send failed.", {
        alarmId: alarm.id,
        companyId: alarm.companyId,
        severity: alarm.severity,
        recipients: recipients.length,
      })
      return result
    }
  } catch {
    if (claimedIds.length > 0) {
      await persistRecoveryAudit(client, alarm, {
        mode: "dispatched",
        results: claimedIds.map((employeeId) => ({
          employeeId,
          success: false,
          errorCode: "send_failed",
        })),
      })
    }
    const result = emptyResult("error")
    console.error("[network-push] Failed to notify recovered alarm.", {
      alarmId: alarm.id,
      companyId: alarm.companyId,
      severity: alarm.severity,
    })
    return result
  }
}
