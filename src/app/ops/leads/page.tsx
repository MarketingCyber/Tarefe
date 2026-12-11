import { SavedViews } from "@/components/crm/SavedViews";
import { myCrmUser } from "@/lib/crm/crm-users";
import { memoryTable } from "@/lib/crm/table-query";
import { touches } from "@/components/crm/LeadAttribution";
import { Prisma } from "@prisma/client";
import { ColumnFilterChips, ColumnHeader } from "@/components/crm/ColumnMenu";
import { crmList, readTable, withTable, type TableState } from "@/lib/crm/table-query";
import Link from "next/link";
import { sharedWith } from "@/lib/crm/shared-with";
import { RecordsBulkBar, TickAllCell, TickCell } from "@/components/crm/BulkRecords";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { Badge, type BadgeTone } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Funnel, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { LEAD_STATUS_FA } from "@/lib/status-labels";
import { canAccessMarketing, canAccessPipeline } from "@/lib/permissions";
import { LeadSourceCell } from "@/components/crm/LeadAttribution";
import { FilterChip, shown, shownDate } from "@/components/crm/customer/OldCrmParts";
import { LEAD_STATE_TONE } from "@/components/crm/customer/CrmLead";
import { crmUsers } from "@/lib/crm/crm-users";
import { emailKey, phoneKey } from "@/lib/dynamics/identity";

import { getOpsI18n } from "@/lib/ops-i18n/server";
/**
 * Leads across both CRMs.
 *  - old CRM (default): Dynamics converts or closes leads within days, so the useful view is the funnel — for a
 *    period, how many leads came in, how many became contracts and why the others were closed, per source
 *    (site, ads, referrals, Instagram, WhatsApp …) with its conversion rate — then the open leads, then every lead,
 *    searchable and filterable by result, source and owner. Each opens /ops/leads/[id] (CrmLead).
 *  - site: consultation-form submissions on tarefe.de with their traffic source, and whether the same person
 *    (same phone / e-mail) is a lead in the old CRM.
 */
export const dynamic = "force-dynamic";

const PAGE = 100;
const PERIODS = [30, 90, 365];
const RESULT: Record<string, { label: string; state: number }> = {
  open: { label: "باز", state: 0 },
  converted: { label: "تبدیل به قرارداد", state: 1 },
  closed: { label: "بسته شده", state: 2 },
};

const STATUS_TONE: Record<string, BadgeTone> = {
  NEW: "purple",
  CONTACTED: "neutral",
  QUALIFIED: "success",
  CONSULTATION_SCHEDULED: "warning",
  APPLICATION_STARTED: "warning",
  APPLICATION_SUBMITTED: "warning",
  CONTRACT_ACTIVE: "success",
  LOST: "danger",
};

async function markContacted(formData: FormData) {
  "use server";
  const session = await auth();
  if (!session?.user || !canAccessPipeline(session.user.role)) return;

  const leadId = formData.get("leadId") as string;
  await prisma.lead.update({
    where: { id: leadId },
    data: { status: "CONTACTED", assignedAdvisorId: session.user.id },
  });
  await prisma.activityLog.create({
    data: { entityType: "lead", entityId: leadId, action: "status_changed", note: "Marked as contacted", actorId: session.user.id, leadId },
  });
  revalidatePath("/ops/leads");
}

