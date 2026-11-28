"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, CaretDown, FunnelSimple, MagnifyingGlass, SortAscending, SortDescending, X } from "@phosphor-icons/react";
import { columnValues } from "@/lib/crm/table-actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/**
 * A list column header with an Excel / Google Sheets style menu (owner 2026-11-28): sort A→Z / Z→A, tick the values
 * to show (searchable, with counts), or "contains" text; date columns get a from / to range. It only writes the URL
 * (lib/crm/table-query.ts reads it on the server), so the whole list is sorted and filtered, not just this page.
 */
const BLANK = "∅";
type Props = { table: string; col: string; label: string; kind?: "text" | "date"; className?: string };

export function ColumnHeader({ className = "", ...props }: Props) {
  const sp = useSearchParams();
  const sort = sp.get("s");
  const sorted = sort === props.col ? "ascending" : sort === `-${props.col}` ? "descending" : undefined;
  return (
    <th className={`px-4 py-3 text-start font-medium ${className}`} aria-sort={sorted}>
      <ColumnHeaderInline {...props} />
    </th>
  );
}

/** The label + menu button without the <th> (for a header cell that holds two sortable fields). */
export function ColumnHeaderInline({ table, col, label, kind = "text" }: Omit<Props, "className">) {
  const { t, dir } = useOpsI18n();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const open = !!anchor;
  const setOpen = (o: boolean) => !o && setAnchor(null);
  const [pending, start] = useTransition();

  const sort = sp.get("s");
  const sorted = sort === col ? "asc" : sort === `-${col}` ? "desc" : null;
  const filtered = sp.getAll(`v_${col}`).length > 0 || !!sp.get(`c_${col}`) || !!sp.get(`f_${col}`) || !!sp.get(`t_${col}`);

  const go = (patch: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(sp.toString());
    p.delete("page");
    patch(p);
    const qs = p.toString();
    setOpen(false);
    start(() => router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false }));
  };
  const clearCol = (p: URLSearchParams) => ["v_", "c_", "f_", "t_"].forEach((k) => p.delete(`${k}${col}`));

  return (
    <>
      <span className="inline-flex items-center gap-1">
        <span className={sorted || filtered ? "font-semibold text-purple-900" : ""}>{label}</span>
        <button
          type="button"
          onClick={(e) => {
            const el = e.currentTarget;
            setAnchor((a) => (a ? null : el));
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={t("مرتب‌سازی و فیلتر «{label}»", { label })}
          className={`inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded border px-0.5 transition-colors ${
            sorted || filtered ? "border-purple-600 bg-purple-600 text-white" : "border-border-strong bg-white text-secondary hover:border-purple-600 hover:text-purple-600"
          } ${pending ? "opacity-50" : ""}`}
        >
          {sorted === "asc" && <ArrowUp size={10} weight="bold" aria-hidden />}
          {sorted === "desc" && <ArrowDown size={10} weight="bold" aria-hidden />}
          {filtered ? <FunnelSimple size={11} weight="bold" aria-hidden /> : !sorted && <CaretDown size={10} weight="bold" aria-hidden />}
        </button>
      </span>
      {open && (
        <Menu anchor={anchor} dir={dir} onClose={() => setOpen(false)}>
          <div className="space-y-0.5 border-b border-border pb-2">
            <MenuButton active={sorted === "asc"} onClick={() => go((p) => p.set("s", col))}>
              <SortAscending size={16} aria-hidden />
              {kind === "date" ? t("قدیمی‌ترین اول") : t("مرتب‌سازی الف → ی / A → Z")}
            </MenuButton>
            <MenuButton active={sorted === "desc"} onClick={() => go((p) => p.set("s", `-${col}`))}>
              <SortDescending size={16} aria-hidden />
              {kind === "date" ? t("جدیدترین اول") : t("مرتب‌سازی ی → الف / Z → A")}
            </MenuButton>
            {sorted && (
              <MenuButton onClick={() => go((p) => p.delete("s"))}>
                <X size={16} aria-hidden />
                {t("حذف مرتب‌سازی")}
              </MenuButton>
            )}
          </div>
          {kind === "date" ? (
            <DateFilter sp={sp} col={col} onApply={(from, to) => go((p) => (clearCol(p), from && p.set(`f_${col}`, from), to && p.set(`t_${col}`, to)))} onClear={() => go(clearCol)} />
          ) : (
            <ValueFilter
              table={table}
              col={col}
              initial={sp.getAll(`v_${col}`)}
              initialText={sp.get(`c_${col}`) ?? ""}
              onApply={(values, text) => go((p) => (clearCol(p), values.forEach((v) => p.append(`v_${col}`, v)), !values.length && text && p.set(`c_${col}`, text)))}
              onClear={() => go(clearCol)}
            />
          )}
        </Menu>
      )}
    </>
  );
}

function Menu({ anchor, dir, onClose, children }: { anchor: HTMLElement | null; dir: "rtl" | "ltr"; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Placed under the button when it opens (the menu closes on scroll / resize, so this never goes stale).
  const [pos] = useState(() => {
    if (!anchor) return null;
    const r = anchor.getBoundingClientRect();
    const w = 288;
    const left = dir === "rtl" ? r.right - w : r.left;
    const below = window.innerHeight - r.bottom - 14;
    const above = r.top - 14;
    const up = below < 440 && above > below;
    return {
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      maxHeight: Math.max(160, up ? above : below),
      left: Math.max(8, Math.min(left, window.innerWidth - w - 8)),
    };
  });
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (onClose(), anchor?.focus());
    const away = (e: Event) => {
      if (!(e.target instanceof Node && box.current?.contains(e.target))) onClose();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away, true);
    };
  }, [anchor, onClose]);
  if (!pos) return null;
  return createPortal(
    <div
      ref={box}
      role="dialog"
      dir={dir}
      style={pos}
      className="fixed z-50 w-72 overflow-y-auto overscroll-contain rounded-xl border border-border bg-white p-2 text-start text-sm font-normal text-body shadow-[0_8px_30px_rgba(40,0,60,0.14)]"
    >
      {children}
    </div>,
    document.body,
  );
}

