import { SavedViews } from "@/components/crm/SavedViews";
import { Prisma } from "@prisma/client";
import { ColumnFilterChips, ColumnHeader } from "@/components/crm/ColumnMenu";
import { crmList, readTable, withTable, type TableState } from "@/lib/crm/table-query";
import Link from "next/link";
import { assignableUsers, writeMode } from "@/lib/dynamics/write";
import { TaskPeople } from "@/components/crm/TaskPeople";
import { CancelActivityButton, CloseActivityButton } from "@/components/crm/customer/CrmWriteForms";
import { BulkTaskBar, SelectAllTasks } from "@/components/crm/BulkTaskBar";
import { BULK_FORM } from "@/lib/crm/bulk-form";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessPipeline } from "@/lib/permissions";
import { TaskList } from "@/components/crm/TaskList";
import { QuickAddTask } from "@/components/crm/QuickAddTask";
import { EmptyState } from "@/components/feedback/EmptyState";
import { Badge, type BadgeTone } from "@/components/shared/Badge";
import { FilterChip, HISTORY_TYPES, regardingHref, shown, shownDate } from "@/components/crm/customer/OldCrmParts";
import { crmUserOf, crmUsers } from "@/lib/crm/crm-users";
import { setMyCrmUser } from "@/lib/crm/crm-user-actions";
import { ListChecks } from "@phosphor-icons/react/dist/ssr";

import { getOpsI18n } from "@/lib/ops-i18n/server";
/**
 * Tasks across both CRMs.
 *  - old CRM (default for pipeline roles): open Dynamics tasks, phone calls and appointments, by due date
 *    (crm_records.dueAt) — overdue / today / this week / later / no date — for one operator ("mine" = the Dynamics
 *    user the staff member picked, or the one with their e-mail) or everyone, each linked to the contract, customer
 *    or ticket it's about. Read-only until write-back to Dynamics exists.
 *  - site: tasks created on tarefe.de (Phase 8.4), open to every staff role; /ops/my-work shows the "mine, due soon"
 *    slice of these.
 */
export const dynamic = "force-dynamic";

const PAGE = 100;
const DAY = 86_400_000;
const OPEN_ACTIVITIES = ["task", "phonecall", "appointment"];

type Due = "overdue" | "today" | "week" | "later" | "none";
const DUE_LABEL: Record<Due, string> = { overdue: "عقب‌افتاده", today: "امروز", week: "۷ روز آینده", later: "بعدتر", none: "بدون موعد" };
const DUE_TONE: Record<Due, BadgeTone> = { overdue: "danger", today: "warning", week: "purple", later: "neutral", none: "neutral" };

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { t } = await getOpsI18n();
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/ops/tasks");
  const raw = await searchParams;
  const one = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  const sp = { source: one("source"), scope: one("scope"), status: one("status"), owner: one("owner"), type: one("type"), due: one("due"), page: one("page") };
  const crmAllowed = canAccessPipeline(session.user.role);
  const source = crmAllowed && sp.source !== "site" ? "crm" : "site";

  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-purple-900">{t("تسک‌ها")}</h1>
      <p className="mt-1 text-sm text-secondary">{t("کارهای باز تیم — تسک‌ها، تماس‌ها و قرارهای CRM قدیم و تسک‌های سایت.")}</p>

      {crmAllowed && (
        <div className="mt-5 flex flex-wrap gap-1.5">
          <FilterChip href="/ops/tasks" active={source === "crm"}>
            {t("CRM قدیم")}
          </FilterChip>
          <FilterChip href="/ops/tasks?source=site" active={source === "site"}>
            {t("تسک‌های سایت")}
          </FilterChip>
        </div>
      )}

      {source === "crm" && (
        <SavedViews
          path="/ops/tasks"
          sp={raw}
          presets={[
            { name: t("کارهای من"), query: "" },
            { name: t("کارهای عقب‌افتاده من"), query: "due=overdue" },
            { name: t("امروز من"), query: "due=today" },
            { name: t("همه کارکنان"), query: "owner=all" },
            { name: t("عقب‌افتاده‌های تیم"), query: "owner=all&due=overdue" },
          ]}
        />
      )}
      {source === "crm" ? <CrmTasks userId={session.user.id} sp={sp} table={readTable("tasks", raw)} /> : <SiteTasks userId={session.user.id} scope={sp.scope ?? "mine"} status={sp.status ?? "open"} />}
    </div>
  );
}

