import Link from "next/link";
import { MixedLine } from "@/components/shared/MixedText";
import { Panel } from "@/components/crm/Panel";
import { prisma } from "@/lib/db";
import { fieldValue, plainText } from "@/lib/dynamics/view";
import type { FormTab } from "@/lib/dynamics/sync";
import { getOpsI18n } from "@/lib/ops-i18n/server";

/**
 * An old-CRM record laid out like its Dynamics form (owner 2026-11-28: same names as the old CRM, more on one laptop
 * screen): the form's own sections, field order and labels, only filled fields, sections packed into 1–3 newspaper columns (2 fields per row inside a section; long text spans the row, clamped to 4 lines, HTML from Dynamics shown as plain text). Dates in
 * the staff member's format, amounts in euro (Dynamics' own display text shows rial), yes/no fields only when "yes".
 * `skip`: fields already shown in the page header. `sections`: only these section labels (default: all).
 */
type Meta = { type: string; hidden: boolean };

// The old CRM's points system and its gold / silver levels are retired (owner 2026-11-14, again 2026-11-28): never shown.
const RETIRED = new Set(["new_point_desc", "new_star", "new_total_point", "new_total_point_rollup", "new_total_point_rollup_date", "new_total_point_rollup_state", "new_customer_type", "new_opp_point"]);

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
  const skipSet = new Set([...skip, ...RETIRED]);

  const show = (name: string): { text: string; href?: string } | null => {
    const m = meta.get(name);
    const type = m?.type ?? "String";
    const raw = data[name];
    if (type === "Boolean") return raw === true ? { text: t("بله") } : null;
    if (type === "Money") return typeof raw === "number" && raw !== 0 ? { text: `${raw.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` } : null;
    if (type === "DateTime" && typeof raw === "string" && raw) {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return null;
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw) || /T00:00:00(Z)?$/.test(raw) || /T2[23]:00:00(Z)?$/.test(raw);
      return { text: dateOnly ? d.toLocaleDateString(intl, { calendar: "gregory", timeZone: "Europe/Berlin" }) : d.toLocaleString(intl, { calendar: "gregory", dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) };
    }
    const v = fieldValue(data, name, type);
    if (!v) return null;
    const plain = plainText(v.text);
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
  // Hierarchy (owner feedback 2026-11-28, "everything cramped, sections not distinguishable"): the old CRM's sections
  // are separate blocks with a purple-marked heading and a hairline, fields in two columns with room between them,
  // label small and grey above a larger, darker value. Wide pages flow the blocks into 2–3 columns.
  return (
    <Panel title={title ?? t("اطلاعات CRM قدیم")} bodyClassName="@container px-4 py-4">
      <div className="gap-x-8 @xl:columns-2 @4xl:columns-3 [column-rule:1px_solid_var(--color-border)]">
        {blocks.map((b, i) => (
          <div key={`${b.label}-${i}`} className="mb-6 break-inside-avoid last:mb-0">
            {b.label && (
              <h3 className="mb-3 flex items-center gap-2 border-b border-border pb-1.5 text-[13px] font-bold text-purple-900">
                <span className="h-3.5 w-1 shrink-0 rounded-full bg-purple-600" aria-hidden />
                {tn(b.label)}
              </h3>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {b.rows.map((r) => (
                <div key={r.name} className={`min-w-0 ${r.value!.text.length > 40 ? "col-span-2" : ""}`}>
                  <dt className="truncate text-xs text-secondary" title={r.label}>
                    {tn(r.label)}
                  </dt>
                  <dd
                    className={`mt-0.5 text-sm font-semibold text-body break-words ${r.value!.text.length > 60 ? "line-clamp-4 whitespace-pre-line font-medium" : ""}`}
                    title={r.value!.text.length > 60 ? r.value!.text : undefined}
                    dir={r.value!.text.length > 60 && !r.value!.href ? "auto" : undefined}
                  >
                    {r.value!.href ? (
                      <Link href={r.value!.href} className="text-purple-600 hover:underline">
                        <bdi>{r.value!.text}</bdi>
                      </Link>
                    ) : r.value!.text.length > 60 ? (
                      <MixedLine text={r.value!.text} />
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
    </Panel>
  );
}
