import { prisma } from "@/lib/db";
import { crmDelete, crmGet, crmWrite } from "@/lib/dynamics/client";
import { mirrorReadPath, saveMirrorRecords } from "@/lib/dynamics/sync";
import { plainText } from "@/lib/dynamics/view";

/**
 * Write-back from /ops to the old CRM (phase 2 of docs/crm-redesign/04-migration-plan.md): Dynamics stays the system of
 * record, so every change is written to Dynamics FIRST; only when it accepts, the record is read back and stored in
 * the mirror — operators see Dynamics' version, its rules applied (e.g. task subjects get a "Sonstig-" prefix).
 *
 * Switched by CRM_WRITES (server .env):
 *   unset / off → no write buttons at all (default)
 *   dry         → buttons work, nothing is sent to Dynamics (testing the screens)
 *   on          → real writes, with the CRM login in DYNAMICS_CRM_USER / _PASSWORD
 * Dynamics records every change under that one login, so notes carry the staff member's name in their title, and
 * every action is also in our activity log under the person who did it.
 */

export type WriteMode = "off" | "dry" | "on";
export const writeMode = (): WriteMode => (process.env.CRM_WRITES === "on" ? "on" : process.env.CRM_WRITES === "dry" ? "dry" : "off");

export class WriteRefused extends Error {}

const NOTE_TARGET: Record<string, { nav: string; set: string }> = {
  contact: { nav: "objectid_contact", set: "contacts" },
  opportunity: { nav: "objectid_opportunity", set: "opportunities" },
  incident: { nav: "objectid_incident", set: "incidents" },
  lead: { nav: "objectid_lead", set: "leads" },
};
export const NOTE_ENTITIES = Object.keys(NOTE_TARGET);

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function log(actorId: string, entityType: string, entityId: string, action: string, note: string) {
  await prisma.activityLog.create({ data: { actorId, entityType: `crm_${entityType}`, entityId: entityId.toLowerCase(), action, note } });
}

