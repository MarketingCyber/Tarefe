import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canAccessPipeline } from "@/lib/permissions";
import { CALL_RESULTS, CONTACT_FIELDS, LEAD_CLOSE_REASONS, LEAD_OPEN_REASONS, LEAD_STAGES, assignableUsers, writeMode } from "@/lib/dynamics/write";
import { personKeys } from "@/lib/dynamics/identity";
import { plainText } from "@/lib/dynamics/view";
import { AssignForm, ContactEditForm, CallResultForm, CloseLeadForm, LeadStatusForm, QualifyLeadForm, ScheduleCallForm, UploadFileForm } from "@/components/crm/customer/CrmEditForms";

import { getOpsI18n } from "@/lib/ops-i18n/server";
import { RecordShare } from "@/components/crm/TaskPeople";
/**
 * «ویرایش در CRM قدیم»: the edits staff can make on an old-CRM lead, customer, contract or ticket from /ops —
 * lead stage / follow-up / close (leads only), assign, next call, upload a file. Hidden when writing is off or the
 * viewer isn't pipeline staff. Every change goes to Dynamics first (lib/dynamics/write.ts).
 */
/** What Dynamics moves / shares along (its own relationship settings, read 2026-12-11). */
const CASCADE_NOTE: Record<string, string> = {
  contact: "مثل CRM قدیم: تماس‌ها، قرارهای ملاقات و تیکت‌های این مشتری هم با او واگذار / به اشتراک گذاشته می‌شوند؛ قراردادها و تسک‌ها نه.",
  opportunity: "مثل CRM قدیم: تماس‌ها و قرارهای ملاقات این قرارداد هم با آن واگذار / به اشتراک گذاشته می‌شوند؛ تسک‌ها نه.",
  incident: "مثل CRM قدیم: تماس‌ها و قرارهای ملاقات این تیکت هم با آن واگذار / به اشتراک گذاشته می‌شوند؛ تسک‌ها نه.",
  lead: "مثل CRM قدیم: فقط خود سرنخ واگذار / به اشتراک گذاشته می‌شود.",
};

export async function CrmEditPanel({
  entity,
  id,
  data,
  state,
  returnPath,
  folded = false,
}: {
  entity: "lead" | "contact" | "opportunity" | "incident";
  id: string;
  data: Record<string, unknown>;
  state: number | null;
  returnPath: string;
  /** Closed by default behind its heading (customer / contract pages, where it isn't the main job; staff feedback 2026-11-18). */
  folded?: boolean;
}) {
  const { t } = await getOpsI18n();
  const mode = writeMode();
  const session = await auth();
  if (mode === "off" || !session?.user?.id || !canAccessPipeline(session.user.role)) return null;

  const [users, me, shares] = await Promise.all([
    assignableUsers(),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { crmUserId: true } }),
    prisma.crmShare.findMany({ where: { entity, crmId: id.toLowerCase() }, select: { crmUserId: true } }),
  ]);
  const shared = shares.map((s) => users.find((u) => u.id === s.crmUserId.toLowerCase())).filter((u): u is { id: string; name: string } => !!u);
  const dry = mode === "dry";
  const common = { entity, id, returnPath, dry };
  const ownerId = typeof data._ownerid_value === "string" ? data._ownerid_value.toLowerCase() : null;
  const myCrmId = me?.crmUserId?.toLowerCase() ?? null;
  const openLead = entity === "lead" && state === 0;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  // Lead → contract: whose contract it becomes (the lead's customer, else the one customer with its phone / e-mail).
  const customerName = openLead ? await leadCustomerName(data) : null;

  const title = (
    <>
      {t("ویرایش در CRM قدیم")}
      {dry ? t(" (آزمایشی — چیزی ارسال نمی‌شود)") : ""}
    </>
  );
  const body = (
    <>
      <p className="mt-1 text-xs text-secondary">{t("هر تغییر اول در CRM قدیم ثبت می‌شود و بعد اینجا نمایش داده می‌شود؛ نام شما در گزارش فعالیت می‌ماند.")}</p>

      <div className="mt-5 space-y-5 divide-y divide-border [&>*:not(:first-child)]:pt-5">
        <div>
          <p className="mb-2 text-xs font-medium text-secondary">{t("نتیجه تماس — بعد از هر تماس یک کلیک")}</p>
          <CallResultForm {...common} results={entity === "lead" ? CALL_RESULTS : CALL_RESULTS.filter(([r]) => r !== "wrong_number")} />
        </div>
        {openLead && (
          <LeadStatusForm {...common} stages={LEAD_STAGES} reasons={LEAD_OPEN_REASONS} stage={num(data.new_status)} reason={num(data.statuscode)} />
        )}
        <div className="space-y-3">
          <AssignForm {...common} users={users} ownerId={ownerId} />
          <RecordShare entity={entity} id={id} users={users} shared={shared} ownerId={ownerId} returnPath={returnPath} dry={dry} />
          <p className="text-[11px] text-secondary">{t(CASCADE_NOTE[entity])}</p>
        </div>
        <ScheduleCallForm {...common} users={users} defaultOwnerId={myCrmId && users.some((u) => u.id === myCrmId) ? myCrmId : null} />
        <UploadFileForm {...common} />
        {openLead && (
          <div className="flex flex-wrap items-start gap-3">
            <QualifyLeadForm {...common} customerName={customerName} />
            <CloseLeadForm {...common} reasons={LEAD_CLOSE_REASONS} />
          </div>
        )}
      </div>
    </>
  );

  if (folded)
    return (
      <details className="group rounded-2xl border border-border bg-white p-6">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-sm font-bold text-purple-900">{title}</span>
            <span className="mt-0.5 block text-xs text-secondary">{t("نتیجه تماس، واگذاری، تماس بعدی، فایل")}</span>
          </span>
          <span className="shrink-0 rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 group-open:hidden">{t("باز کردن")}</span>
          <span className="hidden shrink-0 rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 group-open:inline">{t("بستن")}</span>
        </summary>
        {body}
      </details>
    );

  return (
    <section aria-labelledby={`edit-${id}`} className="mt-6 rounded-2xl border border-border bg-white p-6">
      <h2 id={`edit-${id}`} className="text-sm font-bold text-purple-900">
        {title}
      </h2>
      {body}
    </section>
  );
}

