import { crmGet } from "@/lib/dynamics/client";
import { CRM_TABLES } from "@/lib/dynamics/sync";
import { prisma } from "@/lib/db";

/**
 * A record's change history ("Audit History" in the old CRM, sales team 2026-11-28): who changed which field, when,
 * from what to what. Read live from Dynamics (read-only), two calls:
 *  - `audits` (who, when, which operation, which columns) — Dynamics requires the objecttypecode condition;
 *  - `RetrieveRecordChangeHistory` (old / new values), same order, newest first.
 * The two lists are paired by position; a pair whose number of changed columns doesn't match is shown without values.
 */
const F = "@OData.Community.Display.V1.FormattedValue";

export type AuditChange = { field: string; label: string; from: string | null; to: string | null };
export type AuditEntry = { id: string; at: string; by: string; action: string; changes: AuditChange[] };

type AuditRow = { auditid: string; createdon: string; attributemask: string | null; [k: string]: unknown };
type Detail = { OldValue?: Record<string, unknown>; NewValue?: Record<string, unknown> };

function values(v: Record<string, unknown> | undefined) {
  const out = new Map<string, string | null>();
  if (!v) return out;
  for (const [k, raw] of Object.entries(v)) {
    if (k.startsWith("@") || k.includes("@")) continue;
    const name = k.replace(/^_(.+)_value$/, "$1");
    const shown = v[`${k}${F}`];
    out.set(name, shown !== undefined ? String(shown) : raw === null || raw === undefined ? null : String(raw));
  }
  return out;
}

export async function recordHistory(entity: string, id: string, count = 30): Promise<AuditEntry[]> {
  const table = CRM_TABLES.find((t) => t.name === entity);
  if (!table || !/^[0-9a-f-]{36}$/i.test(id)) return [];
  const [audits, history, labels] = await Promise.all([
    crmGet<{ value: AuditRow[] }>(
      `audits?$select=createdon,_userid_value,operation,action,attributemask&$filter=objecttypecode eq '${entity}' and _objectid_value eq ${id}&$orderby=createdon desc&$top=${count}`,
    ),
    crmGet<{ AuditDetailCollection: { AuditDetails: Detail[] } }>(
      `RetrieveRecordChangeHistory(Target=@t,PagingInfo=@p)?@t=${encodeURIComponent(`{'@odata.id':'${table.set}(${id})'}`)}&@p=${encodeURIComponent(JSON.stringify({ PageNumber: 1, Count: count, ReturnTotalRecordCount: false }))}`,
    ),
    prisma.crmField.findMany({ where: { entity }, select: { name: true, label: true } }),
  ]);
  const labelOf = new Map(labels.map((l) => [l.name, l.label]));
  const details = history.AuditDetailCollection?.AuditDetails ?? [];
  return audits.value.map((a, i) => {
    const d = details[i];
    const before = values(d?.OldValue);
    const after = values(d?.NewValue);
    const fields = [...new Set([...before.keys(), ...after.keys()])];
    const masked = (a.attributemask ?? "").split(",").filter(Boolean).length;
    const paired = !!d && (masked === 0 || fields.length === masked || Math.abs(fields.length - masked) <= 1);
    return {
      id: a.auditid,
      at: a.createdon,
      by: String(a[`_userid_value${F}`] ?? "—"),
      action: String(a[`action${F}`] ?? a[`operation${F}`] ?? ""),
      changes: paired ? fields.map((f) => ({ field: f, label: labelOf.get(f) ?? f, from: before.get(f) ?? null, to: after.get(f) ?? null })) : [],
    };
  });
}