/** Marks an open old-CRM task (or phone call / appointment) completed. */
export async function closeActivity(entity: string, id: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!["task", "phonecall", "appointment"].includes(entity) || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  const current = await prisma.crmRecord.findFirst({ where: { entity, crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { state: true } });
  if (!current) throw new WriteRefused("این کار در CRM قدیم پیدا نشد.");
  if (current.state !== 0) throw new WriteRefused("این کار قبلاً بسته شده است.");

  if (mode === "on") {
    // Dynamics' "Completed" status: task 5, phone call 2 ("Made"), appointment 3.
    const statuscode = entity === "task" ? 5 : entity === "phonecall" ? 2 : 3;
    await crmWrite("PATCH", `${entity === "task" ? "tasks" : entity === "phonecall" ? "phonecalls" : "appointments"}(${id})`, { statecode: 1, statuscode });
    await saveMirrorRecords(entity, [await crmGet<Record<string, unknown>>(mirrorReadPath(entity, id))]);
  }
  await log(actor.id, entity, id, mode === "on" ? "closed" : "closed_dry_run", `Closed in the old CRM by ${actor.name}`);
}

/** Adds a note to an old-CRM customer, contract, ticket or lead. */
export async function addNote(entity: string, id: string, text: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  const target = NOTE_TARGET[entity];
  const body = text.trim();
  if (!target || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  if (!body) throw new WriteRefused("متن یادداشت خالی است.");
  if (body.length > 5000) throw new WriteRefused("یادداشت بیشتر از ۵۰۰۰ نویسه است.");

  if (mode === "on") {
    const created = await crmWrite("POST", "annotations", {
      subject: `tarefe.de · ${actor.name}`,
      notetext: body,
      [`${target.nav}@odata.bind`]: `/${target.set}(${id})`,
    });
    const noteId = String(created.annotationid ?? "");
    if (GUID.test(noteId)) await saveMirrorRecords("annotation", [await crmGet<Record<string, unknown>>(mirrorReadPath("annotation", noteId))]);
  }
  await log(actor.id, entity, id, mode === "on" ? "note_added" : "note_added_dry_run", body.slice(0, 500));
}

// ---- Leads, assignment, follow-up calls, files (2026-11-14) -------------------------------------------------------

/** Dynamics lead stage («مرحله», new_status) values staff may set on an open lead; the closed / converted stages are set by closing or converting. */
export const LEAD_STAGES: [number, string][] = [
  [100000000, "ثبت شده"],
  [100000005, "هنوز جواب نداده"],
  [100000001, "تماس برقرار شده"],
  [100000002, "در دست بررسی"],
];
/** Follow-up reasons («وضعیت») of an open lead (statuscode with statecode 0). */
export const LEAD_OPEN_REASONS: [number, string][] = [
  [1, "New"],
  [100000000, "تلاش برای تماس"],
  [100000001, "درحال پیگیری"],
  [100000002, "تماس در آینده"],
  [2, "Contacted"],
  [100000003, "عدم نیاز"],
  [100000004, "عدم امکان تماس"],
  [100000005, "خرید از رقبا"],
  [100000006, "تکراری"],
  [100000007, "لغو"],
];
/** Reasons a lead is closed with (statuscode with statecode 2, "disqualified"). */
export const LEAD_CLOSE_REASONS: [number, string][] = [
  [4, "شماره اشتباه است"],
  [5, "جواب نداد-تکراری بود"],
  [6, "اصلا نمیدونست برای چی شما شو کذاشته"],
  [7, "سوال بیربط غیر فروش داشت"],
  [100000008, "انگبوت از سمت مشتریان خودمون بود"],
];
const LEAD_CLOSED_STAGE = 100000004; // «بسته شده»

const ENTITY_SET: Record<string, string> = { lead: "leads", contact: "contacts", opportunity: "opportunities", incident: "incidents" };
/** Activities that can be assigned and shared too (2026-11-28: tasks assignable / shareable between operators). */
const ACTIVITY_SET: Record<string, string> = { task: "tasks", phonecall: "phonecalls", appointment: "appointments" };
const setOf = (entity: string) => ENTITY_SET[entity] ?? ACTIVITY_SET[entity];
/** GrantAccess / RevokeAccess name the record by its own key: activityid for activities, <entity>id otherwise. */
const targetKey = (entity: string) => (ACTIVITY_SET[entity] ? "activityid" : `${entity}id`);
const allowed = (list: [number, string][], v: number) => list.some(([value]) => value === v);

async function openLead(id: string) {
  if (!GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  const lead = await prisma.crmRecord.findFirst({ where: { entity: "lead", crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { state: true } });
  if (!lead) throw new WriteRefused("این سرنخ در CRM قدیم پیدا نشد.");
  if (lead.state !== 0) throw new WriteRefused("این سرنخ باز نیست (بسته یا تبدیل شده).");
}

async function writeAndReadBack(entity: string, id: string, body: Record<string, unknown>) {
  await crmWrite("PATCH", `${setOf(entity)}(${id})`, body);
  await saveMirrorRecords(entity, [await crmGet<Record<string, unknown>>(mirrorReadPath(entity, id))]);
}

/** Changes an open lead's stage and / or follow-up reason. */
export async function updateLead(id: string, change: { stage?: number; reason?: number }, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  await openLead(id);
  const body: Record<string, unknown> = {};
  if (change.stage !== undefined) {
    if (!allowed(LEAD_STAGES, change.stage)) throw new WriteRefused("مرحله نامعتبر است.");
    body.new_status = change.stage;
  }
  if (change.reason !== undefined) {
    if (!allowed(LEAD_OPEN_REASONS, change.reason)) throw new WriteRefused("وضعیت نامعتبر است.");
    body.statuscode = change.reason;
  }
  if (!Object.keys(body).length) throw new WriteRefused("تغییری انتخاب نشده.");
  if (mode === "on") await writeAndReadBack("lead", id, body);
  const label = [
    change.stage !== undefined ? LEAD_STAGES.find(([v]) => v === change.stage)?.[1] : null,
    change.reason !== undefined ? LEAD_OPEN_REASONS.find(([v]) => v === change.reason)?.[1] : null,
  ]
    .filter(Boolean)
    .join(" / ");
  await log(actor.id, "lead", id, mode === "on" ? "lead_updated" : "lead_updated_dry_run", `Lead set to ${label} by ${actor.name}`);
}

/** Closes an open lead with one of the closing reasons of Dynamics (and an optional explanation). */
export async function closeLead(id: string, reason: number, explanation: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  await openLead(id);
  if (!allowed(LEAD_CLOSE_REASONS, reason)) throw new WriteRefused("دلیل بستن را انتخاب کنید.");
  const text = explanation.trim().slice(0, 2000);
  if (mode === "on") {
    await writeAndReadBack("lead", id, { statecode: 2, statuscode: reason, new_status: LEAD_CLOSED_STAGE, ...(text ? { new_disqualified_desc: text } : {}) });
  }
  const label = LEAD_CLOSE_REASONS.find(([v]) => v === reason)?.[1];
  await log(actor.id, "lead", id, mode === "on" ? "lead_closed" : "lead_closed_dry_run", `Lead closed (${label}) by ${actor.name}${text ? `: ${text.slice(0, 300)}` : ""}`);
}

/** Old-CRM users records can be assigned to: active people, not system / integration accounts. */
export async function assignableUsers(): Promise<{ id: string; name: string }[]> {
  const rows = await prisma.crmRecord.findMany({ where: { entity: "systemuser", deletedAt: null }, select: { crmId: true, data: true } });
  return rows
    .map((r) => {
      const d = r.data as Record<string, unknown>;
      return { id: r.crmId.toLowerCase(), name: String(d.fullname ?? ""), disabled: d.isdisabled === true };
    })
    .filter((u) => !u.disabled && u.name && !/^(system administrator|tarefe site2?|tarefe ai|tarefe app|german test|integration|system)$/i.test(u.name))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Assigns a lead / customer / contract / ticket — or a task / phone call / appointment — to another old-CRM user. */
export async function assignRecord(entity: string, id: string, userId: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!setOf(entity) || !GUID.test(id) || !GUID.test(userId)) throw new WriteRefused("رکورد نامعتبر است.");
  const user = (await assignableUsers()).find((u) => u.id === userId.toLowerCase());
  if (!user) throw new WriteRefused("این کاربر در CRM قدیم فعال نیست.");
  if (mode === "on") await writeAndReadBack(entity, id, { "ownerid@odata.bind": `/systemusers(${user.id})` });
  await log(actor.id, entity, id, mode === "on" ? "assigned" : "assigned_dry_run", `Assigned to ${user.name} by ${actor.name}`);
  if (mode === "on" && CASCADES[entity]) cascadeSync(entity);
}

/**
 * What Dynamics itself moves along on assign and share — read from this CRM's own relationship settings (2026-12-11,
 * owner: «make it as old dynamics»): a customer takes its phone calls, appointments and tickets with it; a contract or a
 * ticket its phone calls and appointments. Contracts and tasks stay with their owner; a lead takes nothing. Dynamics
 * does the moving; the mirror catches up through a quick sync of those tables right after.
 */
const CASCADES: Record<string, string[]> = {
  contact: ["phonecall", "appointment", "incident", "contact"],
  opportunity: ["phonecall", "appointment"],
  incident: ["phonecall", "appointment"],
};
function cascadeSync(entity: string) {
  void import("@/lib/dynamics/sync").then(({ syncAll }) => syncAll(20_000, CASCADES[entity])).catch(() => {});
}
/** Open mirrored records that Dynamics shares along with this one (see CASCADES). */
async function cascadedOpen(entity: string, id: string) {
  const kinds = (CASCADES[entity] ?? []).filter((k) => k !== "contact");
  if (!kinds.length) return [];
  return prisma.crmRecord.findMany({
    where: { entity: { in: kinds }, refs: { has: id.toLowerCase() }, state: 0, deletedAt: null },
    select: { entity: true, crmId: true },
    take: 500,
  });
}

/**
 * Shares an old-CRM record — lead, customer, contract, ticket (2026-12-11) or task / phone call / appointment — with another old-CRM user — Dynamics' own sharing (GrantAccess:
 * read, write, append), as operators do it there — and records it in crm_shares so the colleague sees it in the new
 * CRM's «کارهای من» / «تسک‌ها» (2026-11-28). The owner stays responsible; nothing is deleted. Unsharing: RevokeAccess.
 */
export async function shareActivity(entity: string, id: string, userId: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!setOf(entity) || !GUID.test(id) || !GUID.test(userId)) throw new WriteRefused("رکورد نامعتبر است.");
  const user = (await assignableUsers()).find((u) => u.id === userId.toLowerCase());
  if (!user) throw new WriteRefused("این کاربر در CRM قدیم فعال نیست.");
  if (mode === "on")
    await crmWrite("POST", "GrantAccess", {
      Target: { "@odata.type": `Microsoft.Dynamics.CRM.${entity}`, [targetKey(entity)]: id },
      PrincipalAccess: {
        Principal: { "@odata.type": "Microsoft.Dynamics.CRM.systemuser", systemuserid: user.id },
        AccessMask: "ReadAccess, WriteAccess, AppendAccess",
      },
    });
  // The record itself, and what Dynamics shared along with it, so the colleague sees them in the new CRM too.
  for (const r of [{ entity, crmId: id.toLowerCase() }, ...(await cascadedOpen(entity, id))])
    await prisma.crmShare.upsert({
      where: { entity_crmId_crmUserId: { entity: r.entity, crmId: r.crmId.toLowerCase(), crmUserId: user.id } },
      create: { entity: r.entity, crmId: r.crmId.toLowerCase(), crmUserId: user.id, sharedById: actor.id },
      update: {},
    });
  await log(actor.id, entity, id, mode === "on" ? "shared" : "shared_dry_run", `Shared with ${user.name} by ${actor.name}`);
}

export async function unshareActivity(entity: string, id: string, userId: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!setOf(entity) || !GUID.test(id) || !GUID.test(userId)) throw new WriteRefused("رکورد نامعتبر است.");
  if (mode === "on")
    await crmWrite("POST", "RevokeAccess", {
      Target: { "@odata.type": `Microsoft.Dynamics.CRM.${entity}`, [targetKey(entity)]: id },
      Revokee: { "@odata.type": "Microsoft.Dynamics.CRM.systemuser", systemuserid: userId.toLowerCase() },
    });
  const along = await cascadedOpen(entity, id);
  await prisma.crmShare.deleteMany({
    where: { crmUserId: userId.toLowerCase(), OR: [{ entity, crmId: id.toLowerCase() }, ...along.map((r) => ({ entity: r.entity, crmId: r.crmId.toLowerCase() }))] },
  });
  await log(actor.id, entity, id, mode === "on" ? "unshared" : "unshared_dry_run", `Unshared from ${userId} by ${actor.name}`);
}

/** Schedules a follow-up phone call (a Dynamics phone call activity) on a lead / customer / contract / ticket, for an old-CRM user. */
export async function scheduleCall(entity: string, id: string, input: { dueAt: Date; ownerId: string; subject: string }, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!ENTITY_SET[entity] || !GUID.test(id) || !GUID.test(input.ownerId)) throw new WriteRefused("رکورد نامعتبر است.");
  if (Number.isNaN(input.dueAt.getTime()) || input.dueAt.getTime() < Date.now() - 86_400_000) throw new WriteRefused("تاریخ تماس را درست انتخاب کنید.");
  const owner = (await assignableUsers()).find((u) => u.id === input.ownerId.toLowerCase());
  if (!owner) throw new WriteRefused("این کاربر در CRM قدیم فعال نیست.");
  const subject = (input.subject.trim() || "تماس پیگیری").slice(0, 200);
  if (mode === "on") {
    const created = await crmWrite("POST", "phonecalls", {
      subject,
      description: `ثبت از tarefe.de · ${actor.name}`,
      scheduledend: input.dueAt.toISOString(),
      directioncode: true, // outgoing
      [`regardingobjectid_${entity}_phonecall@odata.bind`]: `/${ENTITY_SET[entity]}(${id})`,
      "ownerid@odata.bind": `/systemusers(${owner.id})`,
    });
    const callId = String(created.activityid ?? "");
    if (GUID.test(callId)) await saveMirrorRecords("phonecall", [await crmGet<Record<string, unknown>>(mirrorReadPath("phonecall", callId))]);
  }
  await log(actor.id, entity, id, mode === "on" ? "call_scheduled" : "call_scheduled_dry_run", `Call «${subject}» for ${owner.name} on ${input.dueAt.toISOString().slice(0, 16)} by ${actor.name}`);
}

/** Largest file Dynamics accepts as a note attachment with its default settings (5 MB). */
export const MAX_CRM_FILE_BYTES = 5 * 1024 * 1024;
const CRM_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

/** Attaches a file to a lead / customer / contract / ticket as a Dynamics note with a document, like operators do there. */
export async function uploadFile(entity: string, id: string, file: File, note: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  const target = NOTE_TARGET[entity];
  if (!target || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  if (!file || file.size === 0) throw new WriteRefused("فایلی انتخاب نشده.");
  if (file.size > MAX_CRM_FILE_BYTES) throw new WriteRefused("فایل بزرگ‌تر از ۵ مگابایت است.");
  if (!CRM_FILE_TYPES.includes(file.type)) throw new WriteRefused("فقط PDF یا عکس (JPG، PNG، WEBP، HEIC).");
  const filename = file.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 200) || "file";
  if (mode === "on") {
    const created = await crmWrite("POST", "annotations", {
      subject: `tarefe.de · ${actor.name}`,
      notetext: note.trim().slice(0, 2000) || filename,
      filename,
      mimetype: file.type,
      documentbody: Buffer.from(await file.arrayBuffer()).toString("base64"),
      [`${target.nav}@odata.bind`]: `/${target.set}(${id})`,
    });
    const noteId = String(created.annotationid ?? "");
    if (GUID.test(noteId)) await saveMirrorRecords("annotation", [await crmGet<Record<string, unknown>>(mirrorReadPath("annotation", noteId))]);
  }
  await log(actor.id, entity, id, mode === "on" ? "file_uploaded" : "file_uploaded_dry_run", `File ${filename} (${Math.round(file.size / 1024)} KB) by ${actor.name}`);
}

// ---- Call results and converting leads (2026-11-15) ---------------------------------------------------------------

export type CallResult = "no_answer" | "call_back" | "interested" | "not_interested" | "wrong_number";
export const CALL_RESULTS: [CallResult, string][] = [
  ["no_answer", "جواب نداد"],
  ["call_back", "بعداً تماس بگیریم"],
  ["interested", "علاقه‌مند است"],
  ["not_interested", "علاقه‌ای ندارد"],
  ["wrong_number", "شماره اشتباه"],
];

/**
 * One click after a call («نتیجه تماس»): the call is logged in Dynamics as a completed phone call (a planned call from
 * the call list is completed itself), and for a lead its stage / follow-up / state follow the result:
 *   no answer → «هنوز جواب نداده» / «تلاش برای تماس», next call tomorrow;
 *   call back → «تماس برقرار شده» / «تماس در آینده», next call at the chosen time;
 *   interested → «در دست بررسی» / «درحال پیگیری»;   not interested → follow-up «عدم نیاز»;
 *   wrong number → the lead is closed with «شماره اشتباه است».
 * The next call goes to the operator (their old-CRM user, «کارهای من»), else to the record's owner.
 */
export async function logCallResult(
  input: { entity: string; id: string; result: CallResult; callId?: string | null; nextAt?: Date | null; note?: string },
  actor: { id: string; name: string; crmUserId?: string | null },
) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  const { entity, id, result } = input;
  if (!ENTITY_SET[entity] || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  const label = CALL_RESULTS.find(([r]) => r === result)?.[1];
  if (!label) throw new WriteRefused("نتیجه تماس را انتخاب کنید.");
  if (result === "call_back" && (!input.nextAt || Number.isNaN(input.nextAt.getTime()))) throw new WriteRefused("زمان تماس بعدی را انتخاب کنید.");
  const note = (input.note ?? "").trim().slice(0, 2000);

  const record = await prisma.crmRecord.findFirst({ where: { entity, crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { state: true, ownerId: true } });
  if (!record) throw new WriteRefused("رکورد در CRM قدیم پیدا نشد.");
  const users = await assignableUsers();
  const caller = users.find((u) => u.id === actor.crmUserId?.toLowerCase()) ?? null;
  const description = [`نتیجه: ${label}`, note, `ثبت از tarefe.de · ${actor.name}`].filter(Boolean).join("\n");

  if (mode === "on") {
    let callId = input.callId && GUID.test(input.callId) ? input.callId : null;
    if (callId) {
      await crmWrite("PATCH", `phonecalls(${callId})`, { description, actualend: new Date().toISOString() });
    } else {
      const created = await crmWrite("POST", "phonecalls", {
        subject: `تماس — ${label}`,
        description,
        directioncode: true,
        actualend: new Date().toISOString(),
        [`regardingobjectid_${entity}_phonecall@odata.bind`]: `/${ENTITY_SET[entity]}(${id})`,
        ...(caller ? { "ownerid@odata.bind": `/systemusers(${caller.id})` } : {}),
      });
      callId = String(created.activityid ?? "");
    }
    if (GUID.test(callId)) {
      await crmWrite("PATCH", `phonecalls(${callId})`, { statecode: 1, statuscode: 2 }); // completed («Made»)
      await saveMirrorRecords("phonecall", [await crmGet<Record<string, unknown>>(mirrorReadPath("phonecall", callId))]);
    }
  }
  await log(actor.id, entity, id, mode === "on" ? "call_logged" : "call_logged_dry_run", `Call: ${label}${note ? ` — ${note.slice(0, 200)}` : ""} (${actor.name})`);

  if (entity === "lead" && record.state === 0) {
    if (result === "no_answer") await updateLead(id, { stage: 100000005, reason: 100000000 }, actor);
    if (result === "call_back") await updateLead(id, { stage: 100000001, reason: 100000002 }, actor);
    if (result === "interested") await updateLead(id, { stage: 100000002, reason: 100000001 }, actor);
    if (result === "not_interested") await updateLead(id, { reason: 100000003 }, actor);
    if (result === "wrong_number") await closeLead(id, 4, note, actor);
  }

  const nextAt = result === "call_back" ? input.nextAt! : result === "no_answer" ? new Date(Date.now() + 86_400_000) : null;
  const nextOwner = caller?.id ?? (users.some((u) => u.id === record.ownerId) ? record.ownerId : null);
  if (nextAt && nextOwner) await scheduleCall(entity, id, { dueAt: nextAt, ownerId: nextOwner, subject: result === "no_answer" ? "تماس دوباره (جواب نداد)" : "تماس بعدی" }, actor);
  return { nextScheduled: !!(nextAt && nextOwner) };
}

/**
 * Converts an open lead into a contract with Dynamics' own «Qualify» (QualifyLead): Dynamics creates the contract
 * (opportunity) with its lead mapping and runs its automations, as when operators do it there. The contract is for
 * the lead's customer when it has one, else the one customer with its phone / e-mail, else Dynamics creates a new
 * customer from the lead. Returns the new contract's id.
 */
export async function qualifyLead(id: string, actor: { id: string; name: string }): Promise<{ contractId: string | null; customer: "existing" | "new" }> {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  await openLead(id);
  const lead = await prisma.crmRecord.findFirst({ where: { entity: "lead", crmId: { equals: id, mode: "insensitive" } }, select: { data: true } });
  const d = (lead?.data ?? {}) as Record<string, unknown>;
  let contactId = [d._parentcontactid_value, d._customerid_value].find((v): v is string => typeof v === "string" && GUID.test(v)) ?? null;
  if (!contactId) {
    const { personKeys } = await import("@/lib/dynamics/identity");
    for (const key of personKeys(d)) {
      const matches = await prisma.crmRecord.findMany({ where: { entity: "contact", deletedAt: null, refs: { has: key } }, select: { crmId: true }, take: 2 });
      if (matches.length === 1) {
        contactId = matches[0].crmId.toLowerCase();
        break;
      }
    }
  }
  const currency =
    (typeof d._transactioncurrencyid_value === "string" && d._transactioncurrencyid_value) ||
    ((await prisma.crmRecord.findFirst({ where: { entity: "opportunity", deletedAt: null }, select: { data: true }, orderBy: { crmModifiedAt: "desc" } }))?.data as Record<string, unknown> | undefined)
      ?._transactioncurrencyid_value;

  let contractId: string | null = null;
  if (mode === "on") {
    const created = await crmWrite<{ value?: Record<string, unknown>[] }>("POST", `leads(${id})/Microsoft.Dynamics.CRM.QualifyLead`, {
      CreateAccount: false,
      CreateContact: !contactId,
      CreateOpportunity: true,
      Status: 3, // «Qualified»
      ...(contactId ? { OpportunityCustomerId: { "@odata.type": "Microsoft.Dynamics.CRM.contact", contactid: contactId } } : {}),
      ...(typeof currency === "string" && GUID.test(currency)
        ? { OpportunityCurrencyId: { "@odata.type": "Microsoft.Dynamics.CRM.transactioncurrency", transactioncurrencyid: currency } }
        : {}),
    });
    for (const ref of created.value ?? []) {
      const type = String(ref["@odata.type"] ?? "");
      if (type.endsWith("opportunity") && typeof ref.opportunityid === "string") contractId = ref.opportunityid.toLowerCase();
      if (type.endsWith("contact") && typeof ref.contactid === "string") await saveMirrorRecords("contact", [await crmGet<Record<string, unknown>>(mirrorReadPath("contact", ref.contactid))]);
    }
    await saveMirrorRecords("lead", [await crmGet<Record<string, unknown>>(mirrorReadPath("lead", id))]);
    if (contractId) await saveMirrorRecords("opportunity", [await crmGet<Record<string, unknown>>(mirrorReadPath("opportunity", contractId))]);
  }
  await log(actor.id, "lead", id, mode === "on" ? "lead_qualified" : "lead_qualified_dry_run", `Converted to a contract by ${actor.name}${contactId ? " (existing customer)" : " (new customer)"}`);
  return { contractId, customer: contactId ? "existing" : "new" };
}

// ---- Document inbox (2026-11-29) ------------------------------------------------------------------------------------

/** Subject prefix of an inbox note that has no operator tag (policies get «#Vertrag», invoices «#Rechnung», …). */
export const INBOX_NOTE_PREFIX = "نامه رسیده:";
/** Line in every note and task the document inbox writes — undo touches only records that carry it. */
export const INBOX_MARK = "ثبت از صندوق مدارک tarefe.de";
/** Note titles the inbox may use: the operators' own tags (owner 2026-12-03) or the «نامه رسیده:» prefix. */
export const INBOX_TAGS = ["#Vertrag", "#Rechnung", "#SEPA"];

/**
 * Files one inbox document in the old CRM: a note with the file on the contract (opportunity) or the customer
 * (contact). Returns the note's id, or null in dry mode (nothing written). Dynamics' own plugin later moves the file to
 * cdn.tarefe.de and leaves a link in the note.
 */
export async function fileInboxNote(
  entity: "opportunity" | "contact",
  id: string,
  file: { data: Buffer; name: string; mime: string },
  subject: string,
  notetext: string,
  actor: { id: string; name: string },
): Promise<string | null> {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  const target = NOTE_TARGET[entity];
  if (!target || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  if (file.data.length > MAX_CRM_FILE_BYTES) throw new WriteRefused("فایل بزرگ‌تر از ۵ مگابایت است.");
  if (!subject.startsWith(INBOX_NOTE_PREFIX) && !INBOX_TAGS.includes(subject)) throw new WriteRefused("عنوان یادداشت نامعتبر است.");
  // Policies «#Vertrag» carry only the file, like the operators' own notes (owner 2026-12-03); every other note has the mark.
  if (subject !== "#Vertrag" && !notetext.includes(INBOX_MARK)) throw new WriteRefused("یادداشت نامعتبر است.");
  let noteId: string | null = null;
  if (mode === "on") {
    const created = await crmWrite("POST", "annotations", {
      subject: subject.slice(0, 500),
      ...(notetext ? { notetext: notetext.slice(0, 2000) } : {}),
      filename: file.name.replace(/[\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 200) || "file.pdf",
      mimetype: file.mime,
      documentbody: file.data.toString("base64"),
      [`${target.nav}@odata.bind`]: `/${target.set}(${id})`,
    });
    noteId = String(created.annotationid ?? "") || null;
    if (noteId && GUID.test(noteId)) await saveMirrorRecords("annotation", [await crmGet<Record<string, unknown>>(mirrorReadPath("annotation", noteId))]).catch(() => {});
  }
  await log(actor.id, entity, id, mode === "on" ? "inbox_filed" : "inbox_filed_dry_run", `${subject} — ${file.name} by ${actor.name}`);
  return noteId;
}

/**
 * Undo of an inbox filing: deletes the note the inbox created — and only such a note: it must exist, carry the inbox
 * prefix and point at the record it was filed on (owner 2026-11-29: every filing can be undone; nothing else is ever
 * deleted in Dynamics). The mirror copy is marked deleted.
 */
export async function revertInboxNote(noteId: string, expected: { entity: string; id: string }, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!GUID.test(noteId)) throw new WriteRefused("یادداشت نامعتبر است.");
  if (mode === "on") {
    const note = await crmGet<Record<string, unknown>>(`annotations(${noteId})?$select=subject,notetext,_objectid_value`).catch(() => null);
    if (note) {
      // Ours: the mark in the text, or (policies, text-free) the «#Vertrag» title on the note id the inbox stored itself.
      const ours = String(note.notetext ?? "").includes(INBOX_MARK) || String(note.subject ?? "") === "#Vertrag";
      if (!ours) throw new WriteRefused("این یادداشت را صندوق مدارک نساخته؛ حذف نمی‌شود.");
      if (String(note._objectid_value ?? "").toLowerCase() !== expected.id.toLowerCase()) throw new WriteRefused("یادداشت روی رکورد دیگری است؛ حذف نمی‌شود.");
      await crmDelete(`annotations(${noteId})`);
    }
    await prisma.crmRecord.updateMany({ where: { entity: "annotation", crmId: { equals: noteId, mode: "insensitive" } }, data: { deletedAt: new Date() } });
  }
  await log(actor.id, expected.entity, expected.id, mode === "on" ? "inbox_reverted" : "inbox_reverted_dry_run", `Note ${noteId} undone by ${actor.name}`);
}

/**
 * Policy filed on a contract: writes the policy number into the contract's Vertragsnummer (new_shomareh) — only when
 * that field is empty (owner 2026-12-03, operators did it by hand). Returns the number written, or null.
 */
export async function fillContractNumber(opportunityId: string, number: string, actor: { id: string; name: string }): Promise<string | null> {
  const mode = writeMode();
  if (mode === "off" || !GUID.test(opportunityId)) return null;
  const value = number.trim().slice(0, 100);
  if (value.length < 4) return null;
  if (mode === "on") {
    const o = await crmGet<Record<string, unknown>>(`opportunities(${opportunityId})?$select=new_shomareh`).catch(() => null);
    if (!o || String(o.new_shomareh ?? "").trim()) return null;
    await crmWrite("PATCH", `opportunities(${opportunityId})`, { new_shomareh: value });
    await saveMirrorRecords("opportunity", [await crmGet<Record<string, unknown>>(mirrorReadPath("opportunity", opportunityId))]).catch(() => {});
  }
  await log(actor.id, "opportunity", opportunityId, mode === "on" ? "inbox_number_set" : "inbox_number_set_dry_run", `Vertragsnummer ${value} by ${actor.name}`);
  return mode === "on" ? value : null;
}

/** Undo of fillContractNumber: empties the field again — only while it still holds the number the inbox wrote. */
export async function clearContractNumber(opportunityId: string, number: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode !== "on" || !GUID.test(opportunityId)) return;
  const o = await crmGet<Record<string, unknown>>(`opportunities(${opportunityId})?$select=new_shomareh`).catch(() => null);
  if (!o || String(o.new_shomareh ?? "").trim() !== number.trim()) return;
  await crmWrite("PATCH", `opportunities(${opportunityId})`, { new_shomareh: null });
  await saveMirrorRecords("opportunity", [await crmGet<Record<string, unknown>>(mirrorReadPath("opportunity", opportunityId))]).catch(() => {});
  await log(actor.id, "opportunity", opportunityId, "inbox_number_cleared", `Vertragsnummer ${number} by ${actor.name}`);
}

/** Fields the inbox may change on a contract when a policy is filed (owner's boss 2026-12-04). */
export const POLICY_FIELDS = ["new_police_downloaded", "new_shomareh", "new_startdate", "new_dateend"] as const;
export type PolicyField = (typeof POLICY_FIELDS)[number];
export type ContractChange = { field: PolicyField; old: string | boolean | null; value: string | boolean };

/** "2026-12-01" → that day 00:00 in Berlin as UTC (the contract dates are DateOnly / user-local in Dynamics). */
export function berlinMidnight(ymd: string): string {
  const offset = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(new Date(`${ymd}T12:00:00Z`))) - 12;
  return new Date(Date.parse(`${ymd}T00:00:00Z`) - offset * 3600_000).toISOString().replace(".000Z", "Z");
}

/**
 * Policy filed on a contract: «پلیسه دانلود شد؟» yes, Vertragsnummer (only when empty), start / end date (only the
 * ones the person ticked). Reads the live values first, writes only what really changes, and returns the changes with
 * the old values so undo can put them back.
 */
export async function applyContractChanges(
  opportunityId: string,
  wanted: { police?: boolean; number?: string | null; start?: string | null; end?: string | null },
  actor: { id: string; name: string },
): Promise<ContractChange[]> {
  const mode = writeMode();
  if (mode === "off" || !GUID.test(opportunityId)) return [];
  const live =
    mode === "on"
      ? await crmGet<Record<string, unknown>>(`opportunities(${opportunityId})?$select=${POLICY_FIELDS.join(",")}`).catch(() => null)
      : ((await prisma.crmRecord.findFirst({ where: { entity: "opportunity", crmId: { equals: opportunityId, mode: "insensitive" } }, select: { data: true } }))?.data as Record<string, unknown> | undefined);
  if (!live) return [];
  const changes: ContractChange[] = [];
  if (wanted.police && live.new_police_downloaded !== true) changes.push({ field: "new_police_downloaded", old: (live.new_police_downloaded as boolean | null) ?? null, value: true });
  const number = wanted.number?.trim().slice(0, 100);
  if (number && number.length >= 4 && !String(live.new_shomareh ?? "").trim()) changes.push({ field: "new_shomareh", old: null, value: number });
  for (const [field, ymd] of [["new_startdate", wanted.start], ["new_dateend", wanted.end]] as const) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
    const value = berlinMidnight(ymd);
    const old = typeof live[field] === "string" ? (live[field] as string) : null;
    if (old && Math.abs(Date.parse(old) - Date.parse(value)) < 36 * 3600_000) continue; // same day
    changes.push({ field, old, value });
  }
  if (!changes.length) return [];
  if (mode === "on") {
    await crmWrite("PATCH", `opportunities(${opportunityId})`, Object.fromEntries(changes.map((c) => [c.field, c.value])));
    await saveMirrorRecords("opportunity", [await crmGet<Record<string, unknown>>(mirrorReadPath("opportunity", opportunityId))]).catch(() => {});
  }
  await log(actor.id, "opportunity", opportunityId, mode === "on" ? "inbox_contract_updated" : "inbox_contract_updated_dry_run", `${changes.map((c) => `${c.field}: ${c.old ?? "—"} → ${c.value}`).join("; ")} by ${actor.name}`);
  return mode === "on" ? changes : [];
}

