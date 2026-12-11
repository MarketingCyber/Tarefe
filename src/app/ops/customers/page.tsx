import { memoryTable } from "@/lib/crm/table-query";
import Link from "next/link";
import { RecordsBulkBar, TickAllCell, TickCell } from "@/components/crm/BulkRecords";
import { redirect } from "next/navigation";
import { MagnifyingGlass, UsersThree } from "@phosphor-icons/react/dist/ssr";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Badge } from "@/components/shared/Badge";
import { canAccessPipeline } from "@/lib/permissions";
import { emailKey, personKeys, phoneKey } from "@/lib/dynamics/identity";
import { shown } from "@/components/crm/customer/OldCrmParts";
import { ColumnFilterChips, ColumnHeader, ColumnHeaderInline } from "@/components/crm/ColumnMenu";
import { crmList, customerStateSql, readTable, withTable } from "@/lib/crm/table-query";
import { SavedViews } from "@/components/crm/SavedViews";
import { crmUserOf, crmUsers } from "@/lib/crm/crm-users";
import { Prisma } from "@prisma/client";

import { getOpsI18n } from "@/lib/ops-i18n/server";
/**
 * Customers across both CRMs, each linking to its Customer 360 (/ops/customers/[id]). The old CRM's contacts
 * (Dynamics mirror) are the customer base; tarefe.de accounts that match one (same e-mail or phone) are shown on
 * that row, accounts that match none are listed below as "only on the site / app". Search covers name, e-mail,
 * phone (any notation), customer number and every other field of the contact.
 */
export const dynamic = "force-dynamic";

const PAGE = 50;
type ContactRow = { crmId: string; data: Record<string, unknown> };

