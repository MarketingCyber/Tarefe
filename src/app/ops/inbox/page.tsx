import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowSquareOut, FilePdf } from "@phosphor-icons/react/dist/ssr";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessPipeline } from "@/lib/permissions";
import { writeMode } from "@/lib/dynamics/write";
import { contractsOf } from "@/lib/crm/doc-inbox/match";
import { isPolicy } from "@/lib/crm/doc-inbox/summary";
import { aiQueue, bulk } from "@/lib/crm/doc-inbox/bulk-state";
import { aiEnabled } from "@/lib/crm/doc-inbox/ai";
import { archiveInbox, commentInbox, parkInbox, referInbox, restoreInbox, setInboxVisible } from "@/lib/crm/doc-inbox/actions";
import { InboxUpload } from "@/components/crm/inbox/InboxUpload";
import { InboxLiveRefresh } from "@/components/crm/inbox/InboxLiveRefresh";
import { InboxAssign } from "@/components/crm/inbox/InboxAssign";
import { InboxAiReread, InboxFileAllSure, InboxFileNewPolicies, InboxRevert } from "@/components/crm/inbox/InboxRevert";
import { FilterChip } from "@/components/crm/customer/OldCrmParts";
import { Badge, type BadgeTone } from "@/components/shared/Badge";
import { MixedText } from "@/components/shared/MixedText";
import { getOpsI18n } from "@/lib/ops-i18n/server";
import { newPolicyIds } from "@/lib/crm/doc-inbox/new-policies";
import type { InboxDocument } from "@prisma/client";

/**
 * «صندوق مدارک» — incoming letters filed on the right customer / contract (owner's spec 2026-11-29):
 *  - upload any number of PDFs / photos; each is read and matched (lib/crm/doc-inbox);
 *  - «پیشنهادها»: a person checks and clicks «ثبت» (or «ثبت همه مطمئن‌ها» for those matched by contract number);
 *  - «بدون صاحب»: documents nobody could be assigned to — assign by hand, leave a note, refer to a colleague, archive;
 *  - «ثبت‌شده»: every filing can be undone («برگرداندن»), and «نمایش به مشتری» switched on or off;
 *  - «بایگانی»: not a customer document / duplicates — can be restored.
 * Open to everyone with CRM access.
 */
export const dynamic = "force-dynamic";