/** Undo of applyContractChanges: each field gets its old value back — only while it still holds what the inbox wrote. */
export async function revertContractChanges(opportunityId: string, changes: ContractChange[], actor: { id: string; name: string }) {
  if (writeMode() !== "on" || !GUID.test(opportunityId) || !changes.length) return;
  const live = await crmGet<Record<string, unknown>>(`opportunities(${opportunityId})?$select=${POLICY_FIELDS.join(",")}`).catch(() => null);
  if (!live) return;
  const same = (a: unknown, b: unknown) => (typeof b === "string" && typeof a === "string" && /^\d{4}-/.test(b) ? Math.abs(Date.parse(a) - Date.parse(b)) < 36 * 3600_000 : String(a ?? "").trim() === String(b ?? "").trim());
  const back = changes.filter((c) => POLICY_FIELDS.includes(c.field) && same(live[c.field], c.value));
  if (!back.length) return;
  await crmWrite("PATCH", `opportunities(${opportunityId})`, Object.fromEntries(back.map((c) => [c.field, c.old])));
  await saveMirrorRecords("opportunity", [await crmGet<Record<string, unknown>>(mirrorReadPath("opportunity", opportunityId))]).catch(() => {});
  await log(actor.id, "opportunity", opportunityId, "inbox_contract_reverted", `${back.map((c) => c.field).join(", ")} by ${actor.name}`);
}

