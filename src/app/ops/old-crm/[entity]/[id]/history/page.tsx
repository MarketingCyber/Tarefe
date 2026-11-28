import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessPipeline } from "@/lib/permissions";
import { isMirroredTable } from "@/lib/dynamics/view";
import { recordHistory, type AuditEntry } from "@/lib/dynamics/audit";
import { CrmError } from "@/lib/dynamics/client";
import { BackLink } from "@/components/crm/BackLink";
import { Panel } from "@/components/crm/Panel";
import { RecordName } from "@/components/crm/RecordName";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * «تاریخچه تغییرات» of an old-CRM record — the old CRM's Audit History (sales team 2026-11-28): who changed which
 * field when, old → new (e.g. who changed a customer's IBAN). Read live from Dynamics each time; nothing is copied.
 */
export const dynamic = "force-dynamic";

const PAGE = 30;

export default async function RecordHistoryPage({ params, searchParams }: { params: Promise<{ entity: string; id: string }>; searchParams: Promise<{ n?: string }> }) {
  const { t, intl } = await getOpsI18n();
  const session = await auth();
  if (!canAccessPipeline(session?.user?.role)) redirect("/ops");
  const { entity, id } = await params;
  if (!isMirroredTable(entity)) notFound();
  const record = await prisma.crmRecord.findUnique({ where: { entity_crmId: { entity, crmId: id } }, select: { data: true } });
  if (!record) notFound();
  const count = Math.min(200, Math.max(PAGE, Number((await searchParams).n) || PAGE));

  let entries: AuditEntry[] = [];
  let error: string | null = null;
  try {
    entries = await recordHistory(entity, id, count);
  } catch (e) {
    error = e instanceof CrmError && e.status === 0 ? t("CRM قدیم در دسترس نیست، کمی بعد دوباره امتحان کنید.") : t("تاریخچه از CRM قدیم خوانده نشد.");
  }
  const when = (iso: string) => new Date(iso).toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
  const back = entity === "contact" ? `/ops/customers/${id}` : entity === "opportunity" ? `/ops/contracts/${id}` : entity === "lead" ? `/ops/leads/${id}` : entity === "incident" ? `/ops/tickets/${id}` : `/ops/old-crm/${entity}/${id}`;

  return (
    <div className="container-page py-8">
      <BackLink fallback={back} />
      <h1 className="text-2xl font-bold text-purple-900">
        {t("تاریخچه تغییرات")} — <RecordName entity={entity} data={record.data as Record<string, unknown>} />
      </h1>
      <p className="mt-1 max-w-[80ch] text-sm text-secondary">{t("هر تغییری که در CRM قدیم روی این رکورد ثبت شده: چه کسی، چه زمانی، کدام فیلد، از چه به چه. مستقیم از CRM قدیم خوانده می‌شود.")}</p>

      {error ? (
        <p className="mt-6 rounded-xl bg-danger-bg px-4 py-3 text-sm text-danger">{error}</p>
      ) : entries.length === 0 ? (
        <p className="mt-6 rounded-xl border border-border bg-white p-4 text-sm text-secondary">{t("تغییری ثبت نشده است.")}</p>
      ) : (
        <div className="mt-6 space-y-3">
          {entries.map((e) => (
            <Panel
              key={e.id}
              title={
                <span className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span>{e.by}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-secondary">{e.action}</span>
                </span>
              }
              aside={<span className="text-xs text-secondary">{when(e.at)}</span>}
              bodyClassName="p-0"
            >
              {e.changes.length === 0 ? (
                <p className="px-4 py-3 text-xs text-secondary">{t("جزئیات فیلدها برای این تغییر در دسترس نیست.")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-secondary">
                      <th className="w-1/4 px-4 py-2 text-start font-medium">{t("فیلد")}</th>
                      <th className="px-4 py-2 text-start font-medium">{t("مقدار قبلی")}</th>
                      <th className="px-4 py-2 text-start font-medium">{t("مقدار جدید")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.changes.map((c) => (
                      <tr key={c.field} className="border-b border-border last:border-0 align-top">
                        <td className="px-4 py-2 font-medium text-purple-900">{c.label}</td>
                        <td className="px-4 py-2 text-secondary [overflow-wrap:anywhere]">
                          <bdi>{c.from ?? "—"}</bdi>
                        </td>
                        <td className="px-4 py-2 font-semibold text-body [overflow-wrap:anywhere]">
                          <bdi>{c.to ?? "—"}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          ))}
          {entries.length >= count && count < 200 && (
            <a href={`?n=${count + PAGE}`} className="inline-block text-sm font-medium text-purple-600 hover:underline">
              {t("تغییرات قدیمی‌تر")}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
