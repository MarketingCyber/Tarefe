import "server-only";
import { prisma } from "@/lib/db";
import { ONE_CONTRACT } from "@/lib/crm/doc-inbox/match";
import { isPolicy } from "@/lib/crm/doc-inbox/summary";

/** The policy number printed next to «Versicherungsschein / Police / Vertrag» in the letter, if any. */
export function policyNumber(numbers: string[]) {
  const pick = numbers.find((n) => /versicherungsschein|police|vertrag/i.test(n.split(":")[0])) ?? null;
  const value = pick?.slice(pick.indexOf(":") + 1).trim() ?? "";
  return value.length >= 4 ? value : null;
}

/**
 * «ثبت بیمه‌نامه‌های تازه» (owner 2026-12-11): waiting letters that are a policy (or its re-issue / Nachtrag), whose
 * customer is certain, whose customer has exactly ONE contract with the letter's insurer and kind, where that contract
 * has no contract number yet in the CRM and the letter prints one. Filing them writes that number into the contract,
 * so later letters for it match by number. Separate from «ثبت همه مطمئن‌ها» (number already in the CRM).
 */
export async function newPolicyIds(): Promise<string[]> {
  const rows = await prisma.inboxDocument.findMany({
    where: { status: "PENDING", confidence: "product", reason: ONE_CONTRACT, contractNumber: null, contractCrmId: { not: null }, customerCrmId: { not: null } },
    select: { id: true, summary: true, numbers: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.filter((d) => isPolicy(d.summary) && policyNumber(d.numbers)).map((d) => d.id);
}
