import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Excel-style column menus on the CRM lists (owner 2026-11-28): sort and filter every column, on the WHOLE list in the
 * database (not just the 50 rows on screen). The state lives in the URL so links, back button and paging keep it:
 *   s=<col> | s=-<col>        sort ascending / descending
 *   v_<col>=a&v_<col>=b       only these values (Excel's checklist); "∅" = empty
 *   c_<col>=text              value contains text
 *   f_<col>=YYYY-MM-DD, t_<col>=YYYY-MM-DD   date range (inclusive)
 * Column expressions are fixed SQL written here (never from the URL); every user value is a bound parameter.
 */

const F = "@OData.Community.Display.V1.FormattedValue";
/** The text a column shows: the lookup / option-set display text, else the raw value. */
const txt = (name: string) => `COALESCE(r.data->>'_${name}_value${F}', r.data->>'${name}${F}', r.data->>'${name}')`;
const date = (name: string) => `NULLIF(r.data->>'${name}', '')`;

export type ColKind = "text" | "date";
type Col = { expr: string; kind: ColKind };
type TableSpec = { entity: string | string[]; cols: Record<string, Col> };
const T = (expr: string): Col => ({ expr, kind: "text" });
const D = (name: string): Col => ({ expr: date(name), kind: "date" });

export const TABLES = {
  customers: {
    entity: "contact",
    cols: {
      name: T(txt("fullname")),
      no: T(txt("new_customernumber")),
      email: T(txt("emailaddress1")),
      phone: T(`COALESCE(NULLIF(r.data->>'mobilephone', ''), r.data->>'telephone1')`),
      city: T(txt("new_stadt")),
      owner: T(txt("ownerid")),
      created: D("createdon"),
    },
  },
  contracts: {
    entity: "opportunity",
    cols: {
      name: T(txt("name")),
      category: T(txt("new_category")),
      provider: T(txt("parentaccountid")),
      customer: T(txt("customerid")),
      step: T(txt("new_step")),
      status: T(txt("statuscode")),
      stepStatus: T(`NULLIF(concat_ws(' · ', ${txt("new_step")}, ${txt("statuscode")}), '')`),
      start: D("new_startdate"),
      end: D("new_dateend"),
      due: D("new_datelaqve"),
      created: D("createdon"),
      closed: D("actualclosedate"),
      number: T(txt("new_shomareh")),
      owner: T(txt("ownerid")),
    },
  },
  tickets: {
    entity: "incident",
    cols: {
      title: T(txt("title")),
      customer: T(txt("customerid")),
      contract: T(`COALESCE(${txt("new_opportunity")}, ${txt("new_category")})`),
      status: T(`COALESCE(${txt("new_status")}, ${txt("statuscode")})`),
      followup: D("new_follow_up_again"),
      owner: T(txt("ownerid")),
      created: D("createdon"),
    },
  },
  leads: {
    entity: "lead",
    cols: {
      name: T(txt("fullname")),
      topic: T(`NULLIF(concat_ws(' · ', ${txt("subject")}, ${txt("new_type")}), '')`),
      phone: T(`COALESCE(NULLIF(r.data->>'mobilephone', ''), r.data->>'emailaddress1')`),
      source: T(txt("leadsourcecode")),
      result: T(
        `CASE WHEN r.data->>'_qualifyingopportunityid_value' IS NOT NULL THEN ${txt("qualifyingopportunityid")} WHEN r.data->>'statecode' = '2' THEN ${txt("statuscode")} ELSE ${txt("new_status")} END`,
      ),
      owner: T(txt("ownerid")),
      created: D("createdon"),
    },
  },
  tasks: {
    entity: ["task", "phonecall", "appointment"],
    cols: {
      due: { expr: `(r."dueAt" AT TIME ZONE 'UTC')`, kind: "date" },
      subject: T(txt("subject")),
      about: T(txt("regardingobjectid")),
      owner: T(txt("ownerid")),
    },
  },
} satisfies Record<string, TableSpec>;
const entities = (spec: TableSpec) => (Array.isArray(spec.entity) ? spec.entity : [spec.entity]);
export type TableId = keyof typeof TABLES;

export const BLANK = "∅";
type Search = Record<string, string | string[] | undefined>;
type Filter = { col: string; values?: string[]; contains?: string; from?: string; to?: string };
export type TableState = { table: TableId; sort: { col: string; desc: boolean } | null; filters: Filter[]; params: [string, string][] };

const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);
const isDate = (v: string | undefined) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Reads this table's column state from the page's search params (unknown columns are ignored). */
export function readTable(table: TableId, sp: Search): TableState {
  const cols: Record<string, Col> = TABLES[table].cols;
  const params: [string, string][] = [];
  const s = list(sp.s)[0];
  const sortCol = s?.replace(/^-/, "");
  const sort = sortCol && cols[sortCol] ? { col: sortCol, desc: s!.startsWith("-") } : null;
  if (sort) params.push(["s", s!]);
  const filters: Filter[] = [];
  for (const col of Object.keys(cols)) {
    const values = list(sp[`v_${col}`]).slice(0, 500);
    const contains = list(sp[`c_${col}`])[0]?.trim();
    const from = list(sp[`f_${col}`])[0];
    const to = list(sp[`t_${col}`])[0];
    const f: Filter = { col };
    if (values.length) (f.values = values), values.forEach((v) => params.push([`v_${col}`, v]));
    if (contains) (f.contains = contains), params.push([`c_${col}`, contains]);
    if (isDate(from)) (f.from = from), params.push([`f_${col}`, from!]);
    if (isDate(to)) (f.to = to), params.push([`t_${col}`, to!]);
    if (f.values || f.contains || f.from || f.to) filters.push(f);
  }
  return { table, sort, filters, params };
}

