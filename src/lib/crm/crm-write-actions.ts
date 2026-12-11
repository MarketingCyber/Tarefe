"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { canAccessPipeline } from "@/lib/permissions";
import { CrmError } from "@/lib/dynamics/client";
import { addNote, assignRecord, cancelActivity, closeActivity, rescheduleActivity, shareActivity, closeLead, CONTACT_FIELDS, scheduleCall, updateContact, updateLead, uploadFile, WriteRefused } from "@/lib/dynamics/write";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * Write-back actions behind the old-CRM buttons in /ops (lib/dynamics/write.ts does the work). Pipeline staff only.
 * They return a result for the form instead of throwing, so an operator sees why Dynamics refused a change.
 */
export type WriteResult = { ok: boolean; message: string } | null;

/** Messages are written in Persian and returned in the staff member's CRM language (lib/ops-i18n). */
async function failure(error: unknown): Promise<{ ok: false; message: string }> {
  const { t } = await getOpsI18n();
  if (error instanceof WriteRefused) return { ok: false, message: t(error.message) };
  if (error instanceof CrmError) {
    return { ok: false, message: error.status === 0 ? t("CRM قدیم در دسترس نیست، کمی بعد دوباره امتحان کنید.") : t("CRM قدیم نپذیرفت: {detail}", { detail: error.message.slice(0, 200) }) };
  }
  return { ok: false, message: t("خطای غیرمنتظره؛ تغییری ثبت نشد.") };
}

/** Re-renders the page the form was on (its path without the query string). */
function refresh(formData: FormData) {
  const path = String(formData.get("returnPath") ?? "").split("?")[0];
  if (path.startsWith("/ops/")) revalidatePath(path);
}

export async function closeCrmActivity(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  const { t } = await getOpsI18n();
  const session = await auth();
  if (!session?.user?.id || !canAccessPipeline(session.user.role)) return { ok: false, message: t("دسترسی ندارید.") };
  try {
    await closeActivity(String(formData.get("entity")), String(formData.get("id")), { id: session.user.id, name: session.user.name ?? "staff" });
  } catch (error) {
    return failure(error);
  }
  refresh(formData);
  return { ok: true, message: t("بسته شد.") };
}

export async function addCrmNote(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  const { t } = await getOpsI18n();
  const session = await auth();
  if (!session?.user?.id || !canAccessPipeline(session.user.role)) return { ok: false, message: t("دسترسی ندارید.") };
  try {
    await addNote(String(formData.get("entity")), String(formData.get("id")), String(formData.get("text") ?? ""), {
      id: session.user.id,
      name: session.user.name ?? "staff",
    });
  } catch (error) {
    return failure(error);
  }
  refresh(formData);
  return { ok: true, message: t("یادداشت در CRM قدیم ثبت شد.") };
}

async function staffActor() {
  const session = await auth();
  if (!session?.user?.id || !canAccessPipeline(session.user.role)) return null;
  return { id: session.user.id, name: session.user.name ?? "staff" };
}

async function run(formData: FormData, ok: string, work: (actor: { id: string; name: string }) => Promise<void>): Promise<WriteResult> {
  const { t } = await getOpsI18n();
  const actor = await staffActor();
  if (!actor) return { ok: false, message: t("دسترسی ندارید.") };
  try {
    await work(actor);
  } catch (error) {
    return failure(error);
  }
  refresh(formData);
  return { ok: true, message: t(ok) };
}

const num = (v: FormDataEntryValue | null) => (v === null || v === "" ? undefined : Number(v));

/** Lead stage («مرحله») and / or follow-up reason («وضعیت»). */
export async function updateCrmLead(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "در CRM قدیم ذخیره شد.", (actor) =>
    updateLead(String(formData.get("id")), { stage: num(formData.get("stage")), reason: num(formData.get("reason")) }, actor),
  );
}

export async function closeCrmLead(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "سرنخ در CRM قدیم بسته شد.", (actor) =>
    closeLead(String(formData.get("id")), Number(formData.get("reason")), String(formData.get("explanation") ?? ""), actor),
  );
}

export async function assignCrmRecord(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "واگذار شد.", (actor) => assignRecord(String(formData.get("entity")), String(formData.get("id")), String(formData.get("userId")), actor));
}

/** Shares an old-CRM record (lead, customer, contract, ticket, task, call, appointment) with a colleague (Dynamics GrantAccess + crm_shares). */
export async function shareCrmActivity(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "به اشتراک گذاشته شد.", async (actor) => {
    const { shareActivity } = await import("@/lib/dynamics/write");
    await shareActivity(String(formData.get("entity")), String(formData.get("id")), String(formData.get("userId")), actor);
  });
}

export async function unshareCrmActivity(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "اشتراک برداشته شد.", async (actor) => {
    const { unshareActivity } = await import("@/lib/dynamics/write");
    await unshareActivity(String(formData.get("entity")), String(formData.get("id")), String(formData.get("userId")), actor);
  });
}