async function CrmTasks({ userId, sp, table }: { userId: string; sp: { owner?: string; type?: string; due?: string; page?: string }; table: TableState }) {
  const { t, intl, tn } = await getOpsI18n();
  const [staff, users] = await Promise.all([prisma.user.findUnique({ where: { id: userId }, select: { email: true, crmUserId: true } }), crmUsers()]);
  const me = staff ? crmUserOf(staff, users) : null;
  // owner: "all", a Dynamics user id, or unset = me (everyone when the staff member isn't linked yet).
  const owner = sp.owner === "all" ? null : (sp.owner?.toLowerCase() ?? me?.id ?? null);
  const type = sp.type && OPEN_ACTIVITIES.includes(sp.type) ? sp.type : null;
  const due = (sp.due && sp.due in DUE_LABEL ? sp.due : null) as Due | null;
  const page = Math.max(1, Number(sp.page) || 1);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const range: Record<Due, object> = {
    overdue: { lt: new Date(today) },
    today: { gte: new Date(today), lt: new Date(today + DAY) },
    week: { gte: new Date(today + DAY), lt: new Date(today + 8 * DAY) },
    later: { gte: new Date(today + 8 * DAY) },
    none: { equals: null },
  };
  // "Mine" also covers activities colleagues shared with this owner (crm_shares, 2026-11-28).
  const sharedWithOwner = owner ? (await prisma.crmShare.findMany({ where: { crmUserId: owner }, select: { crmId: true } })).map((s) => s.crmId) : [];
  const base = {
    entity: { in: type ? [type] : OPEN_ACTIVITIES },
    deletedAt: null,
    state: 0,
    ...(owner ? { OR: [{ ownerId: owner }, ...(sharedWithOwner.length ? [{ crmId: { in: sharedWithOwner } }] : [])] } : {}),
  };
  const counts = Object.fromEntries(
    await Promise.all((Object.keys(DUE_LABEL) as Due[]).map(async (d) => [d, await prisma.crmRecord.count({ where: { ...base, dueAt: range[d] } })] as const)),
  ) as Record<Due, number>;
  const where = { ...base, ...(due ? { dueAt: range[due] } : {}) };
  const { rows, total: listed } = await crmList(table, { where, order: Prisma.sql`r."dueAt" ASC NULLS LAST, r."crmId"` }, page, PAGE);
  const hasNext = page * PAGE < listed;
  const shown_ = rows;
  const [people, shares] = await Promise.all([
    assignableUsers(),
    prisma.crmShare.findMany({ where: { crmId: { in: shown_.map((r) => r.crmId) } }, select: { crmId: true, crmUserId: true } }),
  ]);
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const sharedOf = (crmId: string) => shares.filter((s) => s.crmId === crmId).map((s) => ({ id: s.crmUserId, name: nameOf.get(s.crmUserId) ?? s.crmUserId }));

  const href = (patch: Record<string, string | null>) => {
    const merged: Record<string, string | null> = { owner: sp.owner ?? null, type, due, ...patch };
    const params = withTable(table, new URLSearchParams(Object.entries(merged).filter((e): e is [string, string] => !!e[1])));
    const qs = params.toString();
    return `/ops/tasks${qs ? `?${qs}` : ""}`;
  };
  const dueOf = (d: Date | null): Due => (!d ? "none" : d.getTime() < today ? "overdue" : d.getTime() < today + DAY ? "today" : d.getTime() < today + 8 * DAY ? "week" : "later");
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const writes = writeMode();

  return (
    <>
      <form action={setMyCrmUser} className="mt-4 flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>{t("من در CRM قدیم:")}</span>
        <select name="crmUserId" defaultValue={me?.id ?? ""} className="rounded-full border border-border-strong bg-white px-3 py-1.5 font-medium text-purple-900">
          <option value="">{t("انتخاب نشده")}</option>
          {users
            .filter((u) => !u.disabled)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </select>
        <button type="submit" className="press rounded-full border border-border-strong px-3 py-1.5 font-medium text-purple-900 hover:border-purple-600">
          {t("ذخیره")}
        </button>
        {!me && <span>{t("— انتخاب کنید تا کارهای خودتان پیش‌فرض نمایش داده شود.")}</span>}
      </form>

      <form className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <select name="owner" defaultValue={sp.owner === "all" ? "all" : (owner ?? "all")} aria-label={t("مسئول")} className="rounded-full border border-border-strong bg-white px-3 py-2 text-xs font-medium text-purple-900">
          <option value="all">{t("همه کارکنان")}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.id === me?.id ? t(" (من)") : ""}
              {u.disabled ? t(" (غیرفعال)") : ""}
            </option>
          ))}
        </select>
        <select name="type" defaultValue={type ?? ""} aria-label={t("نوع")} className="rounded-full border border-border-strong bg-white px-3 py-2 text-xs font-medium text-purple-900">
          <option value="">{t("همه انواع")}</option>
          {OPEN_ACTIVITIES.map((ty) => (
            <option key={ty} value={ty}>
              {t(HISTORY_TYPES[ty].label)}
            </option>
          ))}
        </select>
        {due && <input type="hidden" name="due" value={due} />}
        {table.params.map(([k, v], i) => (
          <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
        ))}
        <button type="submit" className="press rounded-full bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-900">
          {t("اعمال")}
        </button>
      </form>

      <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <DueTile href={href({ due: null, page: null })} active={!due} label={t("همه باز")} value={total} />
        {(Object.keys(DUE_LABEL) as Due[]).map((d) => (
          <DueTile key={d} href={href({ due: d, page: null })} active={due === d} label={t(DUE_LABEL[d])} value={counts[d]} danger={d === "overdue"} />
        ))}
      </div>

      <ColumnFilterChips labels={{ due: t("موعد"), subject: t("کار"), about: t("درباره"), owner: t("مسئول") }} />
      {table.filters.length > 0 && <p className="mt-3 text-xs text-secondary">{t("{n} کار", { n: listed.toLocaleString(intl) })}</p>}
      {rows.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={ListChecks} title={t("کار بازی اینجا نیست")} body={t("فیلتر مسئول یا موعد را عوض کنید.")} />
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto rounded-xl border border-border bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-secondary">
                {writes !== "off" && (
                  <th className="w-10 px-3 py-3">
                    <SelectAllTasks />
                  </th>
                )}
                <ColumnHeader table="tasks" col="due" kind="date" label={t("موعد")} />
                <ColumnHeader table="tasks" col="subject" label={t("کار")} />
                <ColumnHeader table="tasks" col="about" label={t("درباره")} />
                <ColumnHeader table="tasks" col="owner" label={t("مسئول")} />
              </tr>
            </thead>
            <tbody>
              {shown_.map((r) => {
                const d = r.data as Record<string, unknown>;
                const bucket = dueOf(r.dueAt);
                const aboutHref = regardingHref(d);
                return (
                  <tr key={r.crmId} className="border-b border-border last:border-0 hover:bg-tint/40 has-[:checked]:bg-tint/70">
                    {writes !== "off" && (
                      <td className="px-3 py-3 align-top">
                        <input type="checkbox" name="ids" value={`${r.entity}:${r.crmId}`} form={BULK_FORM} aria-label={t("انتخاب")} className="mt-1 size-4 accent-purple-600" />
                      </td>
                    )}
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge tone={DUE_TONE[bucket]}>{r.dueAt ? shownDate(d, r.entity === "appointment" ? "scheduledstart" : "scheduledend", true) : DUE_LABEL.none}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-secondary">{tn(HISTORY_TYPES[r.entity]?.label)} · </span>
                      <Link href={`/ops/old-crm/${r.entity}/${r.crmId}`} className="font-medium text-purple-900 hover:text-purple-600 hover:underline">
                        {shown(d, "subject") ?? tn(HISTORY_TYPES[r.entity]?.label)}
                      </Link>
                      {writes !== "off" && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <CloseActivityButton entity={r.entity} id={r.crmId} returnPath="/ops/tasks" dry={writes === "dry"} />
                          <CancelActivityButton entity={r.entity} id={r.crmId} returnPath="/ops/tasks" dry={writes === "dry"} />
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {aboutHref ? (
                        <Link href={aboutHref} className="text-purple-900 hover:text-purple-600 hover:underline">
                          {shown(d, "regardingobjectid") ?? "—"}
                        </Link>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                    <td className="min-w-[13rem] px-4 py-3">
                      {writes !== "off" ? (
                        <TaskPeople
                          kind="crm"
                          entity={r.entity}
                          id={r.crmId}
                          owner={typeof d._ownerid_value === "string" ? { id: d._ownerid_value.toLowerCase(), name: shown(d, "ownerid") ?? "—" } : null}
                          shared={sharedOf(r.crmId)}
                          users={people}
                          returnPath="/ops/tasks"
                          dry={writes === "dry"}
                        />
                      ) : (
                        <span className="text-xs text-secondary">{shown(d, "ownerid") ?? "—"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {writes !== "off" && rows.length > 0 && <BulkTaskBar users={people} returnPath="/ops/tasks" dry={writes === "dry"} />}

      {(page > 1 || hasNext) && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link href={href({ page: page > 2 ? String(page - 1) : null })} className="font-medium text-purple-600 hover:underline">
              {t("صفحه قبل")}
            </Link>
          )}
          <span className="text-secondary">{t("صفحه {n}", { n: page.toLocaleString(intl) })}</span>
          {hasNext && (
            <Link href={href({ page: String(page + 1) })} className="font-medium text-purple-600 hover:underline">
              {t("صفحه بعد")}
            </Link>
          )}
        </div>
      )}
    </>
  );
}

async function DueTile({ href, active, label, value, danger }: { href: string; active: boolean; label: string; value: number; danger?: boolean }) {
  const { intl } = await getOpsI18n();
  return (
    <Link href={href} className={`rounded-2xl border bg-white p-4 transition-colors ${active ? "border-purple-600" : "border-border hover:border-purple-600"}`}>
      <p className="text-xs text-secondary">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${danger && value ? "text-danger" : "text-purple-900"}`}>{value.toLocaleString(intl)}</p>
    </Link>
  );
}

async function SiteTasks({ userId, scope, status }: { userId: string; scope: string; status: string }) {
  const { t } = await getOpsI18n();
  const tasks = await prisma.task.findMany({
    where: {
      ...(scope === "mine" ? { OR: [{ assigneeId: userId }, { shares: { some: { userId } } }] } : {}),
      ...(status === "open" ? { status: "OPEN" } : status === "done" ? { status: "DONE" } : {}),
    },
    orderBy: [{ status: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    include: {
      assignee: { select: { name: true } },
      lead: { select: { id: true, name: true } },
      contract: { select: { id: true, provider: true, productName: true } },
      serviceRequest: { select: { id: true, subject: true } },
      customer: { select: { id: true, name: true } },
    },
    take: 100,
  });

  function linkFor(task: (typeof tasks)[number]) {
    if (task.lead) return { href: `/ops/leads/${task.lead.id}`, label: task.lead.name };
    if (task.serviceRequest) return { href: `/ops/tickets/${task.serviceRequest.id}`, label: task.serviceRequest.subject };
    if (task.contract) return { href: `/ops/contracts?view=site`, label: `${task.contract.provider} — ${task.contract.productName}` };
    if (task.customer) return { href: `/ops/customers/${task.customer.id}`, label: task.customer.name };
    return null;
  }

  const base = "/ops/tasks?source=site";
  return (
    <>
      <div className="mt-6 rounded-2xl border border-border bg-white p-4">
        <QuickAddTask returnPath="/ops/tasks" />
      </div>

      <div className="mt-5 flex items-center gap-2 text-xs font-medium">
        <FilterLink label={t("تسک‌های من")} active={scope === "mine"} href={`${base}&scope=mine&status=${status}`} />
        <FilterLink label={t("همه")} active={scope === "all"} href={`${base}&scope=all&status=${status}`} />
        <span className="mx-1 text-border-strong">·</span>
        <FilterLink label={t("باز")} active={status === "open"} href={`${base}&scope=${scope}&status=open`} />
        <FilterLink label={t("انجام‌شده")} active={status === "done"} href={`${base}&scope=${scope}&status=done`} />
        <FilterLink label={t("همه")} active={status === "all"} href={`${base}&scope=${scope}&status=all`} />
      </div>

      <div className="mt-4 space-y-2">
        {tasks.length === 0 ? (
          <EmptyState icon={ListChecks} title={t("چیزی اینجا نیست")} body={t("یکی از بالا اضافه کنید، یا فیلترها را عوض کنید تا تسک‌های محدوده یا وضعیت دیگری را ببینید.")} />
        ) : (
          <TaskList tasks={tasks.map((task) => ({ ...task, link: linkFor(task) }))} returnPath="/ops/tasks" />
        )}
      </div>
    </>
  );
}

function FilterLink({ label, active, href }: { label: string; active: boolean; href: string }) {
  return (
    <Link href={href} className={`rounded-full px-3 py-1.5 transition-colors ${active ? "bg-purple-600 text-white" : "border border-border-strong text-purple-900 hover:border-purple-600"}`}>
      {label}
    </Link>
  );
}
