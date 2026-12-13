/** Standard MIB-2 system group. Shared by OLT SNMP collectors. */

export const SNMP_SYS_DESCR = "1.3.6.1.2.1.1.1.0"
export const SNMP_SYS_OBJECT_ID = "1.3.6.1.2.1.1.2.0"
export const SNMP_SYS_UPTIME = "1.3.6.1.2.1.1.3.0"
export const SNMP_SYS_CONTACT = "1.3.6.1.2.1.1.4.0"
export const SNMP_SYS_NAME = "1.3.6.1.2.1.1.5.0"
export const SNMP_SYS_LOCATION = "1.3.6.1.2.1.1.6.0"

export const SNMP_SYSTEM_OIDS = [
  SNMP_SYS_DESCR,
  SNMP_SYS_OBJECT_ID,
  SNMP_SYS_UPTIME,
  SNMP_SYS_NAME,
  SNMP_SYS_LOCATION,
] as const