export default async function OpsLeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { t } = await getOpsI18n();
  const session = await auth();
  if (!canAccessPipeline(session?.user?.role)) redirect("/ops");
  const raw = await searchParams;
  const one = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  const sp = { period: one("period"), q: one("q"), result: one("result"), channel: one("channel"), owner: one("owner"), page: one("page") };
  const source = one("source") === "site" ? "site" : "crm";
  // Funnel, conversion numbers and traffic sources: marketing and admins only (owner 2026-11-18).
  const marketing = canAccessMarketing(session?.user?.role);

  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-purple-900">{t("سرنخ‌ها")}</h1>
      <RecordsBulkBar returnPath="/ops/leads" />
      <p className="mt-1 text-sm text-secondary">{t("سرنخ‌های CRM قدیم و فرم‌های مشاوره سایت — از کجا آمده‌اند و چند تا قرارداد شده‌اند.")}</p>
      <div className="mt-5 flex flex-wrap gap-1.5">
        <FilterChip href="/ops/leads" active={source === "crm"}>
          {t("CRM قدیم")}
        </FilterChip>
        <FilterChip href="/ops/leads?source=site" active={source === "site"}>
          {t("فرم‌های سایت")}
        </FilterChip>
        <span className="mx-1 h-5 w-px self-center bg-border-strong" aria-hidden />
        <Link href="/ops/leads/queue" className="press rounded-full bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-900">
          {t("صف سرنخ‌ها و کار گروهی")}
        </Link>
        <Link href="/ops/calls" className="press rounded-full border border-border-strong px-3 py-1.5 text-xs font-semibold text-purple-900 hover:border-purple-600">
          {t("لیست تماس امروز")}
        </Link>
        {marketing && (
          <Link href="/ops/leads/reports" className="press rounded-full border border-border-strong px-3 py-1.5 text-xs font-semibold text-purple-900 hover:border-purple-600">
            {t("گزارش سرنخ‌ها")}
          </Link>
        )}
      </div>
      {source === "crm" && (
        <SavedViews
          path="/ops/leads"
          sp={raw}
          presets={await (async () => {
            const me = await myCrmUser(session?.user?.id);
            return [
              { name: t("همه سرنخ‌ها"), query: "" },
              { name: t("سرنخ‌های باز"), query: "result=open" },
              { name: t("تبدیل به قرارداد"), query: "result=converted" },
              ...(me ? [{ name: t("سرنخ‌های باز من"), query: new URLSearchParams({ result: "open", owner: me.id }).toString() }] : []),
            ];
          })()}
        />
      )}
      {source === "crm" ? <CrmLeads sp={sp} rawSp={raw} marketing={marketing} table={readTable("leads", raw)} /> : <SiteLeads marketing={marketing} sp={raw} />}
    </div>
  );
}

const leadColLabels = (t: (fa: string) => string) => ({
  name: t("نام"),
  topic: t("موضوع"),
  phone: t("تماس"),
  source: t("منبع"),
  result: t("نتیجه"),
  owner: t("مسئول"),
  created: t("ایجاد"),
});

type FunnelRow = { channel: string | null; total: bigint; open: bigint; converted: bigint; closed: bigint };
/** ISO timestamp `days` days before now (Dynamics createdon values compare as ISO strings). */
function daysAgo(days: number) {
  return new Date(new Date().getTime() - days * 86_400_000).toISOString();
}


