/**
 * Reading an incoming document (document inbox, 2026-11-29): the text of a PDF (most insurer letters carry a text
 * layer — 241 of the first 242), then what a person would look for first: the addressee, the letter type from its
 * heading, the insurer, the letter's date and the numbers printed next to «Vertragsnummer» and similar labels.
 * No OCR yet: photos and scans without a text layer come back with empty text and are left for a person.
 */
export type Reading = {
  text: string;
  addressee: string | null;
  plz: string | null;
  docType: string | null;
  insurer: string | null;
  docDate: string | null;
  numbers: string[];
};

export async function pdfText(data: Buffer): Promise<string> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join("\n") : text).slice(0, 200_000);
}

// Letter types, judged from the top of the letter (policies mention «Kündigung» in their terms), most specific first.
const TYPES: [string, RegExp][] = [
  ["Kündigungsbestätigung", /kündigungsbestätigung|bestätigen wir (die|ihre) kündigung|kündigung.{0,40}bestätig/i],
  ["Versicherungsschein / Police", /versicherungsschein|police\b|nachtrag/i],
  ["Beitragsanpassung", /beitragsanpassung|beitragserhöhung|neuer beitrag/i],
  ["Versicherungskarte", /versicherungskarte|grüne karte|\bivk\b/i],
  ["Mahnung", /mahnung|zahlungserinnerung/i],
  ["Kündigung", /\bkündigung\b/i],
  ["Rechnung / Beitragsrechnung", /beitragsrechnung|rechnung\b/i],
  ["SEPA-Mandat", /sepa-lastschriftmandat|sepa mandat|lastschriftmandat/i],
  ["eVB / Versicherungsbestätigung", /\bevb\b|versicherungsbestätigung/i],
  ["Schaden", /schaden(nummer|meldung|fall|anzeige)/i],
];

// Companies seen in Tarefe's contracts; the first one named in the letter is taken as the sender.
export const INSURERS = [
  "Allianz", "AXA", "HUK-COBURG", "HUK24", "BavariaDirekt", "DEVK", "R+V", "ERGO", "Generali", "Gothaer", "HDI", "VHV",
  "Barmenia", "SIGNAL IDUNA", "Signal Iduna", "Württembergische", "WGV", "Verti", "DA Direkt", "CosmosDirekt", "LVM",
  "Provinzial", "Helvetia", "ARAG", "ROLAND", "Die Haftpflichtkasse", "Haftpflichtkasse", "AdmiralDirekt", "Hallesche",
  "Debeka", "DKV", "Continentale", "Concordia", "Zurich", "Nürnberger", "NÜRNBERGER", "Alte Leipziger", "Janitos",
  "Ammerländer", "Interlloyd", "Rhion", "Domcura", "Adam Riese", "Baloise", "Itzehoer", "Kravag", "KRAVAG", "EUROPA",
  "Mecklenburgische", "HanseMerkur", "Hanse Merkur", "uniVersa", "Volkswohl Bund", "SV SparkassenVersicherung", "VGH",
  "Getsafe", "Neodigital", "Waldenburger", "Stuttgarter", "IDEAL", "Canada Life", "Swiss Life", "LV 1871", "AUXILIA",
  "ADAC", "Vodafone", "Telekom", "Telefónica", "O2", "1&1", "freenet", "EnBW", "E.ON", "Vattenfall", "LichtBlick", "Yello",
  "EWE", "MAINGAU",
];

const NUMBER_LABEL =
  /(Versicherungsschein-?\s?Nummer|Versicherungsscheinnummer|Versicherungsschein-?Nr\.?|Vertragsnummer|Vertrags-?Nr\.?|Versicherungsnummer|Versicherungs-?Nr\.?|Polic?en-?Nr\.?|Kundennummer|Policennummer|Kunden-?Nr\.?)\s*:?\s*([A-Z0-9][A-Z0-9 .\-\/]{4,24})/gi;
const DATE =
  /(\d{1,2}\.\s?(?:\d{1,2}\.|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s?\d{4})/;

export function readLetter(text: string): Reading {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s{3,}.*/, "").trim());
  const flat = text.replace(/\s+/g, " ");
  let addressee: string | null = null;
  let plz: string | null = null;
  for (let i = 0; i < lines.length && !addressee; i++) {
    const m = /^(Herrn|Herr|Frau|Eheleute|Familie)\b\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const cand = (m[2] || lines[i + 1] || "").trim();
    if (!cand || /\d{5}/.test(cand) || cand.length > 60) continue;
    addressee = cand;
    for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
      const p = /^(\d{5})\s+\S/.exec(lines[j]);
      if (p) {
        plz = p[1];
        break;
      }
    }
  }
  if (!addressee) {
    const s = /Sehr geehrte[r]? (Herr|Frau) ([A-ZÄÖÜ][\wäöüß\-]+(?: [A-ZÄÖÜ][\wäöüß\-]+)?)/.exec(flat);
    if (s) addressee = `${s[1]} ${s[2]}`;
  }
  if (!addressee) {
    // Fonds Finanz cover pages / application forms: «Versicherungsnehmer/ in Vorname: Jamal … Name: Barizi» (2026-12-04).
    const v = /Vorname:\s*([A-ZÄÖÜ][\wäöüß\-]+(?: [A-ZÄÖÜ][\wäöüß\-]+)?)[\s\S]{0,80}?\bName:\s*([A-ZÄÖÜ][\wäöüß\-]+(?: [A-ZÄÖÜ][\wäöüß\-]+)?)/.exec(text);
    if (v) addressee = `${v[1]} ${v[2]}`;
  }
  const head = text.slice(0, 2500).replace(/\s+/g, " ");
  const docType = TYPES.find(([, re]) => re.test(head))?.[0] ?? TYPES.find(([, re]) => re.test(flat))?.[0] ?? null;
  // The company named first (the sender's letterhead), not the first in our list: EUROPA letters name Continentale's address too.
  const insurer = INSURERS.map((n) => ({ n, at: flat.indexOf(n) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)[0]?.n ?? null;
  const numbers = [...new Set([...flat.matchAll(NUMBER_LABEL)].map((m) => `${m[1]}: ${cleanNumber(m[2])}`).filter((x) => !x.endsWith(": ")))].slice(0, 6);
  return { text, addressee, plz, docType, insurer, docDate: DATE.exec(flat)?.[1] ?? null, numbers };
}

/** Lower-case, umlauts spelled out, accents and punctuation removed — for comparing names and words. */
export const norm = (s: string | null | undefined) =>
  (s || "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export const alnum = (s: string | null | undefined) => (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A printed contract number without the words that follow it ("AK - 6389420996 Beitrag A" → "AK - 6389420996"). */
function cleanNumber(raw: string): string {
  const kept: string[] = [];
  for (const tok of raw.trim().split(/\s+/)) {
    if (!/^[A-Z0-9.\-\/]+$/.test(tok)) break; // a word with lower-case letters ends the number
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(tok)) break; // a date after the number
    if (!/\d/.test(tok) && tok.length > 3) break; // an upper-case word, not a prefix like "AK" / "PN3"
    kept.push(tok);
  }
  while (kept.length && !/\d/.test(kept[kept.length - 1])) kept.pop();
  return kept.join(" ");
}