/** The date / time field is in the operator's own time zone; the browser sends its offset with it. */
export async function scheduleCrmCall(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "تماس بعدی در CRM قدیم ثبت شد.", (actor) => {
    const local = String(formData.get("dueAt") ?? "");
    const offset = Number(formData.get("tzOffset") ?? 0); // minutes, as Date.getTimezoneOffset()
    const dueAt = new Date(Date.parse(`${local}:00Z`) + offset * 60_000);
    return scheduleCall(String(formData.get("entity")), String(formData.get("id")), { dueAt, ownerId: String(formData.get("ownerId")), subject: String(formData.get("subject") ?? "") }, actor);
  });
}

export async function uploadCrmFile(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "فایل در CRM قدیم ثبت شد.", (actor) => {
    const file = formData.get("file");
    if (!(file instanceof File)) throw new WriteRefused("فایلی انتخاب نشده.");
    return uploadFile(String(formData.get("entity")), String(formData.get("id")), file, String(formData.get("note") ?? ""), actor);
  });
}

/** «اتصال به سرنخ دیگر»: `duplicate` is closed as a duplicate of `main` (lib/crm/lead-links.ts). */
export async function linkCrmLeads(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "دو سرنخ به هم وصل شدند.", async (actor) => {
    const { linkLeads } = await import("@/lib/crm/lead-links");
    await linkLeads(String(formData.get("duplicate")), String(formData.get("main")), actor);
  });
}

const parseLocal = (formData: FormData, name: string) => {
  const local = String(formData.get(name) ?? "");
  if (!local) return null;
  const offset = Number(formData.get("tzOffset") ?? 0); // minutes, as Date.getTimezoneOffset()
  return new Date(Date.parse(`${local}:00Z`) + offset * 60_000);
};

/** «نتیجه تماس»: log the call and move the lead on (lib/dynamics/write.ts logCallResult). */
export async function callResultAction(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  const { t } = await getOpsI18n();
  const actor = await staffActor();
  if (!actor) return { ok: false, message: t("دسترسی ندارید.") };
  const { prisma } = await import("@/lib/db");
  const { logCallResult } = await import("@/lib/dynamics/write");
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { crmUserId: true } });
  try {
    const done = await logCallResult(
      {
        entity: String(formData.get("entity")),
        id: String(formData.get("id")),
        result: String(formData.get("result")) as never,
        callId: (formData.get("callId") as string) || null,
        nextAt: parseLocal(formData, "nextAt"),
        note: String(formData.get("note") ?? ""),
      },
      { ...actor, crmUserId: me?.crmUserId },
    );
    refresh(formData);
    return { ok: true, message: done.nextScheduled ? t("ثبت شد؛ تماس بعدی هم ثبت شد.") : t("ثبت شد.") };
  } catch (error) {
    return failure(error);
  }
}

/** «تبدیل به قرارداد»: Dynamics' own Qualify; returns the new contract's page. */
export type QualifyResult = { ok: boolean; message: string; href?: string } | null;

export async function qualifyLeadAction(_prev: QualifyResult, formData: FormData): Promise<QualifyResult> {
  const { t } = await getOpsI18n();
  const actor = await staffActor();
  if (!actor) return { ok: false, message: t("دسترسی ندارید.") };
  const { qualifyLead } = await import("@/lib/dynamics/write");
  try {
    const done = await qualifyLead(String(formData.get("id")), actor);
    refresh(formData);
    return {
      ok: true,
      message: done.customer === "existing" ? t("قرارداد برای همین مشتری ساخته شد.") : t("قرارداد و مشتری جدید ساخته شدند."),
      href: done.contractId ? `/ops/contracts/${done.contractId}` : undefined,
    };
  } catch (error) {
    return failure(error);
  }
}

export type BulkResult = { ok: boolean; message: string; failed?: string[] } | null;

/** Bulk on selected leads: assign, set stage / follow-up, or close with a reason — one by one, at most 50. */
export async function bulkLeadsAction(_prev: BulkResult, formData: FormData): Promise<BulkResult> {
  const { t, intl } = await getOpsI18n();
  const actor = await staffActor();
  if (!actor) return { ok: false, message: t("دسترسی ندارید.") };
  const ids = formData.getAll("ids").map(String).slice(0, 50);
  const kind = String(formData.get("kind") ?? "");
  if (!ids.length) return { ok: false, message: t("سرنخی انتخاب نشده.") };
  const w = await import("@/lib/dynamics/write");
  const failed: string[] = [];
  for (const id of ids) {
    try {
      if (kind === "assign") await w.assignRecord("lead", id, String(formData.get("userId")), actor);
      else if (kind === "status") {
        const stage = formData.get("stage") ? Number(formData.get("stage")) : undefined;
        const reason = formData.get("reason") ? Number(formData.get("reason")) : undefined;
        await w.updateLead(id, { stage, reason }, actor);
      } else if (kind === "close") await w.closeLead(id, Number(formData.get("closeReason")), String(formData.get("explanation") ?? ""), actor);
      else return { ok: false, message: t("کار گروهی را انتخاب کنید.") };
    } catch (error) {
      failed.push(`${id.slice(0, 8)}: ${(await failure(error)).message}`);
    }
  }
  refresh(formData);
  const done = ids.length - failed.length;
  return { ok: failed.length === 0, message: t("{done} از {total} سرنخ انجام شد.", { done: done.toLocaleString(intl), total: ids.length.toLocaleString(intl) }), failed };
}

