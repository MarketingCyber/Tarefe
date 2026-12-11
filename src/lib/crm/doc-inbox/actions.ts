"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { aiQueue, bulk } from "@/lib/crm/doc-inbox/bulk-state";
import { aiEnabled, aiFollowUp, aiSummary, readWithAi } from "@/lib/crm/doc-inbox/ai";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { canAccessPipeline } from "@/lib/permissions";
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES, readUploadedFile, saveUploadedFile } from "@/lib/document-storage";
import { pdfText, readLetter } from "@/lib/crm/doc-inbox/read";
import { contractsOf, matchAi, matchLetter } from "@/lib/crm/doc-inbox/match";
import { newPolicyIds, policyNumber } from "@/lib/crm/doc-inbox/new-policies";
import { applyContractChanges, cancelInboxTask, clearContractNumber, createInboxTask, fileInboxNote, INBOX_MARK, revertContractChanges, type ContractChange, INBOX_NOTE_PREFIX, revertInboxNote, WriteRefused } from "@/lib/dynamics/write";
import { isImportant, isOutgoing, isPolicy, letterDates, summarize } from "@/lib/crm/doc-inbox/summary";
import { CrmError } from "@/lib/dynamics/client";
import { refreshCustomerFromCrm } from "@/lib/crm/customer-link";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * Document inbox actions («صندوق مدارک», owner's spec 2026-11-29): anyone with CRM access may use it; a person always
 * clicks to file; every filing can be undone; documents nobody could be assigned to wait in «بدون صاحب» with options
 * (assign by hand, note, refer to a colleague, archive); «نمایش به مشتری» decides whether the customer sees it.
 */
export type InboxResult = { ok: boolean; message: string; counts?: { matched: number; unassigned: number; duplicates: number; refused: number } } | null;
const PATH = "/ops/inbox";

async function staff() {
  const session = await auth();
  if (!session?.user?.id || !canAccessPipeline(session.user.role)) return null;
  return { id: session.user.id, name: session.user.name ?? session.user.email ?? "staff" };
}

async function failure(e: unknown): Promise<{ ok: false; message: string }> {
  const { t } = await getOpsI18n();
  if (e instanceof WriteRefused) return { ok: false, message: t(e.message) };
  if (e instanceof CrmError) return { ok: false, message: e.status === 0 ? t("CRM قدیم در دسترس نیست، کمی بعد دوباره امتحان کنید.") : t("CRM قدیم نپذیرفت: {detail}", { detail: e.message.slice(0, 200) }) };
  return { ok: false, message: t("خطای غیرمنتظره؛ تغییری ثبت نشد.") };
}

/** The customer's site / app accounts see «نمایش به مشتری» documents after their next refresh — forced here. */
async function refreshPortal(contactId: string | null) {
  if (!contactId) return;
  const users = await prisma.user.findMany({ where: { crmContactId: { equals: contactId, mode: "insensitive" } }, select: { id: true } });
  for (const u of users) await refreshCustomerFromCrm(u.id, { force: true }).catch(() => {});
}

// ---- Upload ----------------------------------------------------------------------------------------------------------

export async function uploadToInbox(_prev: InboxResult, formData: FormData): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { ok: false, message: t("فایلی انتخاب نشده.") };
  if (files.length > 100) return { ok: false, message: t("حداکثر ۱۰۰ فایل در هر بار.") };
  let matched = 0, unassigned = 0, duplicates = 0, refused = 0;
  const fresh: string[] = [];
  for (const file of files) {
    if (!ALLOWED_MIME_TYPES.includes(file.type) || file.size > MAX_UPLOAD_BYTES) {
      refused++;
      continue;
    }
    const data = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(data).digest("hex");
    const earlier = await prisma.inboxDocument.findFirst({ where: { sha256, status: { not: "ARCHIVED" } }, select: { id: true } });
    const { storagePath } = await saveUploadedFile(file);
    let text = "";
    if (file.type === "application/pdf") text = await pdfText(data).catch(() => "");
    const reading = readLetter(text);
    const { summary } = text.trim() ? summarize(text, reading.insurer, reading.numbers) : { summary: null };
    const outgoing = text.trim() ? isOutgoing(text) : false;
    const base = {
      summary,
      outgoing,
      // Task only for letters that need the operator (non-payment, cancellation, claim, …; boss 2026-12-04).
      followUp: !outgoing && !isPolicy(summary) && isImportant(summary),
      filename: file.name.slice(0, 200),
      mime: file.type,
      size: data.length,
      sha256,
      storagePath,
      text: text || null,
      docType: reading.docType,
      insurer: reading.insurer,
      docDate: reading.docDate,
      numbers: reading.numbers,
      uploadedById: me.id,
      uploadedByName: me.name,
    };
    if (earlier) {
      await prisma.inboxDocument.create({ data: { ...base, status: "ARCHIVED", duplicateOfId: earlier.id, comment: "تکراری: همین فایل قبلاً در صندوق مدارک است." } });
      duplicates++;
      continue;
    }
    if (!text.trim()) {
      const row = await prisma.inboxDocument.create({ data: { ...base, status: "UNASSIGNED", confidence: "none", reason: aiEnabled() ? AI_WAIT : "متن این فایل خوانده نشد (عکس یا اسکن) — یک نفر باید صاحبش را انتخاب کند." } });
      fresh.push(row.id);
      unassigned++;
      continue;
    }
    const m = await matchLetter(reading);
    const row = await prisma.inboxDocument.create({
      data: {
        ...base,
        status: m.customer && m.sure ? "PENDING" : "UNASSIGNED",
        customerCrmId: m.customer?.id ?? null,
        customerName: m.customer?.name ?? null,
        contractCrmId: m.contract?.id ?? null,
        contractName: m.contract?.name ?? null,
        contractNumber: m.contract?.number ?? null,
        confidence: m.confidence,
        reason: m.reason,
        candidates: m.candidates,
        ...(aiEnabled() ? { reason: AI_WAIT } : {}),
      },
    });
    fresh.push(row.id);
    if (m.customer && m.sure) matched++;
    else unassigned++;
  }
  if (aiEnabled() && fresh.length) queueAi(fresh);
  revalidatePath(PATH);
  return {
    ok: true,
    counts: { matched, unassigned, duplicates, refused },
    message: t("{n} فایل خوانده شد: {m} با پیشنهاد، {u} بدون صاحب، {d} تکراری{r}.", {
      n: files.length,
      m: matched,
      u: unassigned,
      d: duplicates,
      r: refused ? t("، {n} رد شد (فقط PDF یا عکس تا ۱۵ مگابایت)", { n: refused }) : "",
    }),
  };
}