async function CrmLeads({
  sp,
  rawSp,
  marketing,
  table,
}: {
  sp: { period?: string; q?: string; result?: string; channel?: string; owner?: string; page?: string };
  rawSp: Record<string, string | string[] | undefined>;
  marketing: boolean;
  table: TableState;
}) {
  const { t, intl } = await getOpsI18n();
  const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100).toLocaleString(intl)}${intl === intl ? t("٪") : "%"}` : "—");
  const period = PERIODS.includes(Number(sp.period)) ? Number(sp.period) : 90;
  const since = daysAgo(period);
  const q = sp.q?.trim() ?? "";
  const result = sp.result && RESULT[sp.result] ? sp.result : null;
  const channel = sp.channel || null;
  const owner = sp.owner?.toLowerCase() || null;
  const page = Math.max(1, Number(sp.page) || 1);

  // Funnel for the period, per source (leadsourcecode as Dynamics shows it).
  const [funnel, reasons] = await Promise.all([
    prisma.$queryRaw<FunnelRow[]>`
      SELECT data->>'leadsourcecode@OData.Community.Display.V1.FormattedValue' AS channel, count(*) AS total,
             count(*) FILTER (WHERE state = 0) AS open, count(*) FILTER (WHERE state = 1) AS converted, count(*) FILTER (WHERE state = 2) AS closed
      FROM crm_records WHERE entity = 'lead' AND "deletedAt" IS NULL AND data->>'createdon' >= ${since}
      GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<{ reason: string | null; n: bigint }[]>`
      SELECT data->>'statuscode@OData.Community.Display.V1.FormattedValue' AS reason, count(*) AS n
      FROM crm_records WHERE entity = 'lead' AND "deletedAt" IS NULL AND state = 2 AND data->>'createdon' >= ${since}
      GROUP BY 1 ORDER BY 2 DESC`,
  ]);
  const sum = (k: keyof Omit<FunnelRow, "channel">) => funnel.reduce((a, r) => a + Number(r[k]), 0);
  const totals = { total: sum("total"), open: sum("open"), converted: sum("converted"), closed: sum("closed") };
  const reasonTotal = reasons.reduce((a, r) => a + Number(r.n), 0);

  const search = q ? Prisma.sql`r.data::text ILIKE ${`%${q.replace(/[%_\\]/g, "\\$&")}%`}` : undefined;
  const where = {
    ...(owner ? { OR: [{ ownerId: owner }, { crmId: { in: await sharedWith(owner, "lead") } }] } : {}),
    ...(result ? { state: RESULT[result].state } : {}),
    ...(channel ? { data: { path: ["leadsourcecode@OData.Community.Display.V1.FormattedValue"], equals: channel } } : {}),
  };
  const [open, { rows, total }, owners] = await Promise.all([
    prisma.crmRecord.findMany({ where: { entity: "lead", deletedAt: null, state: 0 }, select: { crmId: true, data: true }, orderBy: { crmModifiedAt: "desc" }, take: 100 }),
    crmList(table, { where: owner || result || channel ? where : undefined, sql: search }, page, PAGE),
    crmUsers(),
  ]);
  const channels = [...new Set(funnel.map((r) => r.channel).filter((c): c is string => !!c))];
  const funnelTable = memoryTable(
    rawSp,
    {
      source: { get: (r) => r.channel ?? t("نامشخص") },
      leads: { get: (r) => Number(r.total), kind: "number" },
      converted: { get: (r) => Number(r.converted), kind: "number" },
      rate: { get: (r) => (Number(r.total) ? Math.round((Number(r.converted) / Number(r.total)) * 100) : null), kind: "number" },
      closed: { get: (r) => Number(r.closed), kind: "number" },
      open: { get: (r) => Number(r.open), kind: "number" },
    },
    funnel,
    "f.",
  );
  const funnelLabels = { source: t("منبع"), leads: t("سرنخ"), converted: t("قرارداد شد"), rate: t("نرخ تبدیل"), closed: t("بسته شد"), open: t("باز") };

  const href = (patch: Record<string, string | null>) => {
    const merged: Record<string, string | null> = { period: period === 90 ? null : String(period), q: q || null, result, channel, owner, ...patch };
    const params = withTable(table, new URLSearchParams(Object.entries(merged).filter((e): e is [string, string] => !!e[1])));
    funnelTable.params.forEach(([k, v]) => params.append(k, v));
    const qs = params.toString();
    return `/ops/leads${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      {marketing && (
      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-purple-900">{t("قیف سرنخ‌ها")}</h2>
          <div className="flex gap-1.5">
            {PERIODS.map((p) => (
              <FilterChip key={p} href={href({ period: p === 90 ? null : String(p), page: null })} active={period === p}>
                {t("{n} روز اخیر", { n: p.toLocaleString(intl) })}
              </FilterChip>
            ))}
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label={t("سرنخ جدید")} value={totals.total} />
          <Tile label={t("تبدیل به قرارداد")} value={totals.converted} note={pct(totals.converted, totals.total)} tone="text-success" />
          <Tile label={t("بسته شده")} value={totals.closed} note={pct(totals.closed, totals.total)} />
          <Tile label={t("هنوز باز")} value={totals.open} />
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <div className="overflow-x-auto rounded-xl border border-border bg-white xl:col-span-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-secondary">
                  <ColumnHeader ns="f." col="source" label={funnelLabels.source} values={funnelTable.values.source} />
                  <ColumnHeader ns="f." col="leads" kind="number" label={funnelLabels.leads} values={funnelTable.values.leads} />
                  <ColumnHeader ns="f." col="converted" kind="number" label={funnelLabels.converted} values={funnelTable.values.converted} />
                  <ColumnHeader ns="f." col="rate" kind="number" label={funnelLabels.rate} values={funnelTable.values.rate} />
                  <ColumnHeader ns="f." col="closed" kind="number" label={funnelLabels.closed} values={funnelTable.values.closed} />
                  <ColumnHeader ns="f." col="open" kind="number" label={funnelLabels.open} values={funnelTable.values.open} />
                </tr>
              </thead>
              <tbody>
                {funnelTable.rows.map((r) => (
                  <tr key={r.channel ?? "none"} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5">
                      {r.channel ? (
                        <Link href={href({ channel: r.channel, page: null })} className="font-medium text-purple-900 hover:text-purple-600 hover:underline">
                          {r.channel}
                        </Link>
                      ) : (
                        <span className="text-secondary">{t("نامشخص")}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{Number(r.total).toLocaleString(intl)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{Number(r.converted).toLocaleString(intl)}</td>
                    <td className="px-4 py-2.5 tabular-nums font-medium text-purple-900">{pct(Number(r.converted), Number(r.total))}</td>
                    <td className="px-4 py-2.5 tabular-nums text-secondary">{Number(r.closed).toLocaleString(intl)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-secondary">{Number(r.open).toLocaleString(intl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-xl border border-border bg-white p-4">
            <p className="text-xs font-bold text-purple-900">{t("دلیل بستن سرنخ‌ها")}</p>
            {reasons.length === 0 ? (
              <p className="mt-2 text-sm text-secondary">{t("موردی نیست.")}</p>
            ) : (
              <ul className="mt-3 space-y-2.5 text-sm">
                {reasons.map((r) => (
                  <li key={r.reason ?? "none"}>
                    <div className="flex justify-between gap-3">
                      <span className="text-body">{r.reason ?? t("نامشخص")}</span>
                      <span className="shrink-0 tabular-nums text-secondary">{Number(r.n).toLocaleString(intl)}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-tint">
                      <div className="h-1.5 rounded-full bg-purple-600/60" style={{ width: `${(Number(r.n) / reasonTotal) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-purple-900">{t("سرنخ‌های باز ({n})", { n: open.length.toLocaleString(intl) })}</h2>
          <Link href="/ops/leads/queue" className="text-xs font-semibold text-purple-600 hover:underline">
            {t("به ترتیب کار، با امتیاز و کار گروهی ←")}
          </Link>
        </div>
        {open.length === 0 ? <p className="mt-3 rounded-xl border border-border bg-white p-4 text-sm text-secondary">{t("سرنخ بازی نیست.")}</p> : <LeadTable rows={open} />}
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-bold text-purple-900">{t("همه سرنخ‌ها")}</h2>
        <form className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="search">
          {period !== 90 && <input type="hidden" name="period" value={period} />}
          <div className="flex min-w-64 flex-1 items-center gap-2 rounded-full border border-border-strong bg-white px-4 py-2 focus-within:border-purple-600">
            <MagnifyingGlass size={16} className="shrink-0 text-secondary" aria-hidden />
            <input name="q" defaultValue={q} placeholder={t("نام، شماره، ایمیل، موضوع…")} aria-label={t("جستجوی سرنخ")} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-secondary" />
          </div>
          {table.params.map(([k, v], i) => (
            <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
          ))}
          <Select name="result" value={result} label={t("نتیجه")} options={Object.entries(RESULT).map(([id, r]) => ({ id, name: t(r.label) }))} />
          <Select name="channel" value={channel} label={t("منبع")} options={channels.map((c) => ({ id: c, name: c }))} />
          <Select name="owner" value={owner} label={t("مسئول")} options={owners.map((o) => ({ id: o.id, name: o.disabled ? `${o.name} (${t("غیرفعال")})` : o.name }))} />
          <button type="submit" className="press rounded-full bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-900">
            {t("اعمال")}
          </button>
          {(q || result || channel || owner) && (
            <Link href={href({ q: null, result: null, channel: null, owner: null, page: null })} className="text-xs font-medium text-secondary hover:text-purple-600">
              {t("حذف فیلترها")}
            </Link>
          )}
        </form>
        <ColumnFilterChips labels={leadColLabels(t)} />
        <p className="mt-3 text-xs text-secondary">
          {t("{n} سرنخ", { n: total.toLocaleString(intl) })}
          {!table.sort && <> — {t("به ترتیب آخرین تغییر")}</>}
        </p>
        {rows.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={Funnel} title={q ? t("سرنخی با «{q}» پیدا نشد", { q }) : t("سرنخی با این فیلترها نیست")} body={t("فیلترها را تغییر دهید یا عبارت دیگری جستجو کنید.")} />
          </div>
        ) : (
          <LeadTable rows={rows} columns />
        )}
        {(page > 1 || page * PAGE < total) && (
          <div className="mt-4 flex items-center gap-3 text-sm">
            {page > 1 && (
              <Link href={href({ page: page > 2 ? String(page - 1) : null })} className="font-medium text-purple-600 hover:underline">
                {t("صفحه قبل")}
              </Link>
            )}
            <span className="text-secondary">{t("صفحه {n}", { n: page.toLocaleString(intl) })}</span>
            {page * PAGE < total && (
              <Link href={href({ page: String(page + 1) })} className="font-medium text-purple-600 hover:underline">
                {t("صفحه بعد")}
              </Link>
            )}
          </div>
        )}
      </section>
    </>
  );
}

