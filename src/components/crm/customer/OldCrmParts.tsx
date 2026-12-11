import Link from "next/link";
import { MixedLine } from "@/components/shared/MixedText";
import type { Icon } from "@phosphor-icons/react";
import { CalendarBlank, EnvelopeSimple, ListChecks, NotePencil, Paperclip, Phone } from "@phosphor-icons/react/dist/ssr";
import { Badge, type BadgeTone } from "@/components/shared/Badge";
import type { CrmRow } from "@/lib/crm/customer360";

import { getOpsI18n } from "@/lib/ops-i18n/server";
/**
 * Pieces of the Customer 360 that show old-CRM (Dynamics mirror) records: contract and ticket cards and the merged
 * history of tasks, e-mails, calls, appointments and notes. Read-only until write-back to Dynamics exists — every
 * item links to the full record (/ops/old-crm/…), laid out like its Dynamics form.
 */

const F = "@OData.Community.Display.V1.FormattedValue";
type Data = Record<string, unknown>;

/** A field as Dynamics displays it (lookups by their name), trimmed; null when empty. */
export function shown(data: Data, field: string): string | null {
  const lookup = `_${field}_value`;
  const v = data[lookup + F] ?? data[field + F] ?? (lookup in data ? null : data[field]);
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s || null;
}

// Dynamics' built-in status texts are English; the custom ones (مرحله، وضعیت) are already Persian.
const STANDARD_FA: Record<string, string> = {
  Open: "باز", Completed: "انجام‌شده", Canceled: "لغوشده", Cancelled: "لغوشده", Scheduled: "زمان‌بندی‌شده",
  Active: "فعال", Resolved: "حل‌شده", Won: "موفق", Lost: "ناموفق", "In Progress": "در جریان", "On Hold": "متوقف",
  "Out-Sold": "از دست رفته", Made: "انجام‌شده", Received: "دریافت‌شده", Sent: "ارسال‌شده", Draft: "پیش‌نویس",
  Incoming: "ورودی", Outgoing: "خروجی", Low: "پایین", Normal: "عادی", High: "بالا",
};
/** A status as Persian operators read it. */
export const statusFa = (text: string | null) => (text ? (STANDARD_FA[text] ?? text) : null);

/** Dates as the rest of /ops shows them (Gregorian; Persian digits unless `intl` says otherwise); date-only fields without a time. */
export function shownDate(data: Data, field: string, withTime = false, intl = "fa-IR"): string | null {
  const raw = data[field];
  if (typeof raw !== "string" || !raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return withTime
    ? d.toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })
    : d.toLocaleDateString(intl, { calendar: "gregory", timeZone: "Europe/Berlin" });
}

// Contracts and tickets open their workspace pages; everything else the Dynamics-form view of the mirror.
const recordHref = (r: CrmRow) =>
  r.entity === "opportunity" ? `/ops/contracts/${r.crmId}` : r.entity === "incident" ? `/ops/tickets/${r.crmId}` : `/ops/old-crm/${r.entity}/${r.crmId}`;

// Dynamics statecode: opportunity 0 open / 1 won / 2 lost; incident 0 active / 1 resolved / 2 cancelled.
const STATE_TONE: Record<string, BadgeTone[]> = { opportunity: ["purple", "success", "neutral"], incident: ["warning", "success", "neutral"] };
const stateTone = (r: CrmRow): BadgeTone => STATE_TONE[r.entity]?.[Number(r.data.statecode)] ?? "neutral";