// ---- Reading with Claude (owner 2026-12-09) ----------------------------------------------------------------------

const AI_WAIT = "هوش مصنوعی در حال خواندن این نامه است…";
const AI_PARALLEL = 3;

/** Queues letters for Claude; runs after the response, a few at a time, so a 100-file upload doesn't hit the proxy limit. */
function queueAi(ids: string[]) {
  aiQueue.ids.push(...ids);
  if (!aiQueue.running) Object.assign(aiQueue, { total: aiQueue.ids.length, done: 0, failed: 0, lastError: null });
  else aiQueue.total += ids.length;
  after(async () => {
    const worker = async () => {
      aiQueue.running++;
      try {
        for (let id = aiQueue.ids.shift(); id; id = aiQueue.ids.shift()) {
          try {
            await aiRead(id);
          } catch (e) {
            aiQueue.failed++;
            const msg = e instanceof Error ? e.message : String(e);
            // A damaged file (2026-12-11: a scan whose PDF lists 8 pages but holds only 2 — broken at the source, not by
            // the upload): say so in plain words and name the file, instead of the raw API error.
            const broken = /media_processing_failed|PDF specified was not valid|Could not process image/i.test(msg);
            const doc = broken ? await prisma.inboxDocument.findUnique({ where: { id }, select: { filename: true } }).catch(() => null) : null;
            aiQueue.lastError = broken ? `فایل خراب است: ${doc?.filename ?? id}` : msg.slice(0, 200);
            const reason = broken
              ? "فایل PDF خراب است (بخشی از صفحه‌ها در خود فایل نیست) و هوش مصنوعی نمی‌تواند آن را بخواند. نسخه سالم را از فرستنده بگیرید و دوباره بارگذاری کنید."
              : "خواندن با هوش مصنوعی نشد — خلاصه از روی متن ساخته شده؛ قبل از ثبت بررسی کنید.";
            await prisma.inboxDocument.update({ where: { id }, data: { reason } }).catch(() => {});
          }
          aiQueue.done++;
        }
      } finally {
        aiQueue.running--;
      }
    };
    const n = Math.max(0, Math.min(AI_PARALLEL - aiQueue.running, aiQueue.ids.length));
    await Promise.all(Array.from({ length: n }, worker));
  });
}

