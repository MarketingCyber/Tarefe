/**
 * A short Persian summary of an incoming letter for operators (owner 2026-12-03: "operators should read what it
 * says"), built from the letter's own text without AI: what kind of letter, from whom, about which insurance, and the
 * facts an operator acts on — numbers, start / end / cancellation dates, premium, registration plate — plus whether
 * the letter asks for something. Also tells Tarefe's own outgoing e-mails apart (no follow-up task for those).
 */
import { INSURERS } from "@/lib/crm/doc-inbox/read";

const D = String.raw`(\d{1,2}\.\s?(?:\d{1,2}\.|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s?\d{2,4})`;
const AMOUNT = String.raw`(?<![\d.])(\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:EUR|Euro|€)`;

// What the letter is, in the operator's words; the first match wins (specific before general).
const KINDS: [RegExp, string][] = [
  [/stornogefahr/i, "هشدار خطر لغو (Stornogefahr)"],
  [/kündigungsbestätigung|bestätigen (wir )?(die |ihre )?kündigung|kündigung.{0,40}bestätig|bestätigung der vertragsbeendigung|ihr vertrag zum .{0,14} endet/i, "تأیید لغو قرارداد"],
  [/neuantrag|antrag auf mitgliedschaft/i, "درخواست بیمه جدید (ارسال‌شده به شرکت)"],
  [/antragsannahme|annahme ihres antrags|bestätigen den eingang und die annahme/i, "تأیید پذیرش درخواست بیمه"],
  [/neuausfertigung/i, "صدور مجدد بیمه‌نامه"],
  [/nachtrag/i, "الحاقیه بیمه‌نامه (تغییر قرارداد)"],
  [/vertragsänderung|änderung gültig ab/i, "تغییر قرارداد"],
  [/beitragsanpassung|beitragserhöhung|neuer beitrag|beitragsänderung/i, "تغییر حق بیمه"],
  [/mahnung|zahlungserinnerung|zahlungsrückstand/i, "اخطار پرداخت"],
  [/rückmeldebogen|daten (überprüfen|aktualisieren)/i, "فرم به‌روزرسانی اطلاعات"],
  [/versicherungskarte|grüne karte|\bivk\b/i, "کارت بین‌المللی بیمه خودرو"],
  [/\bevb\b|versicherungsbestätigung/i, "تأییدیه بیمه (eVB)"],
  [/schadennummer|schaden-nr|-schaden vom|schaden haben wir|ihr(em)? schadenfall|des schadenfall|schadenanzeige vom|schadenmeldung vom|regulierung (des|ihres) schaden/i, "خسارت"],
  [/sepa-lastschriftmandat|lastschriftmandat/i, "مجوز برداشت از حساب (SEPA)"],
  [/versicherungsschein|police\b/i, "بیمه‌نامه"],
  [/beitragsrechnung|\brechnung\b/i, "صورتحساب حق بیمه"],
  [/\bkündigung\b/i, "لغو قرارداد"],
];
const PRODUCTS: [RegExp, string][] = [
  [/kfz|kraftfahrt|fahrzeug|kennzeichen/i, "بیمه خودرو"],
  [/rechtsschutz/i, "بیمه حقوقی"],
  [/zahnzusatz|zahnversicherung|zahnbehandlung/i, "بیمه دندان"],
  [/krankenversicherung|krankenzusatz|krankenkasse|kranken/i, "بیمه درمان"],
  [/zahn/i, "بیمه دندان"],
  [/hausrat/i, "بیمه اثاثیه"],
  [/wohngeb[äa]ude|geb[äa]udeversicherung/i, "بیمه ساختمان"],
  [/haftpflicht/i, "بیمه مسئولیت"],
  [/unfallversicherung/i, "بیمه حوادث"],
  [/berufsunf[äa]higkeit/i, "بیمه ازکارافتادگی"],
  [/lebensversicherung|rentenversicherung/i, "بیمه عمر / بازنشستگی"],
  [/\bstrom\b|stromlieferung/i, "قرارداد برق"],
  [/erdgas|gaslieferung/i, "قرارداد گاز"],
  [/internet|dsl|glasfaser/i, "قرارداد اینترنت"],
  [/mobilfunk|handyvertrag|sim-karte/i, "قرارداد موبایل"],
];
const PERIOD: [RegExp, string][] = [
  [/monatlich/i, "ماهانه"],
  [/vierteljährlich/i, "سه‌ماهه"],
  [/halbjährlich/i, "شش‌ماهه"],
  [/jährlich|jahresbeitrag/i, "سالانه"],
];
// The letter wants something from Tarefe or the customer.
const ASKS: [RegExp, string][] = [
  [/unterschrieben (zurück|an uns)|bitte (unterschreiben|unterzeichnen)/i, "امضا و بازگرداندن"],
  [/fehlende? unterlagen|bitte (senden|schicken|reichen) sie uns|benötigen (wir )?(noch )?(folgende|die folgenden|weitere)/i, "ارسال مدارک"],
  [/bitten (wir )?um (ihre )?(rückmeldung|bearbeitung|bestätigung|prüfung)|wir bitten sie/i, "پاسخ / بررسی"],
  [/mahnung|zahlungserinnerung|offener betrag|zahlungsrückstand/i, "پرداخت"],
  [/unbedingt noch zu tun|muss den arbeitgeber/i, "کار لازم برای مشتری (طبق نامه)"],
];