export default async function OpsCustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, intl } = await getOpsI18n();
  const session = await auth();
  const myName = session?.user?.id ? await myCrmName(session.user.id) : null;
  if (!canAccessPipeline(session?.user?.role)) redirect("/ops");

  const sp = await searchParams;
  const rawQ = typeof sp.q === "string" ? sp.q : undefined;
  const rawPage = typeof sp.page === "string" ? sp.page : undefined;
  const q = rawQ?.trim() ?? "";
  const table = readTable("customers", sp);
  // «فعال» = has an open contract, «غیرفعال» = none (old CRM's customer views; open = statecode 0, sales team 2026-11-28).
  const cstate = sp.cstate === "active" || sp.cstate === "inactive" ? sp.cstate : undefined;
  const page = Math.max(1, Number(rawPage) || 1);
  const keys = [emailKey(q), phoneKey(q)].filter((k): k is string => !!k);

  // Old-CRM contacts: by identity key (exact e-mail / phone in any notation) or by text anywhere in the record, plus
  // the column menus' filters and sort.
  const search = q ? Prisma.sql`(r.refs && ${keys}::text[] OR r.data::text ILIKE ${`%${q.replace(/[%_\\]/g, "\\$&")}%`})` : undefined;
  const [{ rows: found, total: matching }, totalContacts] = await Promise.all([
    crmList(table, { sql: [search, customerStateSql(cstate)].filter((x): x is Prisma.Sql => !!x).reduce<Prisma.Sql | undefined>((a, b) => (a ? Prisma.sql`${a} AND ${b}` : b), undefined) }, page, PAGE),
    prisma.crmRecord.count({ where: { entity: "contact", deletedAt: null } }),
  ]);
  const contacts: ContactRow[] = found;
  const hasNext = page * PAGE < matching;
  const ids = contacts.map((c) => c.crmId.toLowerCase());

  // Per contact on this page: contracts and tickets in the old CRM, and whether a tarefe.de account matches.
  const counts = ids.length
    ? await prisma.$queryRaw<{ entity: string; ref: string; n: bigint }[]>`
        SELECT entity, ref, count(*) AS n FROM crm_records, unnest(refs) AS ref
        WHERE entity IN ('opportunity', 'incident') AND "deletedAt" IS NULL AND refs && ${ids}::text[] AND ref = ANY(${ids}::text[])
        GROUP BY entity, ref`
    : [];
  const count = (entity: string, id: string) => Number(counts.find((c) => c.entity === entity && c.ref === id.toLowerCase())?.n ?? 0);

  const users = await prisma.user.findMany({
    where: {
      role: "CUSTOMER",
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { _count: { select: { contracts: true, serviceRequests: true, applications: true } } },
  });
  // Which accounts are the same person as an old-CRM contact (on this page or anywhere in the old CRM).
  const userKeys = new Map(users.map((u) => [u.id, [emailKey(u.email), phoneKey(u.phone)].filter((k): k is string => !!k)]));
  const allUserKeys = [...new Set([...userKeys.values()].flat())];
  const linkedContacts = allUserKeys.length
    ? await prisma.crmRecord.findMany({ where: { entity: "contact", deletedAt: null, refs: { hasSome: allUserKeys } }, select: { crmId: true, refs: true } })
    : [];
  const linkedKeys = new Set(linkedContacts.flatMap((c) => c.refs));
  const siteOnlyAll = users.filter((u) => !(userKeys.get(u.id) ?? []).some((k) => linkedKeys.has(k)));
  const siteTable = memoryTable(
    sp,
    {
      name: { get: (u) => u.name },
      contact: { get: (u) => u.email },
      contracts: { get: (u) => u._count.contracts, kind: "number" },
      applications: { get: (u) => u._count.applications, kind: "number" },
      tickets: { get: (u) => u._count.serviceRequests, kind: "number" },
      joined: { get: (u) => u.createdAt, kind: "date" },
    },
    siteOnlyAll,
    "u.",
  );
  const siteOnly = siteTable.rows.slice(0, PAGE);
  const contactHasAccount = (c: ContactRow) => personKeys(c.data).some((k) => allUserKeys.includes(k));

  const pageHref = (p: number) => `/ops/customers?${withTable(table, new URLSearchParams({ ...(q ? { q } : {}), ...(cstate ? { cstate } : {}), ...(p > 1 ? { page: String(p) } : {}) }))}`;
  const colLabels = { name: t("نام"), no: t("شماره مشتری"), email: t("ایمیل"), phone: t("تلفن"), city: t("شهر"), owner: t("مسئول") };

  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-purple-900">{t("مشتریان")}</h1>
      <RecordsBulkBar returnPath="/ops/customers" />
      <p className="mt-1 text-sm text-secondary">
        {t("همه مشتریان CRM قدیم ({n} نفر) همراه با حساب‌های سایت و اپ — هر ردیف به پروفایل کامل مشتری می‌رود.", { n: totalContacts.toLocaleString(intl) })}
      </p>

      <form className="mt-6 flex max-w-xl items-center gap-2 rounded-full border border-border-strong bg-white px-4 py-2 focus-within:border-purple-600" role="search">
        <MagnifyingGlass size={16} className="shrink-0 text-secondary" aria-hidden />
        <input
          name="q"
          defaultValue={q}
          placeholder={t("نام، ایمیل، تلفن، شماره مشتری…")}
          aria-label={t("جستجوی مشتری")}
          className="min-w-0 flex-1 bg-transparent text-sm text-purple-900 outline-none placeholder:text-secondary"
        />
        {table.params.map(([k, v], i) => (
          <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
        ))}
        {cstate && <input type="hidden" name="cstate" value={cstate} />}
        <button type="submit" className="press rounded-full bg-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-900">
          {t("جستجو")}
        </button>
      </form>

      <SavedViews
        path="/ops/customers"
        sp={sp}
        presets={[
          { name: t("همه مشتریان"), query: "" },
          { name: t("مشتریان فعال"), query: "cstate=active" },
          { name: t("بدون قرارداد جاری"), query: "cstate=inactive" },
          ...(myName ? [{ name: t("مشتریان من"), query: new URLSearchParams({ v_owner: myName }).toString() }] : []),
        ]}
      />
      <ColumnFilterChips labels={colLabels} />
      {(q || table.filters.length > 0) && <p className="mt-3 text-xs text-secondary">{t("{n} مشتری", { n: matching.toLocaleString(intl) })}</p>}

      {contacts.length === 0 && siteOnlyAll.length === 0 ? (
        <div className="mt-8">
          <EmptyState icon={UsersThree} title={q ? t("مشتری‌ای با «{q}» پیدا نشد", { q }) : t("هنوز مشتری‌ای ثبت نشده")} body={q ? t("نام، ایمیل یا شماره تلفن را به شکل دیگری امتحان کنید.") : t("مشتریان CRM قدیم بعد از همگام‌سازی همین‌جا نمایش داده می‌شوند.")} />
        </div>
      ) : (
        <>
          {contacts.length > 0 && (
            <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-secondary">
                    <TickAllCell />
                    <ColumnHeader table="customers" col="name" label={colLabels.name} />
                    <ColumnHeader table="customers" col="no" label={colLabels.no} />
                    <th className="px-4 py-3 text-start font-medium">
                      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                        <ColumnHeaderInline table="customers" col="email" label={colLabels.email} />
                        <ColumnHeaderInline table="customers" col="phone" label={colLabels.phone} />
                      </span>
                    </th>
                    <ColumnHeader table="customers" col="city" label={colLabels.city} />
                    <th className="px-4 py-3 text-start font-medium">{t("قراردادها")}</th>
                    <th className="px-4 py-3 text-start font-medium">{t("تیکت‌ها")}</th>
                    <ColumnHeader table="customers" col="owner" label={colLabels.owner} />
                    <th className="px-4 py-3 text-start font-medium">{t("حساب سایت / اپ")}</th>
                  </tr>
                </thead>
                <tbody>
                  {contacts.map((c) => (
                    <tr key={c.crmId} className="border-b border-border last:border-0 hover:bg-tint/50">
                      <TickCell entity="contact" id={c.crmId} />
                      <td className="px-4 py-3 font-medium text-purple-900">
                        <Link href={`/ops/customers/${c.crmId}`} className="hover:text-purple-600 hover:underline">
                          {shown(c.data, "fullname") ?? t("بدون نام")}
                        </Link>
                      </td>
                      <td className="font-latin px-4 py-3 text-xs text-secondary">{shown(c.data, "new_customernumber") ?? "—"}</td>
                      <td className="font-latin px-4 py-3 text-xs text-secondary">
                        {shown(c.data, "emailaddress1") ?? ""}
                        <br />
                        {shown(c.data, "mobilephone") ?? shown(c.data, "telephone1") ?? ""}
                      </td>
                      <td className="px-4 py-3 text-xs text-secondary">{shown(c.data, "new_stadt") ?? "—"}</td>
                      <td className="px-4 py-3 tabular-nums text-secondary">{count("opportunity", c.crmId).toLocaleString(intl)}</td>
                      <td className="px-4 py-3 tabular-nums text-secondary">{count("incident", c.crmId).toLocaleString(intl)}</td>
                      <td className="px-4 py-3 text-xs text-secondary">{shown(c.data, "ownerid") ?? "—"}</td>
                      <td className="px-4 py-3">{contactHasAccount(c) ? <Badge tone="success">{t("دارد")}</Badge> : <span className="text-xs text-secondary">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(page > 1 || hasNext) && (
            <div className="mt-4 flex items-center gap-3 text-sm">
              {page > 1 && (
                <Link href={pageHref(page - 1)} className="font-medium text-purple-600 hover:underline">
                  {t("صفحه قبل")}
                </Link>
              )}
              <span className="text-secondary">{t("صفحه {n}", { n: page.toLocaleString(intl) })}</span>
              {hasNext && (
                <Link href={pageHref(page + 1)} className="font-medium text-purple-600 hover:underline">
                  {t("صفحه بعد")}
                </Link>
              )}
            </div>
          )}

          {page === 1 && siteOnlyAll.length > 0 && (
            <>
              <h2 className="mt-10 text-sm font-bold text-purple-900">{t("فقط در سایت / اپ ({n})", { n: siteOnly.length.toLocaleString(intl) })}</h2>
              <p className="mt-1 text-xs text-secondary">{t("حساب‌هایی که با همین ایمیل یا شماره تلفن در CRM قدیم پیدا نشدند.")}</p>
              <ColumnFilterChips ns="u." labels={{ name: t("نام"), contact: t("اطلاعات تماس"), contracts: t("قراردادها"), applications: t("درخواست‌ها"), tickets: t("تیکت‌ها"), joined: t("تاریخ عضویت") }} />
              <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-secondary">
                      <ColumnHeader ns="u." col="name" label={t("نام")} values={siteTable.values.name} />
                      <ColumnHeader ns="u." col="contact" label={t("اطلاعات تماس")} values={siteTable.values.contact} />
                      <ColumnHeader ns="u." col="contracts" kind="number" label={t("قراردادها")} values={siteTable.values.contracts} />
                      <ColumnHeader ns="u." col="applications" kind="number" label={t("درخواست‌ها")} values={siteTable.values.applications} />
                      <ColumnHeader ns="u." col="tickets" kind="number" label={t("تیکت‌ها")} values={siteTable.values.tickets} />
                      <ColumnHeader ns="u." col="joined" kind="date" label={t("تاریخ عضویت")} />
                    </tr>
                  </thead>
                  <tbody>
                    {siteOnly.map((u) => (
                      <tr key={u.id} className="border-b border-border last:border-0 hover:bg-tint/50">
                        <td className="px-4 py-3 font-medium text-purple-900">
                          <Link href={`/ops/customers/${u.id}`} className="hover:text-purple-600 hover:underline">
                            {u.name}
                          </Link>
                        </td>
                        <td className="font-latin px-4 py-3 text-xs text-secondary">
                          {u.email}
                          <br />
                          {u.phone ?? ""}
                        </td>
                        <td className="px-4 py-3 text-secondary">{u._count.contracts}</td>
                        <td className="px-4 py-3 text-secondary">{u._count.applications}</td>
                        <td className="px-4 py-3 text-secondary">{u._count.serviceRequests}</td>
                        <td className="px-4 py-3 text-xs text-secondary">{u.createdAt.toLocaleDateString(intl, { calendar: "gregory" })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** The staff member's name in the old CRM (for «… من» views), from their linked Dynamics user. */
async function myCrmName(userId: string) {
  const [staff, users] = await Promise.all([prisma.user.findUnique({ where: { id: userId }, select: { email: true, crmUserId: true } }), crmUsers()]);
  return staff ? (crmUserOf(staff, users)?.name ?? null) : null;
}