/**
 * One letter: Claude reads the file (summary, kind, action, numbers, plates, name); our own requests to insurers are set
 * aside (team rule 2026-12-07: not in the CRM); the rest is matched to the CRM from what Claude found.
 */
async function aiRead(id: string) {
  const doc = await prisma.inboxDocument.findUnique({ where: { id } });
  if (!doc || doc.status === "FILED" || doc.status === "ARCHIVED") return;
  const ai = await readWithAi(await readUploadedFile(doc.storagePath), doc.mime);
  const read = {
    summary: aiSummary(ai),
    docType: ai.docType,
    insurer: ai.insurer,
    docDate: ai.docDate,
    numbers: [...ai.contractNumbers.map((n) => `Vertragsnummer: ${n}`), ...ai.plates.map((p) => `Kennzeichen: ${p}`)].slice(0, 10),
    outgoing: ai.ourOwn,
    followUp: aiFollowUp(ai),
  };
  const cur = await prisma.inboxDocument.findUnique({ where: { id }, select: { status: true } });
  if (cur?.status === "FILED" || cur?.status === "ARCHIVED") return; // filed by hand meanwhile
  if (ai.ourOwn) {
    await prisma.inboxDocument.update({ where: { id }, data: { ...read, status: "ARCHIVED", reason: null, comment: "نامه خودمان (Tarefe / Fonds Finanz) به بیمه — طبق قانون تیم در CRM ثبت نمی‌شود." } });
    return;
  }
  const text = doc.text?.trim() ? doc.text : [ai.customerName, ai.postcode, ...ai.contractNumbers, ...ai.plates].filter(Boolean).join("\n");
  const reading = { ...readLetter(text), addressee: ai.customerName, plz: ai.postcode, insurer: ai.insurer };
  const m = await matchAi(ai, text, reading);
  await prisma.inboxDocument.update({
    where: { id },
    data: {
      ...read,
      status: m.customer && m.sure ? "PENDING" : "UNASSIGNED",
      customerCrmId: m.customer?.id ?? null,
      customerName: m.customer?.name ?? null,
      contractCrmId: m.contract?.id ?? null,
      contractName: m.contract?.name ?? null,
      contractNumber: m.contract?.number ?? null,
      confidence: m.confidence,
      reason: m.reason,
      candidates: m.candidates,
    },
  });
}

