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

/** Reason text when exactly one contract of the customer has the letter's insurer and kind (used by «ثبت بیمه‌نامه‌های تازه»). */
export const ONE_CONTRACT = "همان بیمه‌گر و همان نوع بیمه.";

/**
 * Every contract number in the old CRM with its customer — for letters whose name is not found (spelling «Sedighi» /
 * «Sediqi», a shortened surname, a company as policyholder, machine-made BiPRO letters; 16 of 26 such letters on
 * 2026-12-04 carried a known number). Placeholders (000000, XXXXXXX) and numbers shared by several customers are left out.
 */
let numCache: { at: number; rows: { n: string; contact: string }[] } | null = null;
async function contractNumbers() {
  if (numCache && Date.now() - numCache.at < 10 * 60_000) return numCache.rows;
  const raw = await prisma.$queryRaw<{ n: string; contact: string | null }[]>`
    SELECT data->>'new_shomareh' AS n, lower(data->>'_customerid_value') AS contact
    FROM crm_records WHERE entity = 'opportunity' AND "deletedAt" IS NULL AND coalesce(data->>'new_shomareh', '') <> ''`;
  const owners = new Map<string, Set<string>>();
  for (const r of raw) {
    const n = alnum(r.n);
    if (!r.contact || n.length < 7 || !/\d/.test(n) || /^(.)\1+$/.test(n) || /^0+$/.test(n.replace(/X/g, "0"))) continue;
    owners.set(n, (owners.get(n) ?? new Set()).add(r.contact));
  }
  const rows = [...owners].filter(([, c]) => c.size === 1).map(([n, c]) => ({ n, contact: [...c][0] }));
  numCache = { at: Date.now(), rows };
  return rows;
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
  const flat = alnum(r.text);

  // The name found nobody, or several people: a contract number in the letter that belongs to exactly one customer decides.
  const sureByName = scored.length === 1 || (scored.length > 1 && scored[0].score - scored[1].score >= 3);
  if (!sureByName) {
    // Only numbers printed next to a contract-number label: two CRM contracts carry an insurer's agent number
    // (019135-000, V90803001452) that appears in many unrelated letters.
    const printed = r.numbers.map((x) => alnum(x.slice(x.indexOf(":") + 1))).filter((n) => n.length >= 7);
    const owners = new Set((await contractNumbers()).filter((x) => printed.some((p) => p.includes(x.n))).map((x) => x.contact));
    const owner = owners.size === 1 ? (await contacts()).find((c) => c.id.toLowerCase() === [...owners][0]) : undefined;
    if (owner) {
      const list = await contractsOf(owner.id);
      const byNumber = list.filter((c) => alnum(c.number).length >= 7 && flat.includes(alnum(c.number)));
      return {
        customer: asCustomer(owner),
        candidates: scored.filter((s) => s.c.id !== owner.id).map((s) => asCustomer(s.c)),
        sure: true,
        contract: byNumber[0] ?? null,
        confidence: byNumber.length ? "number" : "customer",
        reason: "نام در CRM پیدا نشد یا چند نفر بودند؛ مشتری از روی شماره قرارداد در نامه پیدا شد.",
      };
    }
  }
  if (!scored.length) return { customer: null, candidates: [], sure: false, contract: null, confidence: "none", reason: "مشتری‌ای با نام این نامه در CRM پیدا نشد." };
  const sure = scored.length === 1 || scored[0].score - scored[1].score >= 3;
  const customer = asCustomer(scored[0].c);
  const candidates = scored.slice(1).map((s) => asCustomer(s.c));
  if (!sure) return { customer, candidates, sure, contract: null, confidence: "none", reason: "چند مشتری با نام‌های مشابه — یک نفر باید انتخاب کند." };

  const list = await contractsOf(customer.id);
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
      reason: cands.length === 1 ? ONE_CONTRACT : `همان بیمه‌گر و نوع بیمه (${cands.length} قرارداد؛ جدیدترینِ باز انتخاب شد).`,
    };
  return { customer, candidates, sure, contract: null, confidence: "customer", reason: "مشتری روشن است؛ قرارداد مناسبی پیدا نشد — روی خود مشتری ثبت می‌شود." };
}