/** The next working day (Mon–Fri) at 10:00 Berlin, as an ISO time — when an inbox follow-up task is due. */
export function nextWorkingDay(now = new Date()): string {
  const d = new Date(now);
  do d.setUTCDate(d.getUTCDate() + 1);
  while ([0, 6].includes(d.getUTCDay()));
  const ymd = d.toISOString().slice(0, 10);
  // 10:00 in Berlin: 09:00 UTC in winter, 08:00 in summer (last Sunday of March … last Sunday of October).
  const offset = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(new Date(`${ymd}T12:00:00Z`))) - 12;
  return `${ymd}T${String(10 - offset).padStart(2, "0")}:00:00Z`;
}

/**
 * Follow-up task for a filed inbox letter (owner 2026-12-03): on the same contract / customer, for the customer's
 * owner (operator), due the next working day. Returns the task id, or null in dry mode.
 */
export async function createInboxTask(
  entity: "opportunity" | "contact",
  id: string,
  ownerId: string | null,
  subject: string,
  description: string,
  actor: { id: string; name: string },
): Promise<string | null> {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  const target = NOTE_TARGET[entity];
  if (!target || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  let taskId: string | null = null;
  if (mode === "on") {
    const created = await crmWrite("POST", "tasks", {
      subject: subject.slice(0, 200),
      description: `${description}\n${INBOX_MARK}`.slice(0, 2000),
      scheduledend: nextWorkingDay(),
      [`regardingobjectid_${entity}@odata.bind`]: `/${target.set}(${id})`,
      ...(ownerId && GUID.test(ownerId) ? { "ownerid@odata.bind": `/systemusers(${ownerId})` } : {}),
    });
    taskId = String(created.activityid ?? "") || null;
    if (taskId && GUID.test(taskId)) await saveMirrorRecords("task", [await crmGet<Record<string, unknown>>(mirrorReadPath("task", taskId))]).catch(() => {});
  }
  await log(actor.id, entity, id, mode === "on" ? "inbox_task" : "inbox_task_dry_run", `${subject} by ${actor.name}`);
  return taskId;
}

/** Undo of an inbox filing, task part: the follow-up task is cancelled (never deleted), if the inbox made it. */
export async function cancelInboxTask(taskId: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!GUID.test(taskId)) return;
  if (mode === "on") {
    const task = await crmGet<Record<string, unknown>>(`tasks(${taskId})?$select=description,statecode`).catch(() => null);
    if (!task || Number(task.statecode) !== 0) return; // gone, or already done / cancelled by the operator
    if (!String(task.description ?? "").includes(INBOX_MARK)) throw new WriteRefused("این تسک را صندوق مدارک نساخته؛ تغییر نمی‌کند.");
    await crmWrite("PATCH", `tasks(${taskId})`, { statecode: 2, statuscode: 6 });
    await saveMirrorRecords("task", [await crmGet<Record<string, unknown>>(mirrorReadPath("task", taskId))]).catch(() => {});
  }
  await log(actor.id, "task", taskId, mode === "on" ? "inbox_task_cancelled" : "inbox_task_cancelled_dry_run", `by ${actor.name}`);
}

