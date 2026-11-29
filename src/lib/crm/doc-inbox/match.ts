import "server-only";
import { prisma } from "@/lib/db";
import { alnum, norm, type Reading } from "@/lib/crm/doc-inbox/read";

/**
 * Who a letter belongs to (document inbox): the same method that filed the first 211 letters on 2026-11-29.
 *  1. Customer: every old-CRM customer whose first and last name appear together in the letter (either order), then
 *     postcode, street and e-mail to tell people with the same name apart; the addressee's name decides between a
 *     couple at one address. Tarefe's own staff in e-mail signatures don't count.
 *  2. Contract of that customer: the contract number printed in the letter, else the same insurer and the same kind
 *     of insurance (newest open contract first), else none — the letter then goes on the customer.
 * Confidence: number (contract number found) · product (insurer + product) · customer (customer only) · none.
 */
type Contact = { id: string; first: string; last: string; full: string; plz: string; street: string; email: string; no: string };
export type ContractRow = { id: string; name: string; number: string | null; company: string | null; category: string | null; state: number; created: string };
export type Match = {
  customer: { id: string; name: string; no: string | null } | null;
  candidates: { id: string; name: string; no: string | null }[];
  sure: boolean;
  contract: ContractRow | null;
  confidence: "number" | "product" | "customer" | "none";
  reason: string;
};

const F = "@OData.Community.Display.V1.FormattedValue";
const STAFF_NAMES = new Set(["hamid eshaghi"]); // appear in Tarefe's own e-mail signatures

let cache: { at: number; contacts: Contact[] } | null = null;
async function contacts(): Promise<Contact[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.contacts;
  const rows = await prisma.$queryRaw<{ id: string; first: string | null; last: string | null; full: string | null; plz: string | null; street: string | null; email: string | null; no: string | null }[]>`
    SELECT "crmId" AS id, data->>'firstname' AS first, data->>'lastname' AS last, data->>'fullname' AS full, data->>'new_plz' AS plz,
           data->>'new_strasse' AS street, data->>'emailaddress1' AS email, data->>'new_customernumber' AS no
    FROM crm_records WHERE entity = 'contact' AND "deletedAt" IS NULL`;
  const list = rows.map((r) => ({ id: r.id, first: norm(r.first), last: norm(r.last), full: r.full ?? "", plz: (r.plz ?? "").trim(), street: norm(r.street), email: (r.email ?? "").toLowerCase(), no: r.no ?? "" }));
  cache = { at: Date.now(), contacts: list };
  return list;
}

/** The old-CRM contracts of a customer (for the suggestion and for the person choosing another one). */
export async function contractsOf(contactId: string): Promise<ContractRow[]> {
  const rows = await prisma.crmRecord.findMany({
    where: { entity: "opportunity", deletedAt: null, refs: { has: contactId.toLowerCase() } },
    select: { crmId: true, data: true, state: true },
  });
  return rows
    .map((r) => {
      const d = r.data as Record<string, unknown>;
      return {
        id: r.crmId,
        name: String(d.name ?? "قرارداد"),
        number: typeof d.new_shomareh === "string" && d.new_shomareh.trim() ? d.new_shomareh.trim() : null,
        company: (d[`_parentaccountid_value${F}`] as string | undefined) ?? null,
        category: (d[`_new_category_value${F}`] as string | undefined) ?? null,
        state: r.state ?? 0,
        created: String(d.createdon ?? ""),
      };
    })
    .sort((a, b) => a.state - b.state || b.created.localeCompare(a.created));
}

// Product words in a letter → words in the contract's name / category.
const PRODUCTS: [RegExp, RegExp][] = [
  [/kfz|kraftfahrt|fahrzeug|kennzeichen/i, /kfz|auto|pkw|vw|bmw|mercedes|audi|opel|toyota|ford|skoda|seat|renault|peugeot|hyundai|kia|fiat|nissan|mazda|citroen|dacia|volvo|tesla|chevrolet|daewoo|lancia|jeep|chrysler|wohnmobil|motorrad|anh[aä]nger|\d{4}$/i],
  [/rechtsschutz/i, /rechtsschutz|recht/i],
  [/hausrat/i, /hausrat/i],
  [/haftpflicht/i, /haftpflicht/i],
  [/wohngeb[aä]ude|geb[aä]udeversicherung/i, /geb[aä]ude/i],
  [/zahn/i, /zahn/i],
  [/krankenversicherung|krankenzusatz/i, /kranken|pkv|gkv|zahn|station/i],
  [/unfall/i, /unfall/i],
  [/berufsunf[aä]higkeit/i, /berufsunf|\bbu\b/i],
  [/lebensversicherung|rentenversicherung|altersvorsorge/i, /leben|rente/i],
  [/strom/i, /strom/i],
  [/erdgas|\bgas\b/i, /gas/i],
  [/internet|dsl|glasfaser/i, /internet|dsl/i],
  [/mobilfunk|handy|sim-karte/i, /sim|handy|mobil/i],
  [/tierhalter|hundehalter/i, /tier|hund/i],
];

