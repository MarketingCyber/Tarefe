import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessPipeline } from "@/lib/permissions";
import { assignableUsers, writeMode } from "@/lib/dynamics/write";
import { shown } from "@/components/crm/customer/OldCrmParts";
import { AssignForm } from "@/components/crm/customer/CrmEditForms";
import { RecordShare } from "@/components/crm/TaskPeople";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * «مسئول: … · واگذاری / اشتراک» at the top of a customer / contract / lead / ticket page (owner 2026-12-11: «where are
 * the assign and share options?» — they were only in the folded edit panel at the bottom). Same writes as there:
 * Dynamics assign / GrantAccess, which moves / shares the related calls, appointments (and a customer's tickets) along.
 */
export async function OwnerShareHeader({ entity, id, data, returnPath }: { entity: "contact" | "opportunity" | "lead" | "incident"; id: string; data: Record<string, unknown>; returnPath: string }) {
  const { t } = await getOpsI18n();
  const mode = writeMode();
  const session = await auth();
  const owner = shown(data, "ownerid") ?? "—";
  const canWrite = mode !== "off" && !!session?.user && canAccessPipeline(session.user.role);
  const [users, shares] = canWrite
    ? await Promise.all([assignableUsers(), prisma.crmShare.findMany({ where: { entity, crmId: id.toLowerCase() }, select: { crmUserId: true } })])
    : [[], []];
  const shared = shares.map((s) => users.find((u) => u.id === s.crmUserId.toLowerCase())).filter((u): u is { id: string; name: string } => !!u);
  const ownerId = typeof data._ownerid_value === "string" ? data._ownerid_value.toLowerCase() : null;
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2 text-sm">
      <span className="text-secondary">{t("مسئول:")}</span>
      <span className="font-medium text-purple-900">{owner}</span>
      {shared.length > 0 && <span className="text-xs text-secondary">{t("به اشتراک با:")} {shared.map((s) => s.name).join("، ")}</span>}
      {canWrite && (
        <details className="group">
          <summary className="cursor-pointer list-none rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-medium text-purple-900 hover:border-purple-600 group-open:border-purple-600 [&::-webkit-details-marker]:hidden">
            {t("واگذاری / اشتراک")}
          </summary>
          <div className="mt-2 w-96 max-w-full space-y-3 rounded-xl border border-border bg-tint/50 p-3">
            <AssignForm entity={entity} id={id} returnPath={returnPath} dry={mode === "dry"} users={users} ownerId={ownerId} />
            <RecordShare entity={entity} id={id} users={users} shared={shared} ownerId={ownerId} returnPath={returnPath} dry={mode === "dry"} />
          </div>
        </details>
      )}
    </div>
  );
}