/** «خواندن دوباره با هوش مصنوعی»: every letter still waiting (with or without a suggestion). */
export async function aiReadWaiting(): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  if (!aiEnabled()) return { ok: false, message: t("کلید هوش مصنوعی روی سرور تنظیم نشده.") };
  if (aiQueue.running) return { ok: false, message: t("هوش مصنوعی در حال خواندن است ({done} از {total}).", { done: aiQueue.done, total: aiQueue.total }) };
  const docs = await prisma.inboxDocument.findMany({ where: { status: { in: ["PENDING", "UNASSIGNED"] } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!docs.length) return { ok: true, message: t("نامه‌ای در انتظار نیست.") };
  await prisma.inboxDocument.updateMany({ where: { id: { in: docs.map((d) => d.id) } }, data: { reason: AI_WAIT } });
  queueAi(docs.map((d) => d.id));
  revalidatePath(PATH);
  return { ok: true, message: t("{n} نامه در پس‌زمینه با هوش مصنوعی خوانده می‌شود؛ پیشرفت بالای همین صفحه دیده می‌شود.", { n: docs.length }) };
}

// ---- Choosing and filing -------------------------------------------------------------------------------------------

/** Customer search for the picker: name, customer number, e-mail or phone. */
export async function searchInboxCustomers(q: string): Promise<{ id: string; name: string; no: string | null; plz: string | null }[]> {
  if (!(await staff())) return [];
  const s = q.trim();
  if (s.length < 2) return [];
  const like = `%${s.replace(/[%_\\]/g, "\\$&")}%`;
  return prisma.$queryRaw`
    SELECT "crmId" AS id, coalesce(data->>'fullname', '') AS name, data->>'new_customernumber' AS no, data->>'new_plz' AS plz
    FROM crm_records WHERE entity = 'contact' AND "deletedAt" IS NULL
      AND (data->>'fullname' ILIKE ${like} OR data->>'new_customernumber' = ${s} OR data->>'emailaddress1' ILIKE ${like}
           OR regexp_replace(coalesce(data->>'mobilephone', ''), '\\D', '', 'g') LIKE ${`%${s.replace(/\D/g, "") || "-"}%`})
    ORDER BY data->>'fullname' LIMIT 12`;
}

export async function inboxContracts(contactId: string) {
  if (!(await staff())) return [];
  return contractsOf(contactId);
}

/**
 * The note: titled with the operators' own tag where there is one (owner 2026-12-03 — policies «#Vertrag», invoices
 * «#Rechnung», SEPA mandates «#SEPA»), else «نامه رسیده: …»; the text is the Persian summary, the contract number in the
 * CRM and the inbox mark (undo touches only records carrying it).
 */

/** The policy's number as printed («Versicherungsschein-Nr.: …»), for an empty Vertragsnummer on the contract. */

/** One proposed change to the contract when a policy is filed — shown with a tick, the person may untick it. */
export type ProposedChange = { key: "police" | "number" | "start" | "end"; old: string | null; value: string; checked: boolean };

const ymdBerlin = (iso: unknown) => (typeof iso === "string" && iso ? new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) : null);
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

/**
 * What filing this policy would change on the contract (owner's boss 2026-12-04): «پلیسه دانلود شد» yes, an empty
 * Vertragsnummer from the letter, and the start / end date where the letter's differs by more than a day (operators
 * write the day before «Ablauf 01.01.»). A date more than ~4 months off is shown unticked — usually a renewal or a
 * form whose columns came out scrambled, so a person checks it.
 */
function proposedChanges(doc: { summary: string | null; numbers: string[]; text: string | null }, contract: Record<string, unknown> | null): ProposedChange[] {
  if (!contract) return [];
  const rows: ProposedChange[] = [];
  // Empty «شماره قرارداد»: filled from the number the letter prints, for every kind of letter (owner 2026-12-11), not
  // only policies — a bill or a question from the insurer carries the same Versicherungsschein-Nr.
  const number = policyNumber(doc.numbers);
  const emptyNumber = number && !String(contract.new_shomareh ?? "").trim();
  if (!isPolicy(doc.summary)) return emptyNumber ? [{ key: "number", old: null, value: number, checked: true }] : [];
  if (contract.new_police_downloaded !== true) rows.push({ key: "police", old: null, value: "yes", checked: true });
  if (emptyNumber) rows.push({ key: "number", old: null, value: number, checked: true });
  const d = letterDates(doc.text ?? "");
  for (const [key, field, value] of [["start", "new_startdate", d.start], ["end", "new_dateend", d.end]] as const) {
    if (!value) continue;
    const old = ymdBerlin(contract[field]);
    if (old && days(old, value) <= 1) continue;
    rows.push({ key, old, value, checked: !old || days(old, value) <= 120 });
  }
  return rows;
}