export async function matchLetter(r: Reading): Promise<Match> {
  const text = ` ${norm(r.text)} `;
  const plzs = new Set([...r.text.matchAll(/\b(\d{5})\b/g)].map((m) => m[1]));
  const lowerText = r.text.toLowerCase();
  const addressee = norm(r.addressee).replace(/^(herrn|herr|frau|eheleute|familie) /, "");
  const tokens = addressee.split(" ").filter((t) => t.length > 1);
  const scored = (await contacts())
    .map((c) => {
      let score = 0;
      if (c.first.length >= 3 && c.last.length >= 3 && (text.includes(` ${c.first} ${c.last} `) || text.includes(` ${c.last} ${c.first} `))) score += 8;
      else {
        const own = new Set(`${c.first} ${c.last}`.split(" "));
        const shared = tokens.filter((t) => own.has(t)).length;
        if (!shared) return null;
        score += shared * 3;
      }
      if (c.plz && plzs.has(c.plz)) score += 4;
      const street = c.street.split(" ")[0];
      if (street && street.length > 4 && text.includes(` ${street} `)) score += 2;
      if (c.email && lowerText.includes(c.email)) score += 5;
      const full = norm(c.full);
      if (addressee && full && (addressee.endsWith(full) || full.endsWith(addressee))) score += 3;
      if (STAFF_NAMES.has(full) && /tarefe/i.test(r.text) && addressee !== full) score -= 10;
      return score >= 6 ? { c, score } : null;
    })
    .filter((x): x is { c: Contact; score: number } => !!x)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const asCustomer = (c: Contact) => ({ id: c.id, name: c.full || `${c.first} ${c.last}`, no: c.no || null });
  if (!scored.length) return { customer: null, candidates: [], sure: false, contract: null, confidence: "none", reason: "مشتری‌ای با نام این نامه در CRM پیدا نشد." };
  const sure = scored.length === 1 || scored[0].score - scored[1].score >= 3;
  const customer = asCustomer(scored[0].c);
  const candidates = scored.slice(1).map((s) => asCustomer(s.c));
  if (!sure) return { customer, candidates, sure, contract: null, confidence: "none", reason: "چند مشتری با نام‌های مشابه — یک نفر باید انتخاب کند." };

  const list = await contractsOf(customer.id);
  const flat = alnum(r.text);
  const byNumber = list.filter((c) => alnum(c.number).length >= 5 && flat.includes(alnum(c.number)));
  if (byNumber.length) return { customer, candidates, sure, contract: byNumber[0], confidence: "number", reason: "شماره قرارداد در نامه آمده است." };

  // Insurer: the letter's sender, or any company of this customer's contracts named in the letter.
  const companies = list.map((c) => norm(c.company).split(" ")[0]).filter((w) => w && w.length >= 3);
  const named = [norm(r.insurer).split(" ")[0], ...companies.filter((w) => text.includes(` ${w} `))].filter(Boolean);
  const product = PRODUCTS.find(([re]) => re.test(r.text));
  const cands = list.filter((c) => named.some((w) => norm(`${c.company} ${c.name}`).includes(w)) && (!product || product[1].test(`${c.name} ${c.category ?? ""}`)));
  if (cands.length)
    return {
      customer,
      candidates,
      sure,
      contract: cands[0],
      confidence: "product",
      reason: cands.length === 1 ? "همان بیمه‌گر و همان نوع بیمه." : `همان بیمه‌گر و نوع بیمه (${cands.length} قرارداد؛ جدیدترینِ باز انتخاب شد).`,
    };
  return { customer, candidates, sure, contract: null, confidence: "customer", reason: "مشتری روشن است؛ قرارداد مناسبی پیدا نشد — روی خود مشتری ثبت می‌شود." };
}