const escLike = (s: string) => s.replace(/[%_\\]/g, "\\$&");

function filterSql(table: TableId, f: Filter): Prisma.Sql {
  const col: Col = (TABLES[table].cols as Record<string, Col>)[f.col];
  const e = Prisma.raw(col.expr);
  const parts: Prisma.Sql[] = [];
  if (f.values) {
    const vals = f.values.filter((v) => v !== BLANK);
    const or: Prisma.Sql[] = [];
    if (vals.length) or.push(Prisma.sql`${e} = ANY(${vals}::text[])`);
    if (f.values.includes(BLANK)) or.push(Prisma.sql`COALESCE(${e}, '') = ''`);
    parts.push(Prisma.sql`(${Prisma.join(or, " OR ")})`);
  }
  if (f.contains) parts.push(Prisma.sql`${e} ILIKE ${`%${escLike(f.contains)}%`}`);
  // Dates by the Berlin calendar day (Dynamics stores a Berlin midnight as 22:00 / 23:00 UTC the day before).
  const day = Prisma.sql`((${e})::timestamptz AT TIME ZONE 'Europe/Berlin')::date`;
  if (f.from) parts.push(Prisma.sql`${day} >= ${f.from}::date`);
  if (f.to) parts.push(Prisma.sql`${day} <= ${f.to}::date`);
  return Prisma.join(parts, " AND ");
}

type Base = {
  /** The page's own filters as a Prisma where (owner, state, …); applied through the matching ids. */
  where?: Prisma.CrmRecordWhereInput;
  /** Or as SQL over `r` (e.g. the customer search). */
  sql?: Prisma.Sql;
  /** The page's usual order when no column is sorted. */
  order?: Prisma.Sql;
};
export type ListRow = { entity: string; crmId: string; data: Record<string, unknown>; dueAt: Date | null; state: number | null };

/** One page of an old-CRM list with the page's filters plus the column filters / sort; `total` = all matches. */
export async function crmList(ts: TableState, base: Base, page: number, size: number): Promise<{ rows: ListRow[]; total: number }> {
  const spec: TableSpec = TABLES[ts.table];
  const conds: Prisma.Sql[] = [Prisma.sql`r.entity = ANY(${entities(spec)}::text[])`, Prisma.sql`r."deletedAt" IS NULL`];
  if (base.where) {
    const ids = (await prisma.crmRecord.findMany({ where: { entity: { in: entities(spec) }, ...base.where, deletedAt: null }, select: { crmId: true } })).map((r) => r.crmId);
    if (!ids.length) return { rows: [], total: 0 };
    conds.push(Prisma.sql`r."crmId" = ANY(${ids}::text[])`);
  }
  if (base.sql) conds.push(base.sql);
  for (const f of ts.filters) conds.push(filterSql(ts.table, f));
  const order = ts.sort
    ? Prisma.sql`${Prisma.raw(spec.cols[ts.sort.col].expr)} ${Prisma.raw(ts.sort.desc ? "DESC" : "ASC")} NULLS LAST, r."crmId"`
    : (base.order ?? Prisma.sql`r."crmModifiedAt" DESC NULLS LAST`);
  const found = await prisma.$queryRaw<{ crmId: string; total: bigint }[]>`
    SELECT r."crmId", count(*) OVER () AS total FROM crm_records r
    WHERE ${Prisma.join(conds, " AND ")}
    ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`;
  const total = Number(found[0]?.total ?? (page > 1 ? await countOnly(conds) : 0));
  if (!found.length) return { rows: [], total };
  const rows = await prisma.crmRecord.findMany({
    where: { entity: { in: entities(spec) }, crmId: { in: found.map((f) => f.crmId) } },
    select: { entity: true, crmId: true, data: true, dueAt: true, state: true },
  });
  const byId = new Map(rows.map((r) => [r.crmId, r]));
  return { rows: found.map((f) => byId.get(f.crmId)).filter((r) => !!r) as ListRow[], total };
}