async function contractData(id: string | null | undefined) {
  if (!id) return null;
  const r = await prisma.crmRecord.findFirst({ where: { entity: "opportunity", deletedAt: null, crmId: { equals: id, mode: "insensitive" } }, select: { data: true } });
  return (r?.data as Record<string, unknown> | undefined) ?? null;
}

/** For the letter card: the contract changes filing would make, for the contract the person has chosen. */
export async function inboxPolicyPreview(id: string, contractId: string): Promise<ProposedChange[]> {
  if (!(await staff())) return [];
  const doc = await prisma.inboxDocument.findUnique({ where: { id }, select: { summary: true, numbers: true, text: true } });
  return doc ? proposedChanges(doc, await contractData(contractId)) : [];
}

function noteText(d: { docType: string | null; insurer: string | null; docDate: string | null; numbers: string[]; summary: string | null }, contractNumber: string | null) {
  const first = d.summary?.split("\n")[0] ?? null;
  const tag = !first ? null : isPolicy(first) ? "#Vertrag" : first.startsWith("صورتحساب") ? "#Rechnung" : first.startsWith("مجوز برداشت") ? "#SEPA" : null;
  const subject = tag ?? `${INBOX_NOTE_PREFIX} ${first ?? `${d.docType ?? "نامه"}${d.insurer ? ` – ${d.insurer}` : ""}`}${d.docDate ? ` – ${d.docDate}` : ""}`;
  const lines = [
    d.summary ?? `نامه رسیده از ${d.insurer ?? "شرکت"}${d.docDate ? ` به تاریخ ${d.docDate}` : ""}.`,
    contractNumber ? `شماره قرارداد در CRM: ${contractNumber}` : null,
    INBOX_MARK,
  ].filter(Boolean);
  // Policies: only the tag and the file, like the operators' own notes (operator feedback, owner 2026-12-03).
  return { subject, notetext: tag === "#Vertrag" ? "" : lines.join("\n"), first: first ?? subject };
}