function Meta({ items }: { items: [string, string | null][] }) {
  const filled = items.filter(([, v]) => v);
  if (!filled.length) return null;
  return (
    <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary">
      {filled.map(([label, value]) => (
        <div key={label} className="flex gap-1">
          <dt>{label}:</dt>
          <dd className="text-body">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * When an open task is due, as the old CRM colours it (operators 2026-12-09): due today or overdue → red, later → blue.
 * Days in Berlin time.
 */
export type Due = "late" | "today" | "later" | "none";
export function taskDue(data: Data): Due {
  const raw = data.scheduledend;
  if (typeof raw !== "string" || !raw) return "none";
  const day = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const due = day(new Date(raw)), today = day(new Date());
  return due < today ? "late" : due === today ? "today" : "later";
}
const DUE_TONE: Record<Due, BadgeTone> = { late: "danger", today: "danger", later: "info", none: "neutral" };

/** The due date of an open task as a coloured chip («امروز», «عقب‌افتاده · date», «موعد date»). */
export async function TaskDue({ data }: { data: Data }) {
  const { t, intl } = await getOpsI18n();
  const due = taskDue(data);
  const date = shownDate(data, "scheduledend", false, intl);
  const label = due === "today" ? t("امروز") : due === "late" ? t("عقب‌افتاده · {date}", { date: date ?? "" }) : due === "later" ? t("موعد {date}", { date: date ?? "" }) : t("بدون موعد");
  return <Badge tone={DUE_TONE[due]}>{label}</Badge>;
}

/** An old-CRM contract; `tasks` = its open tasks (shown with their due colour, like the old CRM's list). */
export async function ContractCard({ r, tasks = [] }: { r: CrmRow; tasks?: CrmRow[] }) {
  const { t, tn, intl } = await getOpsI18n();
  const d = r.data;
  const owner = shown(d, "ownerid");
  const amount = typeof d.new_mablaq === "number" && d.new_mablaq > 0 ? `${d.new_mablaq.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` : null;
  return (
    <Link href={`/ops/contracts/${r.crmId}`} className="block rounded-xl border border-border p-3 text-sm transition-colors hover:border-purple-600">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-purple-900">{shown(d, "name") ?? t("قرارداد بدون عنوان")}</p>
          <p className="text-xs text-secondary">{[shown(d, "new_category"), shown(d, "parentaccountid"), shown(d, "new_contract_company")].filter(Boolean).join(" · ")}</p>
          {/* Each contract's own owner, not the customer's (operators 2026-12-09: contracts of one customer can belong to different colleagues). */}
          {owner && (
            <p className="mt-1 text-xs">
              <span className="text-secondary">{t("مسئول")}: </span>
              <span className="font-semibold text-purple-900">{owner}</span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {shown(d, "new_step") && <Badge tone={stateTone(r)}>{shown(d, "new_step")}</Badge>}
          {tn(shown(d, "statuscode")) && <Badge>{tn(statusFa(shown(d, "statuscode")))}</Badge>}
        </div>
      </div>
      <Meta
        items={[
          [t("شروع"), shownDate(d, "new_startdate", false, intl)],
          [t("پایان"), shownDate(d, "new_dateend", false, intl)],
          [t("مهلت لغو"), shownDate(d, "new_datelaqve", false, intl)],
          [t("لغو شد"), shownDate(d, "new_cancellation_date", false, intl)],
          [t("مدت"), tn(shown(d, "new_modat"))],
          [t("مبلغ"), amount && [amount, tn(shown(d, "new_mah"))].filter(Boolean).join(" / ")],
          ["Vertragsnummer", shown(d, "new_shomareh")],
          [t("کد"), shown(d, "new_code")],
        ]}
      />
      {tasks.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-border pt-2">
          {tasks.map((task) => (
            <li key={task.crmId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <TaskDue data={task.data} />
              <span className="min-w-0 text-body">{shown(task.data, "subject") ?? t("تسک")}</span>
              {shown(task.data, "ownerid") && <span className="text-secondary">· {shown(task.data, "ownerid")}</span>}
            </li>
          ))}
        </ul>
      )}
    </Link>
  );
}

export async function TicketCard({ r }: { r: CrmRow }) {
  const { t, tn, intl } = await getOpsI18n();
  const d = r.data;
  return (
    <Link href={recordHref(r)} className="block rounded-xl border border-border p-3 text-sm transition-colors hover:border-purple-600">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-purple-900">{shown(d, "title") ?? t("تیکت بدون عنوان")}</p>
          <p className="text-xs text-secondary">{[shown(d, "new_category"), shown(d, "new_opportunity")].filter(Boolean).join(" · ")}</p>
        </div>
        <Badge tone={stateTone(r)}>{tn(shown(d, "new_status")) ?? tn(statusFa(shown(d, "statuscode"))) ?? "—"}</Badge>
      </div>
      <Meta
        items={[
          [t("شماره"), shown(d, "ticketnumber")],
          [t("ایجاد"), shownDate(d, "createdon", false, intl)],
          [t("مسئول"), shown(d, "ownerid")],
        ]}
      />
    </Link>
  );
}

export const HISTORY_TYPES: Record<string, { label: string; icon: Icon }> = {
  email: { label: "ایمیل", icon: EnvelopeSimple },
  phonecall: { label: "تماس", icon: Phone },
  task: { label: "تسک", icon: ListChecks },
  appointment: { label: "قرار", icon: CalendarBlank },
  annotation: { label: "یادداشت", icon: NotePencil },
};

/** When an activity happened: completed → its end, else created. */
export const happenedAt = (r: CrmRow) => {
  const v = (r.data.actualend ?? r.data.createdon) as string | undefined;
  return v ? new Date(v).getTime() : 0;
};

/** Text of an HTML or plain field (e-mail bodies, descriptions) without tags and entities. */
export const plain = (html: unknown) =>
  typeof html === "string"
    ? html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
    : "";

export async function HistoryItem({ r, customerId }: { r: CrmRow; customerId: string }) {
  const { t, tn } = await getOpsI18n();
  const d = r.data;
  const type = HISTORY_TYPES[r.entity];
  const Icon = type?.icon ?? NotePencil;
  const isNote = r.entity === "annotation";
  const title = shown(d, "subject") ?? (isNote ? shown(d, "filename") : null) ?? tn(type?.label) ?? r.entity;
  const body = plain(isNote ? d.notetext : d.description);
  // "About" only when the activity is filed on something other than the person (e.g. a contract or a ticket).
  const aboutId = (d._regardingobjectid_value ?? d._objectid_value) as string | undefined;
  const about = aboutId && aboutId.toLowerCase() !== customerId.toLowerCase() ? (shown(d, "regardingobjectid") ?? shown(d, "objectid")) : null;
  const when = shownDate(d, typeof d.actualend === "string" ? "actualend" : "createdon", true);
  const who = shown(d, "ownerid") ?? shown(d, "createdby");
  // Sales team 2026-11-28 (old CRM's timeline reads better): each entry its own card, the person's initials as an avatar,
  // name + type + time on one line, the title and the text in readable sizes, room between entries.
  return (
    <li className="flex gap-3 rounded-xl border border-border bg-white p-3 transition-colors hover:border-border-strong">
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
        style={{ backgroundColor: avatarColor(who ?? "?") }}
        aria-hidden
      >
        {initials(who)}
      </span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {who && <span className="font-semibold text-purple-900">{who}</span>}
          <span className="inline-flex items-center gap-1 rounded-full bg-tint px-2 py-0.5 font-medium text-purple-900">
            <Icon size={12} weight="bold" aria-hidden />
            {tn(type?.label)}
          </span>
          {shown(d, "directioncode") && <span className="text-secondary">{tn(statusFa(shown(d, "directioncode")))}</span>}
          {r.entity === "task" && tn(shown(d, "statecode")) && <span className="text-secondary">{tn(statusFa(shown(d, "statecode")))}</span>}
          {r.entity === "task" && Number(d.statecode) === 0 && <TaskDue data={d} />}
          <span className="ms-auto whitespace-nowrap text-secondary">{when}</span>
        </div>
        <Link href={recordHref(r)} className="mt-1.5 block text-sm font-semibold text-body hover:text-purple-600 hover:underline">
          {title}
        </Link>
        {about && <p className="mt-0.5 text-xs text-secondary">{t("درباره:")} {about}</p>}
        {body && (
          <p dir="auto" className="mt-1.5 line-clamp-4 whitespace-pre-line text-start text-[13px] leading-relaxed text-body">
            <Linkified text={body} />
          </p>
        )}
        {isNote && d.isdocument === true && Number(d.filesize) > 0 && (
          <a
            href={`/api/crm-files/${r.crmId}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 rounded-full border border-border-strong px-2.5 py-1 text-xs font-medium text-purple-900 hover:border-purple-600"
          >
            <Paperclip size={12} /> <span className="font-latin">{String(d.filename ?? t("فایل"))}</span>
          </a>
        )}
      </div>
    </li>
  );
}

/** Up to two initials of a person's name (Latin or Persian). */
function initials(name: string | null) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** A steady colour per person, so the same colleague always has the same avatar. */
function avatarColor(name: string) {
  const palette = ["#3a6491", "#2f7d6d", "#8a5a9e", "#b0663a", "#4f6b2f", "#a04a5f", "#5b5fa8", "#6b6b6b"];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/** A filter link styled as a chip (history type, contract view …). */
export function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? "border-purple-600 bg-purple-600 text-white" : "border-border-strong text-purple-900 hover:border-purple-600"}`}
    >
      {children}
    </Link>
  );
}

/** Text with its http(s) links clickable (notes often point at files on cdn.tarefe.de). */
function Linkified({ text }: { text: string }) {
  // The old CRM's file plugin leaves "##https://cdn.tarefe.de/<table>/<id>.<ext>" in the note text once a file is moved
  // to the CDN (operators 2026-12-09: shown as a cut-off address) — shown as a file button instead.
  const parts = text.replace(/#{2}(?=https?:\/\/cdn\.tarefe\.de\/)/g, "").split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 && /^https?:\/\/cdn\.tarefe\.de\//.test(part) ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noreferrer"
            className="mx-0.5 inline-flex items-center gap-1 rounded-full border border-border-strong px-2 py-0.5 align-middle text-xs font-medium text-purple-900 hover:border-purple-600"
          >
            <Paperclip size={12} aria-hidden /> <span className="font-latin">{(part.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "file").toUpperCase()}</span>
          </a>
        ) : i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="font-latin text-purple-600 underline">
            {part.replace(/^https?:\/\//, "").slice(0, 60)}
            {part.length > 68 ? "…" : ""}
          </a>
        ) : (
          <MixedLine key={i} text={part} />
        ),
      )}
    </>
  );
}

/** Where an activity's «درباره» (regarding) record opens: contracts, customers, tickets, leads have their pages. */
export function regardingHref(data: Data): string | null {
  const id = data._regardingobjectid_value;
  const type = data["_regardingobjectid_value@Microsoft.Dynamics.CRM.lookuplogicalname"];
  if (typeof id !== "string" || typeof type !== "string") return null;
  const page: Record<string, string> = { opportunity: "contracts", contact: "customers", incident: "tickets", lead: "leads" };
  return page[type] ? `/ops/${page[type]}/${id}` : `/ops/old-crm/${type}/${id}`;
}