/** Customer details and «توضیحات» (only the fields on the form; unchanged ones are not sent). */
export async function updateCrmContact(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "اطلاعات مشتری در CRM قدیم ذخیره شد.", async (actor) => {
    const input: Record<string, string> = {};
    for (const f of CONTACT_FIELDS) {
      const v = formData.get(f);
      if (typeof v === "string") input[f] = v;
    }
    await updateContact(String(formData.get("id")), input, actor);
  });
}

/** Cancels one open old-CRM task / call / appointment (operators 2026-12-11). */
export async function cancelCrmActivity(_prev: WriteResult, formData: FormData): Promise<WriteResult> {
  return run(formData, "لغو شد.", (actor) => cancelActivity(String(formData.get("entity")), String(formData.get("id")), actor));
}

export type BulkWriteResult = { ok: boolean; message: string; done: number; failed: number } | null;
const BULK_MAX = 100;
const BULK_OPS = ["assign", "share", "due", "done", "cancel"] as const;
const ACTIVITIES = ["task", "phonecall", "appointment"];
/** Lists whose rows can be ticked: activities (all ops) and leads / customers / contracts / tickets (assign, share). */
const RECORDS = ["lead", "contact", "opportunity", "incident"];

/**
 * The selected tasks on /ops/tasks at once (operators 2026-12-11: «we assign 30–40 tasks to each other or move several
 * to another day — one by one is too slow»): assign, move to a day, mark done, cancel. Three at a time against Dynamics;
 * every task is written and logged on its own, and the result says how many went through and why the others didn't.
 */
export async function bulkCrmActivities(_prev: BulkWriteResult, formData: FormData): Promise<BulkWriteResult> {
  const { t, intl } = await getOpsI18n();
  const actor = await staffActor();
  if (!actor) return { ok: false, message: t("دسترسی ندارید."), done: 0, failed: 0 };
  const op = String(formData.get("op") ?? "") as (typeof BULK_OPS)[number];
  if (!BULK_OPS.includes(op)) return { ok: false, message: t("کاری انتخاب نشده."), done: 0, failed: 0 };
  const items = [...new Set(formData.getAll("ids").map(String))]
    .map((v) => v.split(":"))
    .filter((p): p is [string, string] => p.length === 2 && (ACTIVITIES.includes(p[0]) || (RECORDS.includes(p[0]) && (op === "assign" || op === "share"))));
  if (!items.length) return { ok: false, message: t("هیچ کاری انتخاب نشده."), done: 0, failed: 0 };
  if (items.length > BULK_MAX) return { ok: false, message: t("حداکثر {n} کار در یک بار.", { n: BULK_MAX.toLocaleString(intl) }), done: 0, failed: 0 };
  const userId = String(formData.get("userId") ?? "");
  const date = String(formData.get("date") ?? "");
  if ((op === "assign" || op === "share") && !userId) return { ok: false, message: t("همکار را انتخاب کنید."), done: 0, failed: 0 };
  if (op === "due" && !date) return { ok: false, message: t("تاریخ جدید را انتخاب کنید."), done: 0, failed: 0 };

  const one = (entity: string, id: string) =>
    op === "assign" ? assignRecord(entity, id, userId, actor) : op === "share" ? shareActivity(entity, id, userId, actor) : op === "due" ? rescheduleActivity(entity, id, date, actor) : op === "done" ? closeActivity(entity, id, actor) : cancelActivity(entity, id, actor);
  let done = 0;
  const errors: string[] = [];
  const queue = [...items];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        try {
          await one(item[0], item[1]);
          done++;
        } catch (error) {
          errors.push((await failure(error)).message);
        }
      }
    }),
  );
  refresh(formData);
  const summary = t("{done} از {n} مورد انجام شد.", { done: done.toLocaleString(intl), n: items.length.toLocaleString(intl) });
  return { ok: errors.length === 0, message: errors.length ? `${summary} ${t("خطا:")} ${[...new Set(errors)].slice(0, 2).join(" · ")}` : summary, done, failed: errors.length };
}