async function fileOne(
  id: string,
  choice: { customerId?: string | null; contractId?: string | null; visible?: boolean; followUp?: boolean; changes?: string[] },
  me: { id: string; name: string },
) {
  const doc = await prisma.inboxDocument.findUnique({ where: { id } });
  if (!doc || doc.status === "FILED" || doc.status === "ARCHIVED") throw new WriteRefused("این مدرک قابل ثبت نیست.");
  // Not before the AI has read it (owner 2026-12-11: letters were filed while still being read, on the rule-based
  // summary). A letter left marked after the queue stopped (restart) can still be filed.
  if (doc.reason === AI_WAIT && aiQueue.running > 0) throw new WriteRefused("هوش مصنوعی هنوز این نامه را نخوانده؛ چند لحظه صبر کنید.");
  const customerId = choice.customerId ?? doc.customerCrmId;
  if (!customerId) throw new WriteRefused("مشتری انتخاب نشده.");
  const customer = await prisma.crmRecord.findFirst({ where: { entity: "contact", deletedAt: null, crmId: { equals: customerId, mode: "insensitive" } }, select: { crmId: true, data: true } });
  if (!customer) throw new WriteRefused("مشتری در CRM قدیم پیدا نشد.");
  const contractId = choice.contractId === undefined ? (customerId === doc.customerCrmId ? doc.contractCrmId : null) : choice.contractId || null;
  const contract = contractId ? (await contractsOf(customer.crmId)).find((c) => c.id.toLowerCase() === contractId.toLowerCase()) : null;
  if (contractId && !contract) throw new WriteRefused("قرارداد متعلق به این مشتری نیست.");
  const { subject, notetext, first } = noteText(doc, contract?.number ?? null);
  const target = contract ? { entity: "opportunity" as const, id: contract.id } : { entity: "contact" as const, id: customer.crmId };
  const data = await readUploadedFile(doc.storagePath);
  const noteId = await fileInboxNote(target.entity, target.id, { data, name: doc.filename, mime: doc.mime }, subject, notetext, me);
  // Follow-up task for the customer's owner (operator) — not for Tarefe's own outgoing e-mails (owner 2026-12-03).
  // Never for policies (operator feedback, owner 2026-12-03): the operator files them; the number goes on the contract.
  const policy = subject === "#Vertrag";
  const followUp = (choice.followUp ?? doc.followUp) && !doc.outgoing && !policy;
  // Letter on a contract: the ticked contract changes (default: what the card pre-ticks) — for a policy police / number /
  // dates, for any other letter only an empty contract number.
  let crmChanges: ContractChange[] = [];
  if (contract && noteId) {
    const rows = proposedChanges(doc, await contractData(contract.id));
    const on = (k: ProposedChange["key"]) => rows.find((r) => r.key === k && (choice.changes ? choice.changes.includes(k) : r.checked));
    crmChanges = await applyContractChanges(contract.id, { police: !!on("police"), number: on("number")?.value, start: on("start")?.value, end: on("end")?.value }, me).catch(() => []);
  }
  const numberSet = (crmChanges.find((c) => c.field === "new_shomareh")?.value as string | undefined) ?? null;
  const ownerId = (customer.data as Record<string, unknown>)._ownerid_value;
  const taskId = followUp
    ? await createInboxTask(
        target.entity,
        target.id,
        typeof ownerId === "string" ? ownerId : null,
        `پیگیری نامه رسیده: ${first}`,
        `${doc.summary ?? first}\n\nفایل نامه در یادداشت «${subject}» روی همین رکورد است.`,
        me,
      ).catch(() => null)
    : null;
  await prisma.inboxDocument.update({
    where: { id },
    data: {
      status: "FILED",
      customerCrmId: customer.crmId,
      customerName: String((customer.data as Record<string, unknown>).fullname ?? doc.customerName ?? ""),
      contractCrmId: contract?.id ?? null,
      contractName: contract?.name ?? null,
      contractNumber: contract?.number ?? numberSet ?? null,
      crmChanges: crmChanges.length ? crmChanges : undefined,
      visibleToCustomer: choice.visible ?? doc.visibleToCustomer,
      filedAt: new Date(),
      filedByName: me.name,
      crmNoteId: noteId,
      crmTaskId: taskId,
      followUp,
      crmTargetEntity: target.entity,
      crmTargetId: target.id,
      filedDry: noteId === null,
      revertedAt: null,
      revertedByName: null,
    },
  });
  if (choice.visible ?? doc.visibleToCustomer) await refreshPortal(customer.crmId);
}

export async function fileInbox(_prev: InboxResult, formData: FormData): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  const contract = formData.get("contractId");
  try {
    await fileOne(
      String(formData.get("id")),
      {
        customerId: (formData.get("customerId") as string) || undefined,
        contractId: contract === null ? undefined : String(contract),
        visible: formData.get("visible") === "on",
        followUp: formData.get("followUp") === "on",
        changes: formData.get("changesShown") === "1" ? formData.getAll("change").map(String) : undefined,
      },
      me,
    );
  } catch (e) {
    return failure(e);
  }
  revalidatePath(PATH);
  return { ok: true, message: t("ثبت شد.") };
}

/**
 * «ثبت همه مطمئن‌ها»: every waiting document whose contract number was found in it — still a person's click. Runs in
 * the background (after the response): each letter goes into the old CRM one by one, which takes minutes; the inbox
 * page shows the progress. One run at a time.
 */