/**
 * Matching from the AI reading (owner 2026-12-09, the method used by hand for the Dokumente batches): a contract whose
 * number is printed in the letter, else a contract with the letter's registration plate; among several, open before
 * closed and the newest year in the contract name («… 2027» before «… 2026»). All of them must belong to one customer.
 * Otherwise the name / postcode match above, fed with the name Claude read.
 */
type Opp = { id: string; n: string; plate: string; contact: string; name: string; state: number };
let oppCache: { at: number; rows: Opp[] } | null = null;
async function opportunities(): Promise<Opp[]> {
  if (oppCache && Date.now() - oppCache.at < 10 * 60_000) return oppCache.rows;
  const raw = await prisma.$queryRaw<{ id: string; n: string | null; plate: string | null; contact: string | null; name: string | null; state: number | null }[]>`
    SELECT "crmId" AS id, data->>'new_shomareh' AS n, data->>'new_pelak' AS plate, lower(data->>'_customerid_value') AS contact,
           data->>'name' AS name, state FROM crm_records WHERE entity = 'opportunity' AND "deletedAt" IS NULL`;
  const rows = raw
    .filter((r) => r.contact)
    .map((r) => ({ id: r.id, n: alnum(r.n), plate: alnum(r.plate), contact: r.contact!, name: r.name ?? "", state: r.state ?? 0 }));
  oppCache = { at: Date.now(), rows };
  return rows;
}
// Agent / placeholder numbers that appear in many unrelated letters.
const BAD_NUMBERS = new Set(["019135000", "V90803001452", "11104668"]);
const year = (s: string) => Math.max(0, ...[...s.matchAll(/20[2-3]\d/g)].map((m) => Number(m[0])));

export async function matchAi(ai: { contractNumbers: string[]; plates: string[]; customerName: string | null; postcode: string | null }, text: string, reading: Reading): Promise<Match> {
  const nums = ai.contractNumbers.map(alnum).filter((n) => n.length >= 7 && /\d/.test(n) && !BAD_NUMBERS.has(n));
  const plates = ai.plates.map(alnum).filter((p) => p.length >= 4);
  const all = await opportunities();
  // Also the digits alone without leading zeros: ERGO prints «KR074520887», the CRM holds «KR 74520887-600042497».
  const core = (s: string) => (s.match(/\d+/g) ?? []).map((d) => d.replace(/^0+/, "")).sort((x, y) => y.length - x.length)[0] ?? "";
  const sameNum = (a: string, b: string) =>
    a === b || (Math.min(a.length, b.length) >= 8 && (a.includes(b) || b.includes(a))) || (core(a).length >= 8 && b.replace(/\D/g, "").includes(core(a)));
  const byNum = all.filter((o) => o.n.length >= 7 && !BAD_NUMBERS.has(o.n) && !/^(.)\1+$/.test(o.n) && nums.some((n) => sameNum(n, o.n)));
  const byPlate = byNum.length ? [] : all.filter((o) => o.plate && plates.includes(o.plate));
  let hits = byNum.length ? byNum : byPlate;
  const open = hits.filter((o) => o.state === 0);
  if (open.length) hits = open;
  const owners = new Set(hits.map((o) => o.contact));
  if (hits.length && owners.size === 1) {
    const best = [...hits].sort((a, b) => year(b.name) - year(a.name))[0];
    const owner = (await contacts()).find((c) => c.id.toLowerCase() === best.contact);
    const contract = owner ? (await contractsOf(owner.id)).find((c) => c.id.toLowerCase() === best.id.toLowerCase()) : undefined;
    if (owner && contract)
      return {
        customer: { id: owner.id, name: owner.full || `${owner.first} ${owner.last}`, no: owner.no || null },
        candidates: [],
        sure: true,
        contract,
        confidence: "number",
        reason: byNum.length ? "شماره قرارداد نامه در CRM پیدا شد." : "پلاک خودروی نامه در CRM پیدا شد.",
      };
  }
  const m = await matchLetter({ ...reading, text, addressee: ai.customerName ?? reading.addressee, numbers: [...reading.numbers, ...ai.contractNumbers.map((n) => `Vertragsnummer: ${n}`)] });
  if (owners.size > 1 && m.confidence === "number") return m;
  if (owners.size > 1) return { ...m, sure: false, reason: "شماره یا پلاک نامه به چند مشتری در CRM می‌خورد — یک نفر باید انتخاب کند." };
  return m;
}
