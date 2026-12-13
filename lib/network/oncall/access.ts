import type { SessionUser } from "@/lib/auth/types"
import { isAdministradorSessionUser } from "@/lib/roles/web-module-access"

export function canManageNetworkOnCall(
  sessionUser: Pick<SessionUser, "systemRole" | "roleCode"> | null | undefined
): boolean {
  return isAdministradorSessionUser(sessionUser)
}

export function sessionCompanyId(
  sessionUser: Pick<SessionUser, "companyId"> | null | undefined
): string {
  return sessionUser?.companyId?.trim() ?? ""
}

export function rejectClientCompany(requestedCompanyId: unknown, sessionCompanyId: string): boolean {
  if (typeof requestedCompanyId !== "string") return false
  const requested = requestedCompanyId.trim()
  return requested.length > 0 && requested !== sessionCompanyId
}
