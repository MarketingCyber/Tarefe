import { prisma } from "@/lib/db";

/**
 * Old-CRM records of one kind that colleagues shared with this CRM user (crm_shares). A list filtered to someone
 * («مسئول» / «… من») shows these too, as Dynamics' own views do (2026-12-11). The mirror keeps ids in either case.
 */
export async function sharedWith(crmUserId: string, entity: string): Promise<string[]> {
  const rows = await prisma.crmShare.findMany({ where: { crmUserId: crmUserId.toLowerCase(), entity }, select: { crmId: true } });
  return rows.flatMap((r) => [r.crmId, r.crmId.toUpperCase()]);
}
