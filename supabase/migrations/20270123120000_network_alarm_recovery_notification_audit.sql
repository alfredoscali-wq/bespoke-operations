-- Recovery push audit for an existing offline alarm.
-- Reuses network_alarm_notifications (one row per original recipient).
-- Does not add recipients, alarms, event types, or monitoring columns.
-- NULL recovery_* means the recovery push has not been reserved yet.
-- reserved is the in-flight claim. It is not an original recipient state.

ALTER TABLE public.network_alarm_notifications
  ADD COLUMN recovery_send_outcome text,
  ADD COLUMN recovery_error_code text,
  ADD COLUMN recovery_attempted_at timestamptz,
  ADD COLUMN recovery_sent_at timestamptz,
  ADD CONSTRAINT network_alarm_notifications_recovery_outcome_check
    CHECK (
      recovery_send_outcome IS NULL
      OR recovery_send_outcome IN ('reserved', 'sent', 'failed', 'not_attempted')
    ),
  ADD CONSTRAINT network_alarm_notifications_recovery_sent_consistency
    CHECK (
      recovery_send_outcome IS NULL
      OR (recovery_send_outcome = 'sent' AND recovery_sent_at IS NOT NULL)
      OR (recovery_send_outcome <> 'sent' AND recovery_sent_at IS NULL)
    ),
  ADD CONSTRAINT network_alarm_notifications_recovery_attempt_consistency
    CHECK (
      recovery_send_outcome IS NULL
      OR (recovery_send_outcome = 'not_attempted' AND recovery_attempted_at IS NULL)
      OR (
        recovery_send_outcome <> 'not_attempted'
        AND recovery_attempted_at IS NOT NULL
      )
    );

COMMENT ON COLUMN public.network_alarm_notifications.recovery_send_outcome IS
  'Recovery push for an original recipient (send_outcome sent, failed or not_attempted). NULL until claimed. reserved is the conditional claim taken before FCM. sent, failed and not_attempted are the final delivery. Does not replace send_outcome.';

COMMENT ON COLUMN public.network_alarm_notifications.recovery_error_code IS
  'Sanitized FCM or delivery error for the recovery push. Never a token.';