/**
 * Customer details and «توضیحات» edited from the new CRM (operators 2026-12-09: «description can't be edited, how do we
 * correct customer data?»). Only these fields, only the ones that changed; empty = cleared. Dynamics builds the full
 * name from first + last name. Logged with the old value, then read back into the mirror.
 */
export const CONTACT_FIELDS = [
  "firstname", "lastname", "birthdate", "emailaddress1", "mobilephone", "telephone1",
  "new_strasse", "new_hausnummer", "new_plz", "new_stadt", "new_iban", "new_bic", "description",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];
const FIELD_MAX: Partial<Record<ContactField, number>> = { description: 2000, new_iban: 40, new_bic: 15, new_plz: 10, new_hausnummer: 20 };

/** Plain text → the rich-text HTML Dynamics' own description editor writes (one <div> per line), so the old CRM shows the line breaks. */
function descriptionHtml(text: string): string {
  const esc = (l: string) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = text.split(/\n/).map((l) => `<div>${l.trim() ? esc(l) : "&nbsp;"}</div>`).join("");
  return `<div data-wrapper="true" style="font-family:'Segoe UI','Helvetica Neue',sans-serif; font-size:9pt">${lines}</div>`;
}

export async function updateContact(id: string, input: Partial<Record<ContactField, string>>, actor: { id: string; name: string }): Promise<number> {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  const row = await prisma.crmRecord.findFirst({ where: { entity: "contact", crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { data: true } });
  if (!row) throw new WriteRefused("این مشتری در CRM قدیم پیدا نشد.");
  const cur = row.data as Record<string, unknown>;
  const body: Record<string, string | null> = {};
  const changes: string[] = [];
  for (const f of CONTACT_FIELDS) {
    if (input[f] === undefined) continue;
    let v = input[f]!.replace(/\r\n/g, "\n").trim();
    if (f === "new_iban" || f === "new_bic") v = v.replace(/\s+/g, "").toUpperCase();
    if (f === "emailaddress1" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new WriteRefused("ایمیل معتبر نیست.");
    if (f === "birthdate" && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new WriteRefused("تاریخ تولد معتبر نیست.");
    if (f === "new_iban" && v && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) throw new WriteRefused("IBAN معتبر نیست.");
    if (f === "lastname" && !v) throw new WriteRefused("نام خانوادگی نمی‌تواند خالی باشد.");
    v = v.slice(0, FIELD_MAX[f] ?? 200);
    // The description is rich text (HTML) in Dynamics: compared and logged as plain text, written back as HTML.
    const raw = typeof cur[f] === "string" ? String(cur[f]).replace(/\r\n/g, "\n") : "";
    const old = (f === "description" ? plainText(raw) : raw).trim();
    const oldCmp = f === "birthdate" ? old.slice(0, 10) : old;
    if (v === oldCmp) continue;
    body[f] = !v ? null : f === "description" ? descriptionHtml(v) : v;
    changes.push(`${f}: «${oldCmp.slice(0, 120)}» → «${v.slice(0, 120)}»`);
  }
  if (!changes.length) throw new WriteRefused("تغییری داده نشده.");
  if (mode === "on") await writeAndReadBack("contact", id, body);
  await log(actor.id, "contact", id, mode === "on" ? "contact_updated" : "contact_updated_dry_run", `Customer data changed by ${actor.name}: ${changes.join("; ")}`.slice(0, 4000));
  return changes.length;
}

/**
 * Cancels an open old-CRM task / phone call / appointment (operators 2026-12-11: automatic tasks they never work on are
 * only cancelled). Dynamics' own "Canceled" status — the record stays, nothing is deleted.
 */
export async function cancelActivity(entity: string, id: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!ACTIVITY_SET[entity] || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  const current = await prisma.crmRecord.findFirst({ where: { entity, crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { state: true } });
  if (!current) throw new WriteRefused("این کار در CRM قدیم پیدا نشد.");
  if (current.state !== 0) throw new WriteRefused("این کار قبلاً بسته شده است.");
  // Dynamics' "Canceled" status: task 6, phone call 3, appointment 4 (statecode 2).
  const statuscode = entity === "task" ? 6 : entity === "phonecall" ? 3 : 4;
  if (mode === "on") await writeAndReadBack(entity, id, { statecode: 2, statuscode });
  await log(actor.id, entity, id, mode === "on" ? "cancelled" : "cancelled_dry_run", `Cancelled in the old CRM by ${actor.name}`);
}

/** Minutes after midnight in Berlin of an ISO time. */
function berlinMinutes(iso: string): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)).split(":").map(Number);
  return (h % 24) * 60 + m;
}

/**
 * Moves an open task / phone call / appointment to another day (operators 2026-12-11: «we move many tasks to another
 * day at once»). The time of day stays (Berlin); without a due date it gets 09:00. Appointments keep their length.
 */
export async function rescheduleActivity(entity: string, id: string, ymd: string, actor: { id: string; name: string }) {
  const mode = writeMode();
  if (mode === "off") throw new WriteRefused("نوشتن در CRM قدیم خاموش است.");
  if (!ACTIVITY_SET[entity] || !GUID.test(id)) throw new WriteRefused("رکورد نامعتبر است.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new WriteRefused("تاریخ معتبر نیست.");
  const row = await prisma.crmRecord.findFirst({ where: { entity, crmId: { equals: id, mode: "insensitive" }, deletedAt: null }, select: { state: true, data: true } });
  if (!row) throw new WriteRefused("این کار در CRM قدیم پیدا نشد.");
  if (row.state !== 0) throw new WriteRefused("این کار قبلاً بسته شده است.");
  const d = row.data as Record<string, unknown>;
  const str = (k: string) => (typeof d[k] === "string" && !Number.isNaN(Date.parse(d[k] as string)) ? (d[k] as string) : null);
  const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
  const dueField = entity === "appointment" ? "scheduledstart" : "scheduledend";
  const old = str(dueField);
  const due = Date.parse(berlinMidnight(ymd)) + (old ? berlinMinutes(old) : 9 * 60) * 60_000;
  const body: Record<string, string> = { [dueField]: iso(due) };
  if (entity === "appointment") {
    const start = str("scheduledstart");
    const end = str("scheduledend");
    body.scheduledend = iso(due + (start && end ? Math.max(0, Date.parse(end) - Date.parse(start)) : 3600_000));
  } else {
    // A start after the new due date would be refused: it moves along.
    const start = str("scheduledstart");
    if (start && Date.parse(start) > due) body.scheduledstart = iso(due);
  }
  if (mode === "on") await writeAndReadBack(entity, id, body);
  await log(actor.id, entity, id, mode === "on" ? "rescheduled" : "rescheduled_dry_run", `Due «${old ?? "—"}» → «${body[dueField]}» by ${actor.name}`);
}
