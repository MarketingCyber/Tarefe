import Link from "next/link";
import { X } from "@phosphor-icons/react/dist/ssr";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteView } from "@/lib/crm/view-actions";
import { getOpsI18n } from "@/lib/ops-i18n/server";
import { SaveViewButton } from "@/components/crm/SaveViewButton";

/**
 * Views of a CRM list, like the old CRM's view picker (sales team 2026-11-28): ready-made ones for everyone (e.g.
 * active customers, open contracts, contracts registered today) and each staff member's own saved filters.
 * A view is just a query string, so it carries the column menus, the page's filters and the sort.
 */
export type Preset = { name: string; query: string };
type Search = Record<string, string | string[] | undefined>;

const norm = (q: string) => {
  const p = new URLSearchParams(q);
  p.delete("page");
  return [...p].map(([k, v]) => `${k}=${v}`).sort().join("&");
};
const fromSearch = (sp: Search) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) p.append(k, x);
  return p.toString();
};

export async function SavedViews({ path, presets, sp }: { path: string; presets: Preset[]; sp: Search }) {
  const { t } = await getOpsI18n();
  const session = await auth();
  const mine = session?.user?.id ? await prisma.savedView.findMany({ where: { userId: session.user.id, path }, orderBy: { createdAt: "asc" } }) : [];
  const current = norm(fromSearch(sp));
  const chip = (active: boolean) =>
    `inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? "border-purple-600 bg-purple-600 text-white" : "border-border-strong bg-white text-purple-900 hover:border-purple-600"}`;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5">
      <span className="me-1 text-xs font-semibold text-secondary">{t("نماها:")}</span>
      {presets.map((p) => (
        <Link key={p.name} href={`${path}${p.query ? `?${p.query}` : ""}`} scroll={false} className={chip(norm(p.query) === current)}>
          {p.name}
        </Link>
      ))}
      {mine.map((v) => {
        const active = norm(v.query) === current;
        return (
          <span key={v.id} className={chip(active)}>
            <Link href={`${path}${v.query ? `?${v.query}` : ""}`} scroll={false}>
              {v.name}
            </Link>
            <form action={deleteView} className="contents">
              <input type="hidden" name="id" value={v.id} />
              <button type="submit" aria-label={t("حذف نمای «{name}»", { name: v.name })} className={`ms-0.5 rounded-full p-0.5 ${active ? "hover:bg-white/20" : "hover:bg-tint"}`}>
                <X size={10} weight="bold" aria-hidden />
              </button>
            </form>
          </span>
        );
      })}
      <SaveViewButton path={path} />
    </div>
  );
}