function MenuButton({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-tint ${active ? "font-semibold text-purple-900" : ""}`}>
      {children}
    </button>
  );
}

function ValueFilter({
  table,
  col,
  initial,
  initialText,
  onApply,
  onClear,
}: {
  table: string;
  col: string;
  initial: string[];
  initialText: string;
  onApply: (values: string[], text: string) => void;
  onClear: () => void;
}) {
  const { t, intl } = useOpsI18n();
  const [search, setSearch] = useState(initialText);
  const [values, setValues] = useState<{ v: string; n: number }[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set(initial));

  useEffect(() => {
    let live = true;
    const id = setTimeout(() => columnValues(table, col, search).then((v) => live && setValues(v)), search ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [table, col, search]);

  const allShown = !!values?.length && values.every((v) => picked.has(v.v));
  const toggle = (v: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });
  const toggleAll = () =>
    setPicked((p) => {
      const next = new Set(p);
      values?.forEach((v) => (allShown ? next.delete(v.v) : next.add(v.v)));
      return next;
    });

  return (
    <form
      className="pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        onApply([...picked], search.trim());
      }}
    >
      <label className="flex items-center gap-2 rounded-lg border border-border-strong px-2 py-1.5 focus-within:border-purple-600">
        <MagnifyingGlass size={14} className="shrink-0 text-secondary" aria-hidden />
        <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("جستجو در مقدارها…")} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-secondary" />
      </label>
      <div className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-border">
        {values === null ? (
          <p className="px-3 py-3 text-xs text-secondary">{t("در حال بارگذاری…")}</p>
        ) : values.length === 0 ? (
          <p className="px-3 py-3 text-xs text-secondary">{t("مقداری پیدا نشد.")}</p>
        ) : (
          <>
            <label className="flex cursor-pointer items-center gap-2 border-b border-border px-3 py-1.5 text-xs font-semibold hover:bg-tint/60">
              <input type="checkbox" checked={allShown} onChange={toggleAll} className="accent-purple-600" />
              {search ? t("انتخاب همه نتیجه‌ها") : t("انتخاب همه")}
            </label>
            {values.map((v) => (
              <label key={v.v} className="flex cursor-pointer items-center gap-2 px-3 py-1 text-xs hover:bg-tint/60">
                <input type="checkbox" checked={picked.has(v.v)} onChange={() => toggle(v.v)} className="accent-purple-600" />
                <bdi className="min-w-0 flex-1 truncate">{v.v === BLANK ? t("(خالی)") : v.v}</bdi>
                <span className="tabular-nums text-secondary">{v.n.toLocaleString(intl)}</span>
              </label>
            ))}
          </>
        )}
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-secondary">
        {picked.size ? t("{n} مقدار انتخاب شده", { n: picked.size.toLocaleString(intl) }) : t("بدون تیک: «اعمال» همه‌ی ردیف‌هایی را نشان می‌دهد که متن جستجو را دارند.")}
      </p>
      <Footer onClear={onClear} />
    </form>
  );
}

function DateFilter({ sp, col, onApply, onClear }: { sp: URLSearchParams; col: string; onApply: (from: string, to: string) => void; onClear: () => void }) {
  const { t } = useOpsI18n();
  const [from, setFrom] = useState(sp.get(`f_${col}`) ?? "");
  const [to, setTo] = useState(sp.get(`t_${col}`) ?? "");
  return (
    <form
      className="space-y-2 pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(from, to);
      }}
    >
      <label className="flex items-center justify-between gap-2 text-xs text-secondary">
        {t("از")}
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-border-strong px-2 py-1 text-sm text-body" />
      </label>
      <label className="flex items-center justify-between gap-2 text-xs text-secondary">
        {t("تا")}
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-border-strong px-2 py-1 text-sm text-body" />
      </label>
      <Footer onClear={onClear} />
    </form>
  );
}

function Footer({ onClear }: { onClear: () => void }) {
  const { t } = useOpsI18n();
  return (
    <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
      <button type="button" onClick={onClear} className="rounded-full px-3 py-1.5 text-xs font-medium text-secondary hover:text-purple-600">
        {t("پاک کردن فیلتر")}
      </button>
      <button type="submit" className="press rounded-full bg-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-900">
        {t("اعمال")}
      </button>
    </div>
  );
}

/** Active column filters as chips above a list, each removable, plus "clear all". */
export function ColumnFilterChips({ labels }: { labels: Record<string, string> }) {
  const { t } = useOpsI18n();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const active = Object.keys(labels).filter((c) => sp.getAll(`v_${c}`).length || sp.get(`c_${c}`) || sp.get(`f_${c}`) || sp.get(`t_${c}`));
  const sort = sp.get("s");
  const sortCol = sort?.replace(/^-/, "");
  if (!active.length && !(sortCol && labels[sortCol])) return null;
  const push = (patch: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(sp.toString());
    p.delete("page");
    patch(p);
    router.push(`${pathname}?${p.toString()}`, { scroll: false });
  };
  const drop = (c: string) => (p: URLSearchParams) => ["v_", "c_", "f_", "t_"].forEach((k) => p.delete(`${k}${c}`));
  const describe = (c: string) => {
    const v = sp.getAll(`v_${c}`);
    if (v.length) return v.length === 1 ? (v[0] === BLANK ? t("(خالی)") : v[0]) : t("{n} مقدار", { n: v.length });
    if (sp.get(`c_${c}`)) return t("شامل «{q}»", { q: sp.get(`c_${c}`) });
    return [sp.get(`f_${c}`), sp.get(`t_${c}`)].map((d) => d ?? "…").join(" → ");
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
      {sortCol && labels[sortCol] && (
        <Chip onRemove={() => push((p) => p.delete("s"))}>
          {sort!.startsWith("-") ? <ArrowDown size={11} aria-hidden /> : <ArrowUp size={11} aria-hidden />}
          {labels[sortCol]}
        </Chip>
      )}
      {active.map((c) => (
        <Chip key={c} onRemove={() => push(drop(c))}>
          <FunnelSimple size={11} aria-hidden />
          {labels[c]}: <bdi className="max-w-48 truncate">{describe(c)}</bdi>
        </Chip>
      ))}
      <button type="button" onClick={() => push((p) => (p.delete("s"), Object.keys(labels).forEach((c) => drop(c)(p))))} className="px-1 font-medium text-secondary hover:text-purple-600">
        {t("حذف همه فیلترهای ستون‌ها")}
      </button>
    </div>
  );
}

function Chip({ onRemove, children }: { onRemove: () => void; children: React.ReactNode }) {
  const { t } = useOpsI18n();
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-purple-600/30 bg-tint px-2.5 py-1 font-medium text-purple-900">
      {children}
      <button type="button" onClick={onRemove} aria-label={t("حذف")} className="ms-0.5 rounded-full p-0.5 hover:bg-white">
        <X size={10} weight="bold" aria-hidden />
      </button>
    </span>
  );
}
