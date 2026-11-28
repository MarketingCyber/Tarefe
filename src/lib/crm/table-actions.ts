"use server";

import { auth } from "@/lib/auth";
import { canAccessPipeline } from "@/lib/permissions";
import { columnValuesFor, TABLES, type TableId } from "@/lib/crm/table-query";

/** The checklist values of one column of an old-CRM list (ColumnMenu). Pipeline staff only. */
export async function columnValues(table: string, col: string, search: string, query = ""): Promise<{ v: string; n: number }[]> {
  const session = await auth();
  if (!canAccessPipeline(session?.user?.role)) return [];
  if (!(table in TABLES)) return [];
  const current: Record<string, string[]> = {};
  for (const [k, v] of new URLSearchParams(String(query).slice(0, 4000))) (current[k] ??= []).push(v);
  return columnValuesFor(table as TableId, col, String(search ?? "").slice(0, 100), current);
}
