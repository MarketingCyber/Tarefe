import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

/**
 * Reading an incoming letter with Claude (owner 2026-12-09: "change the document inbox to an AI-based feature … like
 * what we are doing here"; the CRM manager disliked the rule-based reading). Claude gets the file itself (PDF or photo,
 * so scans without a text layer are read too) and answers in a fixed shape: what kind of letter, a Persian summary in
 * the operators' style, the exact action needed, and what identifies the customer (contract numbers, plates, name).
 * The CRM match is then made in code from those (match.ts → matchAi), never guessed by the model.
 * Needs ANTHROPIC_API_KEY; without it the inbox keeps the rule-based reading.
 */
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
// Haiku 5.5 (owner 2026-12-09: under 0.5 cent a letter; measured ~0.2 cent, same numbers / plates / names as Opus on 26 letters).
const MODEL = process.env.INBOX_AI_MODEL || "claude-haiku-5-5";

const KIND = z.enum(["B", "R", "P", "N", "M", "K", "Q", "C", "S", "I", "O"]);
const Letter = z.object({
  ourOwn: z.boolean().describe("true if the letter was written by Tarefe or Fonds Finanz (the broker pool) to an insurer on the customer's behalf"),
  kind: KIND,
  docType: z.string(),
  insurer: z.string().nullable(),
  title: z.string(),
  facts: z.string(),
  action: z.string().nullable(),
  docDate: z.string().nullable(),
  contractNumbers: z.array(z.string()),
  plates: z.array(z.string()),
  customerName: z.string().nullable(),
  postcode: z.string().nullable(),
});
export type AiLetter = z.infer<typeof Letter>;

const SYSTEM = `You are the CRM manager of Tarefe, a German insurance and energy broker whose customers are mostly Persian-speaking.
Letters from insurers (via the broker pool Fonds Finanz) arrive for our customers. For each letter you read the file and
fill the answer fields; operators read your Persian text in the CRM and act on it, so it must be exact and short.

Fields:
- ourOwn: true when the letter is OUR OWN request to an insurer (address change, bank-data change, cancellation request,
  broker change etc. sent by Tarefe / Fonds Finanz on the customer's behalf). Those are not filed (team rule).
- kind (one letter):
  B = premium bill / Beitragsrechnung (also first premium, renewal bill, bill after a Nachtrag, yearly bill)
  R = final bill / credit / refund (Abschlussrechnung, Guthaben, Erstattung)
  P = new policy (Versicherungsschein, Police, Neuausfertigung)
  N = change to a policy (Nachtrag, Änderung of SF class, vehicle, tariff …)
  M = payment problem (Mahnung, Zahlungserinnerung, failed direct debit / Lastschriftrückgabe, Stornogefahr)
  K = cancellation (Kündigung by insurer or customer, Kündigungsbestätigung, Ablehnung)
  Q = the insurer asks for documents / information / signature
  C = claim (Schaden): request, payment, decision
  S = SEPA mandate
  I = information only (tariff change, premium increase notice, suspension, reply to a customer message …)
  O = anything else
- docType: German label, one of: Rechnung / Beitragsrechnung · Rechnung – Abschluss / Guthaben · Versicherungsschein / Police ·
  Versicherungsschein – Nachtrag · Mahnung / Zahlungsstörung · Stornogefahrmeldung · Kündigungsbestätigung ·
  Kündigung durch Versicherer / Ablehnung · Rückfrage / fehlende Angaben · Schaden · SEPA-Mandat · Bestandsübertragung ·
  Information · Schreiben von uns / Fonds Finanz · Sonstiges
- insurer: the sending company as it calls itself (e.g. "Allianz", "AXA", "VHV", "BavariaDirekt", "DA Direkt").
- title (Persian, one line): "<what it is> – <product> <insurer>". It MUST start with:
  "صورتحساب" for kinds B and R (e.g. «صورتحساب حق بیمه – بیمه خودرو VHV», «صورتحساب اولین حق بیمه (قرارداد جدید) – بیمه خودرو AXA»),
  "بیمه‌نامه" for P, "الحاقیه" for N (e.g. «الحاقیه (اصلاح درجه SF) – بیمه خودرو DA Direkt»), "مجوز برداشت" for S;
  any other kind must NOT start with those words (e.g. «برداشت ناموفق حق بیمه – بیمه حقوقی Allianz», «درخواست مدارک برای خسارت – بیمه مسئولیت شخصی Helvetia»).
  Products: بیمه خودرو, بیمه حقوقی, بیمه مسئولیت شخصی, بیمه اثاثیه, بیمه ساختمان, بیمه درمان, بیمه دندان, بیمه حوادث, بیمه عمر, قرارداد برق, قرارداد گاز …
- facts (Persian, one or two sentences): the facts an operator acts on, starting with «قرارداد <number> (<plate>[، <car>])»:
  amounts in German format with € (e.g. 188,50 €), dates as dd.mm.yyyy, period, payment frequency (ماهانه / سه‌ماهه / شش‌ماهه / سالانه),
  and how it is paid: «از حساب برداشت می‌شود» (direct debit) or «برداشت خودکار ندارد و مشتری باید خودش واریز کند» (transfer).
  For changes say exactly what changed (old → new: SF class, premium, vehicle, km …) and from when. For claims: claim number, date, what, amount paid / to whom.
  Mention open arrears (offener Betrag larger than this bill) and a special termination right when the letter gives one.
- action (Persian, or null): exactly what Tarefe must do and by when, if the letter needs anything from us or the customer
  (send documents, sign, pay, tell the customer to fund the account, answer the insurer, check why a premium became 0 …).
  Name the documents, deadline and where to send them. null when nothing is needed. For bills (B/R) use it only for a
  real warning (arrears, transfer due, termination right) — it is shown as «نکته», and bills never get a task.
- docDate: the letter's own date as dd.mm.yyyy (not a birth date, claim date or period).
- contractNumbers: every contract / policy / Versicherungsschein / membership / claim-related contract number printed, as printed.
- plates: every vehicle registration plate (Kennzeichen) as printed, e.g. "B-FG 1076".
- customerName: the policyholder / addressee (person or company), without Herr/Frau. Not Tarefe's staff, not the insurer.
- postcode: the addressee's German postcode.
Write all Persian text in clear, plain Persian; keep German terms that operators use (SF, Nachtrag, eVB, Kennzeichen) in Latin script.
Never invent facts that are not in the letter. Keep facts and action short. Never copy bank details (IBAN, account, mandate reference, BIC) into the text.`;