export async function fileAllSure(): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  if (bulk.running) return { ok: false, message: t("ثبت دسته‌ای در حال انجام است ({done} از {total}).", { done: bulk.done, total: bulk.total }) };
  if (aiQueue.running > 0) return { ok: false, message: t("هوش مصنوعی هنوز در حال خواندن نامه‌هاست؛ بعد از تمام شدن، «ثبت همه مطمئن‌ها» را بزنید.") };
  const docs = await prisma.inboxDocument.findMany({ where: { status: "PENDING", confidence: "number" }, select: { id: true }, orderBy: { createdAt: "asc" } });
  return fileInBackground(docs.map((d) => d.id), me, t);
}

/**
 * «ثبت بیمه‌نامه‌های تازه» (owner 2026-12-11): new policies whose single matching contract has no number yet in the
 * CRM (rules in new-policies.ts). Filed exactly as by hand: note + file, police downloaded, the letter's number written
 * into the empty field, start / end dates; «برگرداندن» undoes all of it. Shares the one background run with the other.
 */
export async function fileNewPolicies(): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  if (bulk.running) return { ok: false, message: t("ثبت دسته‌ای در حال انجام است ({done} از {total}).", { done: bulk.done, total: bulk.total }) };
  if (aiQueue.running > 0) return { ok: false, message: t("هوش مصنوعی هنوز در حال خواندن نامه‌هاست؛ بعد از تمام شدن دوباره بزنید.") };
  return fileInBackground(await newPolicyIds(), me, t);
}

async function fileInBackground(ids: string[], me: NonNullable<Awaited<ReturnType<typeof staff>>>, t: Awaited<ReturnType<typeof getOpsI18n>>["t"]): Promise<InboxResult> {
  const docs = ids.map((id) => ({ id }));
  if (!docs.length) return { ok: true, message: t("{n} مدرک ثبت شد.", { n: 0 }) };
  Object.assign(bulk, { running: true, total: docs.length, done: 0, by: me.name, error: null, finishedAt: null });
  after(async () => {
    try {
      for (const d of docs) {
        try {
          await fileOne(d.id, {}, me);
        } catch (e) {
          // Filed meanwhile by someone else: skip; anything else stops the run.
          const cur = await prisma.inboxDocument.findUnique({ where: { id: d.id }, select: { status: true } });
          if (cur?.status !== "FILED") {
            bulk.error = e instanceof Error ? e.message : String(e);
            break;
          }
        }
        bulk.done++;
      }
    } finally {
      bulk.running = false;
      bulk.finishedAt = new Date();
    }
  });
  return { ok: true, message: t("{n} مدرک در پس‌زمینه ثبت می‌شود؛ پیشرفت بالای همین صفحه دیده می‌شود.", { n: docs.length }) };
}

/** Undo: removes the note the inbox wrote in the old CRM and puts the document back in the list. */
export async function revertInbox(_prev: InboxResult, formData: FormData): Promise<InboxResult> {
  const { t } = await getOpsI18n();
  const me = await staff();
  if (!me) return { ok: false, message: t("دسترسی ندارید.") };
  const doc = await prisma.inboxDocument.findUnique({ where: { id: String(formData.get("id")) } });
  if (!doc || doc.status !== "FILED") return { ok: false, message: t("این مدرک ثبت نشده است.") };
  try {
    if (doc.crmNoteId && doc.crmTargetEntity && doc.crmTargetId) await revertInboxNote(doc.crmNoteId, { entity: doc.crmTargetEntity, id: doc.crmTargetId }, me);
    if (doc.crmTaskId) await cancelInboxTask(doc.crmTaskId, me);
    if (doc.numberSet && doc.contractCrmId) await clearContractNumber(doc.contractCrmId, doc.numberSet, me);
    const changes = (doc.crmChanges as ContractChange[] | null) ?? [];
    if (changes.length && doc.contractCrmId) await revertContractChanges(doc.contractCrmId, changes, me);
  } catch (e) {
    return failure(e);
  }
  await prisma.inboxDocument.update({
    where: { id: doc.id },
    data: { status: "PENDING", filedAt: null, filedByName: null, crmNoteId: null, crmTaskId: null, numberSet: null, crmChanges: Prisma.DbNull, contractNumber: doc.numberSet || ((doc.crmChanges as ContractChange[] | null) ?? []).some((c) => c.field === "new_shomareh") ? null : doc.contractNumber, crmTargetEntity: null, crmTargetId: null, filedDry: false, revertedAt: new Date(), revertedByName: me.name },
  });
  if (doc.visibleToCustomer) await refreshPortal(doc.customerCrmId);
  revalidatePath(PATH);
  return { ok: true, message: t("برگشت داده شد؛ یادداشت از CRM قدیم برداشته شد و تسک پیگیری لغو شد.") };
}