async function Tile({ label, value, note, tone }: { label: string; value: number; note?: string; tone?: string }) {
  const { intl } = await getOpsI18n();
  return (
    <div className="rounded-2xl border border-border bg-white p-4">
      <p className="text-xs text-secondary">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? "text-purple-900"}`}>
        {value.toLocaleString(intl)}
        {note && <span className="ms-2 text-sm font-medium text-secondary">{note}</span>}
      </p>
    </div>
  );
}

async function LeadTable({ rows, columns }: { rows: { crmId: string; data: unknown }[]; columns?: boolean }) {
  const { t, tn, intl } = await getOpsI18n();
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-secondary">
            <TickAllCell />
            {columns ? (
              <>
                <ColumnHeader table="leads" col="name" label={t("نام")} />
                <ColumnHeader table="leads" col="topic" label={t("موضوع")} />
                <ColumnHeader table="leads" col="phone" label={t("تماس")} />
                <ColumnHeader table="leads" col="source" label={t("منبع")} />
                <ColumnHeader table="leads" col="result" label={t("نتیجه")} />
                <ColumnHeader table="leads" col="owner" label={t("مسئول")} />
                <ColumnHeader table="leads" col="created" kind="date" label={t("ایجاد")} />
              </>
            ) : (
              <>
                <th className="px-4 py-3 text-start font-medium">{t("نام")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("موضوع")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("تماس")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("منبع")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("نتیجه")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("مسئول")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("ایجاد")}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const d = r.data as Record<string, unknown>;
            const contractId = typeof d._qualifyingopportunityid_value === "string" ? d._qualifyingopportunityid_value : null;
            return (
              <tr key={r.crmId} className="border-b border-border last:border-0 hover:bg-tint/40">
                <TickCell entity="lead" id={r.crmId} />
                <td className="px-4 py-3">
                  <Link href={`/ops/leads/${r.crmId}`} className="font-medium text-purple-900 hover:text-purple-600 hover:underline">
                    {shown(d, "fullname") ?? t("بدون نام")}
                  </Link>
                </td>
                <td className="px-4 py-3 text-xs text-secondary">{[shown(d, "subject"), shown(d, "new_type")].filter(Boolean).join(" · ") || "—"}</td>
                <td className="font-latin px-4 py-3 text-xs text-secondary">{shown(d, "mobilephone") ?? shown(d, "emailaddress1") ?? "—"}</td>
                <td className="px-4 py-3 text-xs text-secondary">{tn(shown(d, "leadsourcecode")) ?? "—"}</td>
                <td className="px-4 py-3 text-xs">
                  {contractId ? (
                    <Link href={`/ops/contracts/${contractId}`} className="text-success hover:underline">
                      {shown(d, "qualifyingopportunityid") ?? t("قرارداد")}
                    </Link>
                  ) : (
                    <Badge tone={LEAD_STATE_TONE[Number(d.statecode)] ?? "neutral"}>{Number(d.statecode) === 2 ? (tn(shown(d, "statuscode")) ?? t("بسته شده")) : (tn(shown(d, "new_status")) ?? "—")}</Badge>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-secondary">{shown(d, "ownerid") ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-secondary">{shownDate(d, "createdon", false, intl)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function Select({ name, value, label, options }: { name: string; value: string | null; label: string; options: { id: string; name: string }[] }) {
  const { t } = await getOpsI18n();
  return (
    <select name={name} defaultValue={value ?? ""} aria-label={label} className="rounded-full border border-border-strong bg-white px-3 py-2 text-xs font-medium text-purple-900">
      <option value="">{t("{label}: همه", { label })}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

async function SiteLeads({ marketing, sp }: { marketing: boolean; sp: Record<string, string | string[] | undefined> }) {
  const { t, tn, intl } = await getOpsI18n();
  const leads = await prisma.lead.findMany({
    orderBy: { createdAt: "desc" },
    include: { assignedAdvisor: { select: { name: true } } },
    take: 1000,
  });

  // Which of these people are leads in the old CRM too (same phone / e-mail).
  const keysOf = (l: { email: string | null; phone: string | null }) => [emailKey(l.email), phoneKey(l.phone)].filter((k): k is string => !!k);
  const allKeys = [...new Set(leads.flatMap(keysOf))];
  const crmLeads = allKeys.length
    ? await prisma.crmRecord.findMany({ where: { entity: "lead", deletedAt: null, refs: { hasSome: allKeys } }, select: { crmId: true, refs: true, data: true }, orderBy: { crmModifiedAt: "desc" } })
    : [];
  const crmLeadFor = (l: { email: string | null; phone: string | null }) => {
    const keys = keysOf(l);
    return crmLeads.find((c) => keys.some((k) => c.refs.includes(k))) ?? null;
  };

  const table = memoryTable(
    sp,
    {
      name: { get: (l) => l.name },
      contact: { get: (l) => l.phone ?? l.email },
      service: { get: (l) => [l.category, l.serviceSlug].filter(Boolean).join(" / ") },
      ...(marketing ? { traffic: { get: (l: (typeof leads)[number]) => { const v = touches(l).visit; return v.source || v.medium ? `${v.source ?? "—"} / ${v.medium ?? "—"}` : null; } } } : {}),
      page: { get: (l) => l.sourcePage },
      status: { get: (l) => LEAD_STATUS_FA[l.status] ?? l.status },
      crm: { get: (l) => { const c = crmLeadFor(l); return c ? (tn(shown(c.data as Record<string, unknown>, "new_status")) ?? t("مشاهده")) : null; } },
      advisor: { get: (l) => l.assignedAdvisor?.name },
      created: { get: (l) => l.createdAt, kind: "date" },
    },
    leads,
  );
  const labels: Record<string, string> = {
    name: t("نام"),
    contact: t("اطلاعات تماس"),
    service: t("خدمت"),
    ...(marketing ? { traffic: t("منبع ترافیک") } : {}),
    page: t("صفحه فرم"),
    status: t("وضعیت"),
    crm: t("در CRM قدیم"),
    advisor: t("مشاور"),
    created: t("دریافت"),
  };

  if (leads.length === 0)
    return (
      <div className="mt-8">
        <EmptyState icon={Funnel} title={t("هنوز سرنخی ثبت نشده")} body={t("با ثبت فرم مشاوره در سایت اصلی، یک سرنخ همین‌جا نمایش داده می‌شود.")} />
      </div>
    );

  return (
    <>
    <ColumnFilterChips labels={labels} />
    <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-start text-xs text-secondary">
            <ColumnHeader col="name" label={labels.name} values={table.values.name} />
            <ColumnHeader col="contact" label={labels.contact} values={table.values.contact} />
            <ColumnHeader col="service" label={labels.service} values={table.values.service} />
            {marketing && <ColumnHeader col="traffic" label={labels.traffic} values={table.values.traffic} />}
            <ColumnHeader col="page" label={labels.page} values={table.values.page} />
            <ColumnHeader col="status" label={labels.status} values={table.values.status} />
            <ColumnHeader col="crm" label={labels.crm} values={table.values.crm} />
            <ColumnHeader col="advisor" label={labels.advisor} values={table.values.advisor} />
            <ColumnHeader col="created" kind="date" label={labels.created} />
            <th className="px-4 py-3"></th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((lead) => {
            const crm = crmLeadFor(lead);
            const crmData = crm?.data as Record<string, unknown> | undefined;
            return (
              <tr key={lead.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3 font-medium text-purple-900">
                  <Link href={`/ops/leads/${lead.id}`} className="hover:text-purple-600 hover:underline">
                    {lead.name}
                  </Link>
                </td>
                <td className="font-latin px-4 py-3 text-secondary">
                  {lead.phone ?? "—"}
                  <br />
                  {lead.email ?? "—"}
                </td>
                <td className="px-4 py-3 text-secondary">
                  {lead.category ?? "—"} {lead.serviceSlug ? `/ ${lead.serviceSlug}` : ""}
                </td>
                {marketing && (
                  <td className="px-4 py-3">
                    <LeadSourceCell lead={lead} />
                  </td>
                )}
                <td className="font-latin px-4 py-3 text-xs text-secondary">{lead.sourcePage ?? "—"}</td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONE[lead.status]}>{LEAD_STATUS_FA[lead.status] ?? lead.status}</Badge>
                </td>
                <td className="px-4 py-3 text-xs">
                  {crm && crmData ? (
                    <Link href={`/ops/leads/${crm.crmId}`} className="text-purple-900 hover:text-purple-600 hover:underline">
                      {tn(shown(crmData, "new_status")) ?? t("مشاهده")}
                    </Link>
                  ) : (
                    <span className="text-secondary">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-secondary">{lead.assignedAdvisor?.name ?? "—"}</td>
                <td className="px-4 py-3 text-xs text-secondary">{lead.createdAt.toLocaleString(intl, { calendar: "gregory" })}</td>
                <td className="px-4 py-3">
                  {lead.status === "NEW" && (
                    <form action={markContacted}>
                      <input type="hidden" name="leadId" value={lead.id} />
                      <Button type="submit" variant="secondary">
                        {t("تماس گرفته شد")}
                      </Button>
                    </form>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
