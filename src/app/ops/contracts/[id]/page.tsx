import { Panel } from "@/components/crm/Panel";
import Link from "next/link";
import { CrmEditPanel } from "@/components/crm/customer/CrmEditPanel";
import { assignableUsers, writeMode } from "@/lib/dynamics/write";
import { AssignForm } from "@/components/crm/customer/CrmEditForms";
import { JumpToNote } from "@/components/crm/customer/JumpToNote";
import { AddNoteForm } from "@/components/crm/customer/CrmWriteForms";
import { notFound, redirect } from "next/navigation";
import { ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import { auth } from "@/lib/auth";
import { canAccessPipeline } from "@/lib/permissions";
import { isGuid } from "@/lib/dynamics/identity";
import { loadWithRelated } from "@/lib/crm/record360";
import { TABLE_LABELS } from "@/lib/dynamics/view";
import { Badge } from "@/components/shared/Badge";
import { FilterChip, HISTORY_TYPES, HistoryItem, TicketCard, happenedAt, shown, shownDate, statusFa } from "@/components/crm/customer/OldCrmParts";

import { getOpsI18n } from "@/lib/ops-i18n/server";
import { BackLink } from "@/components/crm/BackLink";
import { RecordName } from "@/components/crm/RecordName";
import { CrmFormSections } from "@/components/crm/CrmFormSections";
/**
 * Contract 360 — one old-CRM contract (Dynamics opportunity) with its key facts and everything filed on it:
 * tickets, the merged history (e-mails, calls, tasks, appointments, notes) and other records (points retired, owner 2026-11-28). Read-only
 * until write-back to Dynamics exists; «ویرایش در Dynamics» opens the record there.
 */
export const dynamic = "force-dynamic";

const DYNAMICS_RECORD = (id: string) => `http://tarefe.online/Tarefe/main.aspx?etn=opportunity&pagetype=entityrecord&id=${id}`;
const OWN_SECTION = new Set(["incident", "new_points", ...Object.keys(HISTORY_TYPES)]);

/** Whole days from now until `date` (negative when it has passed). */
function daysUntil(date: Date) {
  return Math.ceil((date.getTime() - new Date().getTime()) / 86_400_000);
}


export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ history?: string }> }) {
  const { t, tn, intl } = await getOpsI18n();
  const session = await auth();
  if (!canAccessPipeline(session?.user?.role)) redirect("/ops");
  const { id } = await params;
  const { history } = await searchParams;
  if (!isGuid(id)) notFound();

  const loaded = await loadWithRelated("opportunity", id);
  if (!loaded) notFound();
  const { record: contract, related } = loaded;
  const d = contract.data;
  const self = `/ops/contracts/${contract.crmId}`;

  const customerId = typeof d._customerid_value === "string" ? d._customerid_value : null;
  const deadline = typeof d.new_datelaqve === "string" ? new Date(d.new_datelaqve) : null;
  const cancelled = typeof d.new_cancellation_date === "string" || Number(d.statecode) === 2;
  const daysLeft = deadline ? daysUntil(deadline) : null;

  const tickets = related.incident ?? [];
  const historyAll = Object.keys(HISTORY_TYPES)
    .flatMap((t) => related[t] ?? [])
    .sort((a, b) => happenedAt(b) - happenedAt(a));
  const historyShown = history && HISTORY_TYPES[history] ? historyAll.filter((r) => r.entity === history) : historyAll;
  const others = Object.entries(related).filter(([entity]) => !OWN_SECTION.has(entity));

  const writes = writeMode();
  const customerName = shown(d, "customerid");
  // Owner in the header with «واگذاری» next to it (operators 2026-12-11: «how do we assign a contract?» — the form was
  // only inside the folded «ویرایش در CRM قدیم» panel).
  const ownerId = typeof d._ownerid_value === "string" ? d._ownerid_value.toLowerCase() : null;
  const users = writes !== "off" ? await assignableUsers() : [];

  return (
    <div className="container-page py-8">
      {/* Back returns to wherever the user came from (customer, list, ticket…); without history: the customer, else the list. */}
      <BackLink fallback={customerId ? `/ops/customers/${customerId}` : "/ops/contracts"} />

      <header className="rounded-2xl border border-border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-purple-900">{shown(d, "name") ?? t("قرارداد بدون عنوان")}</h1>
              {shown(d, "new_step") && <Badge tone={cancelled ? "neutral" : "purple"}>{shown(d, "new_step")}</Badge>}
              {shown(d, "statuscode") && <Badge>{tn(statusFa(shown(d, "statuscode")))}</Badge>}
            </div>
            <p className="mt-1 text-sm text-secondary">{[shown(d, "new_category"), shown(d, "parentaccountid"), shown(d, "new_contract_company")].filter(Boolean).join(" · ")}</p>
            {customerId && (
              <p className="mt-2 text-sm">
                <span className="text-secondary">{t("مشتری:")} </span>
                <Link href={`/ops/customers/${customerId}`} className="font-medium text-purple-900 hover:text-purple-600 hover:underline">
                  {customerName ?? t("مشاهده مشتری")}
                </Link>
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-secondary">{t("مسئول:")}</span>
              <span className="font-medium text-purple-900">{shown(d, "ownerid") ?? "—"}</span>
              {writes !== "off" && (
                <details className="group">
                  <summary className="cursor-pointer list-none rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-medium text-purple-900 hover:border-purple-600 group-open:border-purple-600 [&::-webkit-details-marker]:hidden">
                    {t("واگذاری")}
                  </summary>
                  <div className="mt-2 w-80 max-w-full rounded-xl border border-border bg-tint/50 p-3">
                    <AssignForm entity="opportunity" id={contract.crmId} returnPath={self} dry={writes === "dry"} users={users} ownerId={ownerId} />
                  </div>
                </details>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {writes !== "off" && (
              <JumpToNote />
            )}
            <Link href={`/ops/old-crm/opportunity/${contract.crmId}`} className="press rounded-full border border-border-strong px-3 py-1.5 text-xs font-medium text-purple-900 hover:border-purple-600">
              {t("فرم کامل در CRM قدیم")}
            </Link>
            <Link href={`/ops/old-crm/opportunity/${contract.crmId}/history`} className="press rounded-full border border-border-strong px-3 py-1.5 text-xs font-medium text-purple-900 hover:border-purple-600">
              {t("تاریخچه تغییرات")}
            </Link>
            <a
              href={DYNAMICS_RECORD(contract.crmId)}
              target="_blank"
              rel="noreferrer"
              className="press inline-flex items-center gap-1 rounded-full border border-border-strong px-3 py-1.5 text-xs font-medium text-purple-900 hover:border-purple-600"
            >
              {t("ویرایش در Dynamics")}
              <ArrowSquareOut size={12} />
            </a>
          </div>
        </div>

        {deadline && !cancelled && (
          <div
            className={`mt-4 inline-flex items-baseline gap-2 rounded-xl px-3 py-2 text-sm ${daysLeft !== null && daysLeft < 0 ? "bg-danger-bg text-danger" : daysLeft !== null && daysLeft <= 30 ? "bg-warning-bg text-warning" : "bg-tint text-body"}`}
          >
            <span className="font-medium">{t("مهلت لغو: {date}", { date: shownDate(d, "new_datelaqve", false, intl) })}</span>
            {daysLeft !== null && (
              <span className="text-xs">
                {daysLeft < 0 ? t("{n} روز گذشته", { n: (-daysLeft).toLocaleString(intl) }) : daysLeft === 0 ? t("امروز") : t("{n} روز مانده", { n: daysLeft.toLocaleString(intl) })}
              </span>
            )}
          </div>
        )}
      </header>

      {/* Two columns like the old CRM's form: the contract on one side, notes and activities on the other. */}
      <div className="mt-4 grid items-start gap-4 @3xl:grid-cols-5">
        <div className="space-y-4 @3xl:col-span-3">
          {/* The old CRM's own form: same sections, order and labels (owner 2026-11-28). */}
          <CrmFormSections entity="opportunity" data={d} skip={["name", "customerid", "new_step"]} />

          <Panel title={t("تیکت‌های این قرارداد ({n})", { n: tickets.length.toLocaleString(intl) })}>
            <div className="mt-3 space-y-2">{tickets.length ? tickets.map((r) => <TicketCard key={r.crmId} r={r} />) : <Empty />}</div>
          </Panel>

          {others.length > 0 && (
            <Panel title={t("سایر سوابق")}>
              <div className="space-y-4">
                {others.map(([entity, rows]) => (
                  <div key={entity}>
                    <p className="text-xs font-medium text-secondary">
                      {t(TABLE_LABELS[entity] ?? entity)} ({rows.length.toLocaleString(intl)})
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {rows.slice(0, 5).map((r) => (
                        <li key={r.crmId}>
                          <Link
                            href={r.entity === "opportunity" ? `/ops/contracts/${r.crmId}` : `/ops/old-crm/${entity}/${r.crmId}`}
                            className="text-sm text-purple-900 hover:text-purple-600 hover:underline"
                          >
                            <RecordName entity={entity} data={r.data} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <CrmEditPanel entity="opportunity" id={contract.crmId} data={d} state={Number(d.statecode)} returnPath={self} folded />
        </div>

        <Panel title={t("یادداشت‌ها و فعالیت‌ها ({n})", { n: historyAll.length.toLocaleString(intl) })} className="@3xl:col-span-2">
          {writes !== "off" && (
            <div className="mt-3">
              <AddNoteForm entity="opportunity" id={contract.crmId} returnPath={self} dry={writes === "dry"} anchor="note" />
            </div>
          )}
          <div className="mb-4 mt-4 flex flex-wrap gap-1.5">
            <FilterChip href={self} active={!history}>
              {t("همه")}
            </FilterChip>
            {Object.entries(HISTORY_TYPES).map(([type, ht]) => {
              const n = (related[type] ?? []).length;
              return n ? (
                <FilterChip key={type} href={`${self}?history=${type}`} active={history === type}>
                  {t(ht.label)} ({n.toLocaleString(intl)})
                </FilterChip>
              ) : null;
            })}
          </div>
          {historyShown.length ? (
            <ol className="space-y-2.5">
              {historyShown.map((r) => (
                <HistoryItem key={`${r.entity}:${r.crmId}`} r={r} customerId={contract.crmId} />
              ))}
            </ol>
          ) : (
            <Empty />
          )}
        </Panel>
      </div>
    </div>
  );
}

async function Empty() {
  const { t } = await getOpsI18n();
  return <p className="text-sm text-secondary">{t("موردی وجود ندارد.")}</p>;
}