export async function setInboxVisible(formData: FormData) {
  const me = await staff();
  if (!me) return;
  const doc = await prisma.inboxDocument.update({ where: { id: String(formData.get("id")) }, data: { visibleToCustomer: formData.get("visible") === "1" } });
  if (doc.status === "FILED") await refreshPortal(doc.customerCrmId);
  revalidatePath(PATH);
}

// ---- «بدون صاحب» and archive ---------------------------------------------------------------------------------------

export async function parkInbox(formData: FormData) {
  if (!(await staff())) return;
  await prisma.inboxDocument.updateMany({ where: { id: String(formData.get("id")), status: "PENDING" }, data: { status: "UNASSIGNED", comment: String(formData.get("comment") ?? "").slice(0, 500) || null } });
  revalidatePath(PATH);
}

export async function commentInbox(formData: FormData) {
  if (!(await staff())) return;
  await prisma.inboxDocument.update({ where: { id: String(formData.get("id")) }, data: { comment: String(formData.get("comment") ?? "").slice(0, 500) || null } });
  revalidatePath(PATH);
}

export async function archiveInbox(formData: FormData) {
  if (!(await staff())) return;
  const reason = String(formData.get("reason") ?? "").slice(0, 300);
  await prisma.inboxDocument.updateMany({ where: { id: String(formData.get("id")), status: { in: ["PENDING", "UNASSIGNED"] } }, data: { status: "ARCHIVED", comment: reason || null } });
  revalidatePath(PATH);
}

export async function restoreInbox(formData: FormData) {
  if (!(await staff())) return;
  const doc = await prisma.inboxDocument.findUnique({ where: { id: String(formData.get("id")) } });
  if (!doc || doc.status !== "ARCHIVED") return;
  await prisma.inboxDocument.update({ where: { id: doc.id }, data: { status: doc.customerCrmId ? "PENDING" : "UNASSIGNED", duplicateOfId: null } });
  revalidatePath(PATH);
}

/** Refer a document without owner to a colleague: a site task for them, linked back to the inbox. */
export async function referInbox(formData: FormData) {
  const me = await staff();
  if (!me) return;
  const doc = await prisma.inboxDocument.findUnique({ where: { id: String(formData.get("id")) } });
  const assigneeId = String(formData.get("assigneeId") ?? "");
  if (!doc || !assigneeId) return;
  await prisma.task.create({
    data: {
      title: `صاحب مدرک را پیدا کن: ${doc.filename}`.slice(0, 200),
      notes: [`صندوق مدارک → بدون صاحب: /ops/inbox?tab=unassigned#${doc.id}`, doc.comment, `ارجاع از ${me.name}`].filter(Boolean).join("\n"),
      assigneeId,
      createdById: me.id,
    },
  });
  await prisma.inboxDocument.update({ where: { id: doc.id }, data: { comment: `${doc.comment ? `${doc.comment} · ` : ""}ارجاع به همکار (${new Date().toLocaleDateString("fa-IR")})`.slice(0, 500) } });
  revalidatePath(PATH);
}