async function countOnly(conds: Prisma.Sql[]) {
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM crm_records r WHERE ${Prisma.join(conds, " AND ")}`;
  return n;
}

/** The distinct values of a column (for the checklist), most frequent first, optionally only those containing `search`. */
export async function columnValuesFor(table: TableId, col: string, search: string, current?: Search): Promise<{ v: string; n: number }[]> {
  const spec: TableSpec = TABLES[table];
  const c = spec.cols[col];
  if (!c || c.kind !== "text") return [];
  const e = Prisma.raw(c.expr);
  const s = search.trim();
  // Counts follow the other columns' filters, as in Excel (e.g. "registered today" → contracts per colleague today).
  const others = current ? readTable(table, current).filters.filter((f) => f.col !== col) : [];
  const extra = others.map((f) => Prisma.sql`AND ${filterSql(table, f)}`);
  const rows = await prisma.$queryRaw<{ v: string | null; n: bigint }[]>`
    SELECT ${e} AS v, count(*) AS n FROM crm_records r
    WHERE r.entity = ANY(${entities(spec)}::text[]) AND r."deletedAt" IS NULL ${s ? Prisma.sql`AND ${e} ILIKE ${`%${escLike(s)}%`}` : Prisma.empty}
    ${extra.length ? Prisma.join(extra, " ") : Prisma.empty}
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 300`;
  return rows.map((r) => ({ v: r.v && r.v.trim() ? r.v : BLANK, n: Number(r.n) }));
}

/** Search params for a link that keeps this table's column state (paging, the page's own filter chips). */
export function withTable(ts: TableState | null, params: URLSearchParams) {
  for (const [k, v] of ts?.params ?? []) params.append(k, v);
  return params;
}

/**
 * The same column menus for a list that is already loaded in full on the server (site contracts, reports, team …):
 * filters and sorts the rows here, and gives each column its checklist values. `ns` prefixes the URL keys when a page
 * has several such tables (e.g. "k1." → `k1.s`, `k1.v_owner`).
 */
export type MemCol<R> = { get: (r: R) => string | number | Date | boolean | null | undefined; kind?: "text" | "date" | "number" };
type MemVal = string | number | Date | boolean | null | undefined;
const berlinDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const asText = (v: MemVal) => (v === null || v === undefined || v === "" ? BLANK : v instanceof Date ? berlinDay(v) : String(v).trim() || BLANK);

export function memoryTable<R>(sp: Search, cols: Record<string, MemCol<R>>, rows: R[], ns = "") {
  const get = (k: string) => list(sp[`${ns}${k}`]);
  const s = get("s")[0];
  const sortCol = s?.replace(/^-/, "");
  const sort = sortCol && cols[sortCol] ? { col: sortCol, desc: s!.startsWith("-") } : null;
  const params: [string, string][] = sort ? [[`${ns}s`, s!]] : [];

  // Checklist values (text / number columns) from all rows, most frequent first.
  const values: Record<string, { v: string; n: number }[]> = {};
  for (const [c, col] of Object.entries(cols)) {
    if (col.kind === "date") continue;
    const counts = new Map<string, number>();
    for (const r of rows) {
      const v = asText(col.get(r));
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    values[c] = [...counts].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v));
  }

  let out = rows;
  let filtered = false;
  for (const [c, col] of Object.entries(cols)) {
    const vals = get(`v_${c}`);
    const contains = get(`c_${c}`)[0]?.trim().toLowerCase();
    const from = get(`f_${c}`)[0];
    const to = get(`t_${c}`)[0];
    if (vals.length) {
      const set = new Set(vals);
      out = out.filter((r) => set.has(asText(col.get(r))));
      vals.forEach((v) => params.push([`${ns}v_${c}`, v]));
    }
    if (contains) {
      out = out.filter((r) => asText(col.get(r)).toLowerCase().includes(contains));
      params.push([`${ns}c_${c}`, contains]);
    }
    if (col.kind === "date" && (isDate(from) || isDate(to))) {
      out = out.filter((r) => {
        const v = col.get(r);
        const d = v instanceof Date ? berlinDay(v) : typeof v === "string" && v ? berlinDay(new Date(v)) : null;
        return !!d && (!isDate(from) || d >= from!) && (!isDate(to) || d <= to!);
      });
      if (isDate(from)) params.push([`${ns}f_${c}`, from!]);
      if (isDate(to)) params.push([`${ns}t_${c}`, to!]);
    }
    filtered ||= !!(vals.length || contains || isDate(from) || isDate(to));
  }

  if (sort) {
    const col = cols[sort.col];
    const key = (r: R): number | string | null => {
      const v = col.get(r);
      if (v === null || v === undefined || v === "") return null;
      if (v instanceof Date) return v.getTime();
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? 1 : 0;
      return col.kind === "date" ? Date.parse(v) : String(v);
    };
    const dir = sort.desc ? -1 : 1;
    out = [...out].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // empty last either way
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fa")) * dir;
    });
  }
  return { rows: out, values, params, filtered, sorted: !!sort, total: out.length };
}

/** Customers with / without an open contract (old CRM's "active customers" / "deactivated" views). */
export function customerStateSql(state: string | undefined): Prisma.Sql | undefined {
  const open = Prisma.sql`EXISTS (SELECT 1 FROM crm_records o WHERE o.entity = 'opportunity' AND o."deletedAt" IS NULL AND o.state = 0 AND o.refs @> ARRAY[lower(r."crmId")])`;
  if (state === "active") return open;
  if (state === "inactive") return Prisma.sql`NOT ${open}`;
  return undefined;
}