let client: Anthropic | null = null;

/** Claude's reading of one file; throws on API errors (the caller keeps the rule-based reading then). */
export async function readWithAi(data: Buffer, mime: string): Promise<AiLetter> {
  client ??= new Anthropic();
  const file =
    mime === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") } } as const)
      : ({ type: "image", source: { type: "base64", media_type: mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: data.toString("base64") } } as const);
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    system: SYSTEM,
    messages: [{ role: "user", content: [file, { type: "text", text: "Read this letter and fill the fields." }] }],
    output_config: { format: zodOutputFormat(Letter) },
  });
  if (!res.parsed_output) throw new Error(`AI reading failed (${res.stop_reason})`);
  return normalise(res.parsed_output);
}

const START: Record<string, string> = { B: "صورتحساب", R: "صورتحساب", P: "بیمه‌نامه", N: "الحاقیه", S: "مجوز برداشت" };
const TAGGED = /^(صورتحساب|بیمه‌نامه|الحاقیه|صدور مجدد|مجوز برداشت)/;

/** The note title decides the CRM tag (#Rechnung / #Vertrag / #SEPA): keep the title's first word in line with the kind. */
function normalise(a: AiLetter): AiLetter {
  let title = a.title.trim().replace(/\s+/g, " ");
  const want = START[a.kind];
  if (want && !title.startsWith(want)) title = `${want} – ${title}`;
  if (!want && TAGGED.test(title)) title = `نامه: ${title}`;
  const action = a.action?.trim().replace(/^(نکته|نیاز به اقدام)\s*[:：]\s*/, "").trim() || null;
  return { ...a, title, facts: a.facts.trim(), action };
}

/** The operator's summary: title, facts, then «نیاز به اقدام» (or «نکته» on bills). */
export function aiSummary(a: AiLetter): string {
  const lines = [a.title, a.facts];
  if (a.action) lines.push(`${a.kind === "B" || a.kind === "R" ? "نکته" : "نیاز به اقدام"}: ${a.action}`);
  return lines.filter(Boolean).join("\n");
}

/** Team rules (2026-12-07): no task for bills, policies, our own letters, or when nothing is needed. */
export const aiFollowUp = (a: AiLetter) => !a.ourOwn && !!a.action && !["B", "R", "P", "N", "S"].includes(a.kind);