const first = (re: RegExp, text: string) => re.exec(text)?.[re.exec(text)!.length - 1]?.trim() ?? null;

/** Tarefe's own outgoing e-mails / letters (e.g. a request to Fonds Finanz printed to PDF): no follow-up task. */
export function isOutgoing(text: string): boolean {
  const head = text.slice(0, 600);
  // «Tarefe GbR» only as the sender at the very top — as addressee (Fonds Finanz letters) it is an incoming letter.
  return /Von:\s*\S+@tarefe\.de/i.test(head) || /^\s*Tarefe GbR/.test(head);
}

export function summarize(text: string, insurer: string | null, numbers: string[]): { summary: string; asks: string[] } {
  const flat = text.replace(/\s+/g, " ");
  const head = text.slice(0, 2500).replace(/\s+/g, " ");
  // The kind named first in the letter wins (its title comes before the small print); the whole text as a fallback.
  const firstIn = (t: string) =>
    KINDS.map(([re, k]) => ({ k, at: t.search(re) }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => a.at - b.at)[0]?.k;
  let kind = firstIn(head) ?? firstIn(flat) ?? "نامه";
  // A policy that mentions its enclosed premium invoice is still a policy.
  if (kind === "صورتحساب حق بیمه" && /versicherungsschein|police/i.test(head)) kind = "بیمه‌نامه";
  const product = PRODUCTS.find(([re]) => re.test(head))?.[1] ?? PRODUCTS.find(([re]) => re.test(flat))?.[1] ?? null;
  const from = insurer ?? INSURERS.find((n) => flat.includes(n)) ?? null;

  const facts: string[] = [];
  const no = numbers[0]?.split(":").slice(1).join(":").trim();
  if (no) facts.push(`شماره: ${no}`);
  const plate = first(/Kennzeichen:?\s*([A-ZÄÖÜ]{1,3}[- ][A-Z]{1,2}\s?\d{1,4}[EH]?)/, flat);
  if (plate) facts.push(`پلاک: ${plate}`);
  const begin = first(new RegExp(String.raw`(?:Versicherungsbeginn|Vertragsbeginn|Beginn der Versicherung|gültig ab|Versicherungsschutz beginnt[^.]{0,60}?am)\s*:?\s*` + D, "i"), flat);
  if (begin) facts.push(`شروع: ${begin}`);
  const end =
    first(new RegExp(String.raw`(?:Versicherungsablauf|Vertragsablauf|Vertragsende|Ablauf|endet am)\s*:?\s*` + D, "i"), flat) ??
    first(new RegExp(String.raw`zum\s+` + D + String.raw`\s+(?:endet|beendet)`, "i"), flat);
  if (end) facts.push(`پایان: ${end}`);
  const cancel = first(new RegExp(String.raw`(?:Kündigung|gekündigt|beendet)[^.]{0,80}?(?:zum|per|am)\s+` + D, "i"), flat);
  if (cancel && cancel !== end && /kündig/i.test(flat)) facts.push(`لغو از: ${cancel}`);
  const premium = first(new RegExp(String.raw`(?:Gesamtbeitrag|Jahresbeitrag|zu zahlender Beitrag|Beitrag|zu zahlen|Betrag)[^.€]{0,60}?` + AMOUNT, "i"), flat);
  if (premium) {
    const period = PERIOD.find(([re]) => re.test(flat))?.[1];
    facts.push(`مبلغ: ${premium} €${period ? ` (${period})` : ""}`);
  }
  const asks = [...new Set(ASKS.filter(([re]) => re.test(flat)).map(([, a]) => a))];

  const title = `${kind}${product ? ` – ${product}` : ""}${from ? ` از ${from}` : ""}`;
  const lines = [title, facts.join(" · "), asks.length ? `نیاز به اقدام: ${asks.join("، ")}` : null].filter(Boolean);
  return { summary: lines.join("\n"), asks };
}

// Only the contract's own start — not «gültig ab» (a renewal / change is valid from a date, the contract is older).
// Allianz prints «Versicherungsbeginn, Vertragsdauer  Kfz-Versicherung 01.01.2027» — a few words may sit in between.
const BEGIN_RE = new RegExp(String.raw`(?:Versicherungsbeginn|Vertragsbeginn|Beginn der Versicherung|Versicherungsschutz beginnt[^.]{0,60}?am)[^\d]{0,45}?` + D, "i");
const END_RE = new RegExp(String.raw`(?:Versicherungsablauf|Vertragsablauf|Vertragsende|Ablauf|endet am)\s*:?\s*` + D, "i");
const MONTHS = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];