async function leadCustomerName(data: Record<string, unknown>): Promise<string | null> {
  const F = "@OData.Community.Display.V1.FormattedValue";
  for (const k of ["_parentcontactid_value", "_customerid_value"]) if (typeof data[k] === "string") return String(data[`${k}${F}`] ?? "مشتری سرنخ");
  for (const key of personKeys(data)) {
    const matches = await prisma.crmRecord.findMany({ where: { entity: "contact", deletedAt: null, refs: { has: key } }, select: { data: true }, take: 2 });
    if (matches.length === 1) return String((matches[0].data as Record<string, unknown>).fullname ?? "مشتری موجود");
  }
  return null;
}

/**
 * «ویرایش اطلاعات و توضیحات» on the customer page (operators 2026-12-09): name, birth date, contact details, address,
 * IBAN / BIC and the description, written to Dynamics first. Hidden when writing is off or the viewer isn't staff.
 */
export async function ContactEditPanel({ id, data, returnPath }: { id: string; data: Record<string, unknown>; returnPath: string }) {
  const { t } = await getOpsI18n();
  const mode = writeMode();
  const session = await auth();
  if (mode === "off" || !session?.user?.id || !canAccessPipeline(session.user.role)) return null;
  const values: Record<string, string> = {};
  for (const f of CONTACT_FIELDS) {
    const v = data[f];
    if (typeof v === "string") values[f] = f === "birthdate" ? v.slice(0, 10) : f === "description" ? plainText(v) : v.split(String.fromCharCode(13)).join("");
  }
  return (
    <details className="group rounded-2xl border border-border bg-white p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-bold text-purple-900">
          {t("ویرایش اطلاعات و توضیحات")}
          {mode === "dry" ? t(" (آزمایشی — چیزی ارسال نمی‌شود)") : ""}
        </span>
        <span className="shrink-0 rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 group-open:hidden">{t("باز کردن")}</span>
        <span className="hidden shrink-0 rounded-full border border-border-strong px-3 py-1 text-xs font-medium text-purple-900 group-open:inline">{t("بستن")}</span>
      </summary>
      <div className="mt-4">
        <ContactEditForm entity="contact" id={id} returnPath={returnPath} dry={mode === "dry"} values={values} />
      </div>
    </details>
  );
}
