import type { SupabaseClient } from "@supabase/supabase-js"

import { ADMINISTRATOR_ROLE_CODE } from "@/lib/roles/role-utils"

type EmployeeRow = {
  id: string
  system_role: string | null
  role_id: string | null
  employment_status: string | null
}

export async function listNetworkAdministratorIds(
  client: SupabaseClient,
  companyId: string
): Promise<string[]> {
  const company = companyId.trim()
  if (!company) return []
  const { data, error } = await client
    .from("employees")
    .select("id, system_role, role_id, employment_status")
    .eq("company_id", company)
    .is("deleted_at", null)
    .eq("employment_status", "active")
  if (error) throw new Error(error.message)

  const employees = (data ?? []) as EmployeeRow[]
  const roleIds = [
    ...new Set(employees.map((employee) => employee.role_id).filter((id): id is string => Boolean(id))),
  ]
  const codes = new Map<string, string>()
  if (roleIds.length > 0) {
    const { data: roles, error: roleError } = await client
      .from("company_roles")
      .select("id, code")
      .eq("company_id", company)
      .in("id", roleIds)
    if (roleError) throw new Error(roleError.message)
    for (const role of roles ?? []) {
      if (role.code) codes.set(role.id, role.code)
    }
  }

  return employees
    .filter((employee) => {
      const roleCode = employee.role_id ? codes.get(employee.role_id) ?? null : null
      return employee.system_role === "administrador" || roleCode === ADMINISTRATOR_ROLE_CODE
    })
    .map((employee) => employee.id)
    .sort()
}