const TABS = ["pending", "unassigned", "filed", "archived"] as const;
type Tab = (typeof TABS)[number];
const STATUS: Record<Tab, InboxDocument["status"]> = { pending: "PENDING", unassigned: "UNASSIGNED", filed: "FILED", archived: "ARCHIVED" };
const CONF: Record<string, { label: string; tone: BadgeTone }> = {
  number: { label: "با شماره قرارداد", tone: "success" },
  product: { label: "بیمه‌گر و نوع بیمه", tone: "purple" },
  customer: { label: "فقط مشتری", tone: "warning" },
  none: { label: "نامشخص", tone: "neutral" },
};

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { t, intl } = await getOpsI18n();
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/ops/inbox");
  if (!canAccessPipeline(session.user.role)) redirect("/ops");
  const tab: Tab = (TABS as readonly string[]).includes((await searchParams).tab ?? "") ? ((await searchParams).tab as Tab) : "pending";
  const dry = writeMode() !== "on";

  const [counts, docs, sure, staff, newPolicies] = await Promise.all([
    prisma.inboxDocument.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.inboxDocument.findMany({
      where: { status: STATUS[tab] },
      orderBy: tab === "filed" ? { filedAt: "desc" } : tab === "pending" ? [{ confidence: "asc" }, { createdAt: "asc" }] : { createdAt: "desc" },
      take: 60,
    }),
    prisma.inboxDocument.count({ where: { status: "PENDING", confidence: "number" } }),
    tab === "unassigned" ? prisma.user.findMany({ where: { active: true, role: { in: ["ADVISOR", "ADMIN", "LEAD_MANAGER", "MARKETER"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    tab === "pending" ? newPolicyIds().then((ids) => ids.length) : 0,
  ]);
  const count = (s: InboxDocument["status"]) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const fa = (n: number) => n.toLocaleString(intl);
  // Contracts of each suggested customer, for the contract picker.
  const contracts = new Map<string, Awaited<ReturnType<typeof contractsOf>>>();
  if (tab === "pending" || tab === "unassigned")
    for (const id of [...new Set(docs.map((d) => d.customerCrmId).filter((x): x is string => !!x))]) contracts.set(id, await contractsOf(id));
  const order = ["number", "product", "customer", "none"];
  const groups = tab === "pending" ? order.map((c) => [c, docs.filter((d) => (d.confidence ?? "none") === c)] as const).filter(([, l]) => l.length) : [[tab, docs] as const];

  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-purple-900">{t("صندوق مدارک")}</h1>
      <p className="mt-1 max-w-[80ch] text-sm text-secondary">
        {t("نامه‌های رسیده از شرکت‌ها را این‌جا بگذارید: هر نامه خوانده می‌شود و مشتری و قراردادش پیشنهاد می‌شود. با «ثبت»، نامه با فایلش روی قرارداد (یا مشتری) در CRM قدیم ثبت می‌شود؛ هر ثبت را می‌شود برگرداند.")}
      </p>
      {dry && <p className="mt-2 inline-block rounded-lg bg-warning-bg px-3 py-1.5 text-xs font-medium text-warning">{t("حالت آزمایشی: ثبت‌ها در CRM قدیم نوشته نمی‌شوند.")}</p>}

      <div className="mt-5">
        <InboxUpload />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-1.5">
        <FilterChip href="/ops/inbox" active={tab === "pending"}>
          {t("پیشنهادها ({n})", { n: fa(count("PENDING")) })}
        </FilterChip>
        <FilterChip href="/ops/inbox?tab=unassigned" active={tab === "unassigned"}>
          {t("بدون صاحب ({n})", { n: fa(count("UNASSIGNED")) })}
        </FilterChip>
        <FilterChip href="/ops/inbox?tab=filed" active={tab === "filed"}>
          {t("ثبت‌شده ({n})", { n: fa(count("FILED")) })}
        </FilterChip>
        <FilterChip href="/ops/inbox?tab=archived" active={tab === "archived"}>
          {t("بایگانی ({n})", { n: fa(count("ARCHIVED")) })}
        </FilterChip>
        {(tab === "pending" || tab === "unassigned") && (
          <span className="ms-auto flex flex-wrap items-center gap-2">
            {aiEnabled() && !aiQueue.running && <InboxAiReread count={count("PENDING") + count("UNASSIGNED")} />}
            {tab === "pending" && !aiQueue.running && <InboxFileAllSure count={sure} />}
            {tab === "pending" && !aiQueue.running && <InboxFileNewPolicies count={newPolicies} />}
          </span>
        )}
      </div>

      <InboxLiveRefresh active={aiQueue.running > 0 || bulk.running} />
      {aiQueue.running > 0 && (
        <p className="mt-4 rounded-xl border border-purple-200 bg-tint px-4 py-2.5 text-sm text-purple-900">
          {t("هوش مصنوعی در حال خواندن نامه‌هاست: {done} از {total} — صفحه خودش به‌روز می‌شود. تا تمام نشده، ثبت نکنید.", { done: fa(aiQueue.done), total: fa(aiQueue.total) })}
        </p>
      )}
      {aiQueue.running === 0 && aiQueue.failed > 0 && (
        <p className="mt-4 rounded-xl border border-danger/30 px-4 py-2.5 text-sm text-danger">
          {t("{n} نامه با هوش مصنوعی خوانده نشد ({why}) — خلاصه آن‌ها از روی متن ساخته شده؛ قبل از ثبت بررسی کنید.", { n: fa(aiQueue.failed), why: aiQueue.lastError ?? "" })}
        </p>
      )}

      {bulk.running ? (
        <p className="mt-4 rounded-xl border border-purple-200 bg-tint px-4 py-2.5 text-sm text-purple-900">
          {t("در حال ثبت دسته‌ای: {done} از {total} (شروع توسط {name}) — صفحه خودش به‌روز می‌شود.", { done: fa(bulk.done), total: fa(bulk.total), name: bulk.by })}
        </p>
      ) : bulk.finishedAt && Date.now() - bulk.finishedAt.getTime() < 30 * 60_000 ? (
        <p className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${bulk.error ? "border-danger/30 text-danger" : "border-border text-success"}`}>
          {bulk.error ? t("ثبت دسته‌ای متوقف شد: {why}", { why: bulk.error }) : t("ثبت دسته‌ای تمام شد: {done} از {total}.", { done: fa(bulk.done), total: fa(bulk.total) })}
        </p>
      ) : null}

      {docs.length === 0 && <p className="mt-6 rounded-xl border border-border bg-white p-4 text-sm text-secondary">{t("موردی نیست.")}</p>}

      {groups.map(([key, list]) => (
        <section key={key} className="mt-6">
          {tab === "pending" && (
            <h2 className="mb-2 flex items-center gap-2 text-[15px] font-bold text-purple-900">
              <Badge tone={CONF[key]?.tone ?? "neutral"}>{t(CONF[key]?.label ?? key)}</Badge>
              <span className="text-xs font-medium text-secondary">{fa(list.length)}</span>
            </h2>
          )}
          <div className="space-y-3">
            {list.map((d) => (
              <article key={d.id} id={d.id} className="grid gap-4 rounded-2xl border border-border bg-white p-4 shadow-[var(--shadow-card)] @3xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                <DocFacts d={d} />
                <div className="border-border @3xl:border-s @3xl:ps-4">
                  {(tab === "pending" || tab === "unassigned") && (
                    <>
                      <InboxAssign
                        id={d.id}
                        customer={d.customerCrmId ? { id: d.customerCrmId, name: d.customerName ?? "—", no: null } : null}
                        candidates={(Array.isArray(d.candidates) ? (d.candidates as { id: string; name: string; no: string | null }[]) : []).slice(0, 3)}
                        contractId={d.contractCrmId}
                        contracts={d.customerCrmId ? (contracts.get(d.customerCrmId) ?? []) : []}
                        visible={d.visibleToCustomer}
                        followUp={d.followUp}
                        outgoing={d.outgoing}
                        policy={isPolicy(d.summary)}
                        dry={dry}
                      />
                      <OtherActions d={d} tab={tab} staff={staff} />
                    </>
                  )}
                  {tab === "filed" && <FiledSide d={d} />}
                  {tab === "archived" && (
                    <form action={restoreInbox}>
                      <input type="hidden" name="id" value={d.id} />
                      <button className="press rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 hover:border-purple-600">{t("برگرداندن به فهرست")}</button>
                    </form>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

async function DocFacts({ d }: { d: InboxDocument }) {
  const { t, intl } = await getOpsI18n();
  return (
    <div className="min-w-0">
      <a href={`/api/inbox/${d.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-purple-900 hover:text-purple-600 hover:underline">
        <FilePdf size={18} aria-hidden />
        <span className="font-latin break-all text-sm">{d.filename}</span>
        <ArrowSquareOut size={12} aria-hidden />
      </a>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm @xl:grid-cols-4">
        <Fact label={t("نوع نامه")} value={d.docType} />
        <Fact label={t("شرکت")} value={d.insurer} />
        <Fact label={t("تاریخ نامه")} value={d.docDate} />
        <Fact label={t("بارگذاری")} value={`${d.uploadedByName} · ${d.createdAt.toLocaleDateString(intl, { calendar: "gregory" })}`} />
      </dl>
      {d.summary && (
        <div className="mt-3 rounded-xl border border-border bg-tint/50 px-3 py-2">
          <p className="text-xs font-semibold text-secondary">{t("خلاصه نامه")}</p>
          <MixedText text={d.summary} className="mt-0.5 space-y-0.5 text-sm leading-relaxed text-body" />
        </div>
      )}
      {d.outgoing && <p className="mt-2 inline-block rounded-full bg-tint px-2 py-0.5 text-xs font-medium text-secondary">{t("ایمیل / نامه خود تعرفه (خروجی)")}</p>}
      {d.numbers.length > 0 && <p className="font-latin mt-2 text-xs text-secondary [overflow-wrap:anywhere]">{d.numbers.join(" · ")}</p>}
      {d.reason && <p className="mt-2 text-xs text-body">{t(d.reason)}</p>}
      {d.comment && <p className="mt-1 rounded-lg bg-tint px-2 py-1 text-xs text-body">{d.comment}</p>}
      {d.revertedAt && (
        <p className="mt-1 text-xs text-warning">
          {t("برگردانده شده توسط {name} · {date}", { name: d.revertedByName ?? "—", date: d.revertedAt.toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short" }) })}
        </p>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-secondary">{label}</dt>
      <dd className="mt-0.5 truncate font-semibold text-body" dir="auto">
        {value ?? "—"}
      </dd>
    </div>
  );
}

async function OtherActions({ d, tab, staff }: { d: InboxDocument; tab: Tab; staff: { id: string; name: string }[] }) {
  const { t } = await getOpsI18n();
  const field = "rounded-lg border border-border-strong bg-white px-2 py-1 text-xs";
  const btn = "press rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 hover:border-purple-600";
  return (
    <details className="mt-3 border-t border-border pt-2">
      <summary className="cursor-pointer text-xs font-medium text-secondary hover:text-purple-600">{t("کارهای دیگر")}</summary>
      <div className="mt-2 space-y-2">
        {tab === "pending" && (
          <form action={parkInbox} className="flex flex-wrap items-center gap-1.5">
            <input type="hidden" name="id" value={d.id} />
            <input name="comment" placeholder={t("چرا؟ (اختیاری)")} className={`${field} min-w-0 flex-1`} />
            <button className={btn}>{t("انتقال به بدون صاحب")}</button>
          </form>
        )}
        {tab === "unassigned" && (
          <>
            <form action={commentInbox} className="flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="id" value={d.id} />
              <input name="comment" defaultValue={d.comment ?? ""} placeholder={t("یادداشت برای همکاران")} className={`${field} min-w-0 flex-1`} />
              <button className={btn}>{t("ذخیره یادداشت")}</button>
            </form>
            <form action={referInbox} className="flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="id" value={d.id} />
              <select name="assigneeId" required defaultValue="" className={`${field} min-w-0 flex-1`}>
                <option value="" disabled>
                  {t("ارجاع به همکار…")}
                </option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button className={btn}>{t("ارجاع (تسک برای او)")}</button>
            </form>
          </>
        )}
        <form action={archiveInbox} className="flex flex-wrap items-center gap-1.5">
          <input type="hidden" name="id" value={d.id} />
          <select name="reason" className={`${field} min-w-0 flex-1`} defaultValue="نامه مشتری نیست (مثلاً نامه به خود تعرفه)">
            <option>{t("نامه مشتری نیست (مثلاً نامه به خود تعرفه)")}</option>
            <option>{t("تکراری است")}</option>
            <option>{t("قبلاً دستی در CRM ثبت شده")}</option>
            <option>{t("دلیل دیگر")}</option>
          </select>
          <button className={btn}>{t("بایگانی")}</button>
        </form>
        <Link href={`/api/inbox/${d.id}`} target="_blank" className="inline-block text-xs text-purple-600 hover:underline">
          {t("باز کردن فایل")}
        </Link>
      </div>
    </details>
  );
}

async function FiledSide({ d }: { d: InboxDocument }) {
  const { t, intl } = await getOpsI18n();
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-xs text-secondary">{t("مشتری:")} </span>
        <Link href={`/ops/customers/${d.customerCrmId}`} className="font-semibold text-purple-900 hover:underline">
          <bdi>{d.customerName}</bdi>
        </Link>
      </p>
      <p>
        <span className="text-xs text-secondary">{t("قرارداد:")} </span>
        {d.contractCrmId ? (
          <Link href={`/ops/contracts/${d.contractCrmId}`} className="font-semibold text-purple-900 hover:underline">
            <bdi>{d.contractName}</bdi> {d.contractNumber && <span className="font-latin text-xs text-secondary">{d.contractNumber}</span>}
          </Link>
        ) : (
          <span className="text-secondary">{t("فقط روی مشتری")}</span>
        )}
      </p>
      <p className="text-xs text-secondary">
        {t("ثبت توسط {name} · {date}", { name: d.filedByName ?? "—", date: d.filedAt?.toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short" }) ?? "" })}
        {d.filedDry && <span className="ms-1 rounded bg-warning-bg px-1 text-warning">{t("آزمایشی")}</span>}
      </p>
      {Array.isArray(d.crmChanges) && d.crmChanges.length > 0 && (
        <p className="text-xs text-secondary">
          {t("در قرارداد تغییر کرد:")}{" "}
          {(d.crmChanges as { field: string }[])
            .map((c) => t(c.field === "new_police_downloaded" ? "پلیسه دانلود شد" : c.field === "new_shomareh" ? "شماره قرارداد" : c.field === "new_startdate" ? "تاریخ شروع" : "تاریخ اتمام"))
            .join("، ")}
        </p>
      )}
      <p className="text-xs text-secondary">{d.crmTaskId ? t("تسک پیگیری برای مسئول مشتری ساخته شد.") : d.followUp && !d.outgoing && !d.filedDry ? t("تسک پیگیری ساخته نشد.") : t("بدون تسک پیگیری")}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <form action={setInboxVisible} className="flex items-center gap-1.5">
          <input type="hidden" name="id" value={d.id} />
          <input type="hidden" name="visible" value={d.visibleToCustomer ? "0" : "1"} />
          <Badge tone={d.visibleToCustomer ? "success" : "neutral"}>{d.visibleToCustomer ? t("مشتری می‌بیند") : t("مشتری نمی‌بیند")}</Badge>
          <button className="text-xs font-medium text-purple-600 hover:underline">{d.visibleToCustomer ? t("پنهان کن") : t("نشان بده")}</button>
        </form>
        <InboxRevert id={d.id} />
      </div>
    </div>
  );
}