/** «01.12.2026» / «1. Dezember 2026» → "2026-12-01" (null when it isn't a real date). */
export function germanDate(s: string | null | undefined): string | null {
  const m = /^(\d{1,2})\.\s?(\d{1,2}\.|[A-Za-zä]+)\s?(\d{2,4})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const month = m[2].endsWith(".") ? Number(m[2].slice(0, -1)) : MONTHS.indexOf(m[2].toLowerCase()) + 1;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const day = Number(m[1]);
  if (!month || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  const ymd = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return new Date(`${ymd}T12:00:00Z`).toISOString().startsWith(ymd) ? ymd : null;
}

/** The contract's start and end as printed in a policy («Versicherungsbeginn …», «Ablauf …»), as "YYYY-MM-DD". */
export function letterDates(text: string): { start: string | null; end: string | null } {
  const flat = text.replace(/\s+/g, " ");
  return { start: germanDate(first(BEGIN_RE, flat)), end: germanDate(first(END_RE, flat)) };
}

/**
 * Letters that need the operator (owner's boss 2026-12-04: non-payment, cancellation, … — Ms. Saadati may add more):
 * these get a follow-up task for the customer's owner by default; every other letter only when the person ticks it.
 */
export const IMPORTANT_KINDS = ["هشدار خطر لغو", "اخطار پرداخت", "تأیید لغو قرارداد", "لغو قرارداد", "خسارت"];
export function isImportant(summary: string | null | undefined): boolean {
  const s = summary ?? "";
  const kind = s.split("\n")[0] ?? "";
  return IMPORTANT_KINDS.some((k) => kind.startsWith(k)) || /نیاز به اقدام:.*(ارسال مدارک|پرداخت|امضا)/.test(s);
}

/** A policy (Versicherungsschein / Police and its re-issues): filed as «#Vertrag» + file only, no follow-up task. */
export const isPolicy = (summary: string | null | undefined) => /^(بیمه‌نامه|الحاقیه|صدور مجدد)/.test(summary?.split("\n")[0] ?? "");
