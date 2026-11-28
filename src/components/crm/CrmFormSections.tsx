import Link from "next/link";
import { prisma } from "@/lib/db";
import { fieldValue } from "@/lib/dynamics/view";
import type { FormTab } from "@/lib/dynamics/sync";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * An old-CRM record laid out like its Dynamics form (owner 2026-11-28: same names as the old CRM, more on one laptop
 * screen): the form's own sections, field order and labels, only filled fields, sections packed into 1–3 newspaper columns (2 fields per row inside a section; long text spans the row, clamped to 4 lines, HTML from Dynamics shown as plain text). Dates in
 * the staff member's format, amounts in euro (Dynamics' own display text shows rial), yes/no fields only when "yes".
 * `skip`: fields already shown in the page header. `sections`: only these section labels (default: all).
 */
type Meta = { type: string; hidden: boolean };

export async function CrmFormSections({
  entity,
  data,
  skip = [],
  sections,
  title,
}: {
  entity: string;
  data: Record<string, unknown>;
  skip?: string[];
  sections?: string[];
  title?: string;
}) {
  const { t, tn, intl } = await getOpsI18n();
  const [form, fields] = await Promise.all([
    prisma.crmForm.findUnique({ where: { entity }, select: { layout: true } }),
    prisma.crmField.findMany({ where: { entity }, select: { name: true, type: true, hidden: true } }),
  ]);
  const meta = new Map<string, Meta>(fields.map((f) => [f.name, { type: f.type, hidden: f.hidden }]));
  const skipSet = new Set(skip);

  const show = (name: string): { text: string; href?: string } | null => {
    const m = meta.get(name);
    const type = m?.type ?? "String";
    const raw = data[name];
    if (type === "Boolean") return raw === true ? { text: t("بله") } : null;
    if (type === "Money") return typeof raw === "number" && raw !== 0 ? { text: `${raw.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` } : null;
    if (type === "DateTime" && typeof raw === "string" && raw) {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return null;
      const dateOnly = /T00:00:00(Z)?$/.test(raw) || /T2[23]:00:00(Z)?$/.test(raw);
      return { text: dateOnly ? d.toLocaleDateString(intl, { calendar: "gregory", timeZone: "Europe/Berlin" }) : d.toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) };
    }
    const v = fieldValue(data, name, type);
    if (!v) return null;
    const plain = /<[a-z][\s\S]*>/i.test(v.text)
      ? v.text
          .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/&nbsp;/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/\n{2,}/g, "\n")
          .trim()
      : v.text;
    if (!plain) return null;
    const text = type === "Picklist" || type === "State" || type === "Status" ? (tn(plain) ?? plain) : plain;
    const href = v.link ? (v.link.entity === "contact" ? `/ops/customers/${v.link.id}` : v.link.entity === "opportunity" ? `/ops/contracts/${v.link.id}` : v.link.entity === "incident" ? `/ops/tickets/${v.link.id}` : v.link.entity === "lead" ? `/ops/leads/${v.link.id}` : `/ops/old-crm/${v.link.entity}/${v.link.id}`) : undefined;
    return { text, href };
  };

  const tabs = ((form?.layout ?? []) as FormTab[]).filter((tab) => !tab.hidden);
  const seen = new Set<string>();
  const blocks = tabs
    .flatMap((tab) => tab.sections.filter((s) => !s.hidden).map((s) => ({ label: s.label && s.label !== "Section" ? s.label : tab.label, fields: s.fields })))
    .filter((s) => !sections || sections.includes(s.label))
    .map((s) => ({
      label: s.label,
      rows: s.fields
        .filter((f) => !f.hidden && !meta.get(f.name)?.hidden && !skipSet.has(f.name) && !seen.has(f.name))
        .map((f) => {
          seen.add(f.name);
          return { name: f.name, label: f.label || f.name, value: show(f.name) };
        })
        .filter((r) => r.value),
    }))
    .filter((s) => s.rows.length);

  if (!blocks.length) return null;
  return (
    <section className="@container rounded-2xl border border-border bg-white p-4">
      {title && <h2 className="mb-2 text-sm font-bold text-purple-900">{title}</h2>}
      <div className="gap-x-6 @xl:columns-2 @4xl:columns-3">
        {blocks.map((b, i) => (
          <div key={`${b.label}-${i}`} className="mb-3 break-inside-avoid">
            {b.label && <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-secondary">{tn(b.label)}</h3>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {b.rows.map((r) => (
                <div key={r.name} className={`min-w-0 ${r.value!.text.length > 40 ? "col-span-2" : ""}`}>
                  <dt className="truncate text-[11px] text-secondary" title={r.label}>
                    {tn(r.label)}
                  </dt>
                  <dd className={`text-sm font-medium text-body break-words ${r.value!.text.length > 60 ? "line-clamp-4 whitespace-pre-line" : ""}`} title={r.value!.text.length > 60 ? r.value!.text : undefined}>
                    {r.value!.href ? (
                      <Link href={r.value!.href} className="text-purple-900 hover:text-purple-600 hover:underline">
                        <bdi>{r.value!.text}</bdi>
                      </Link>
                    ) : (
                      <bdi>{r.value!.text}</bdi>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
