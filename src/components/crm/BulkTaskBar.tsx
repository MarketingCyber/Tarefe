"use client";

import { useActionState, useEffect, useState } from "react";
import { bulkCrmActivities, type BulkWriteResult } from "@/lib/crm/crm-write-actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/**
 * Several old-CRM tasks at once on /ops/tasks (operators 2026-12-11): the rows' tick boxes belong to this form
 * (form="bulk-tasks"), the bar appears once one is ticked — assign to a colleague, move to a day, done, cancel.
 */
export const BULK_FORM = "bulk-tasks";
const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${BULK_FORM}"][name="ids"]`)];

export function SelectAllTasks() {
  const { t } = useOpsI18n();
  const [all, setAll] = useState(false);
  useEffect(() => {
    const sync = () => {
      const b = boxes();
      setAll(b.length > 0 && b.every((x) => x.checked));
    };
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  return (
    <input
      type="checkbox"
      aria-label={t("انتخاب همه کارهای این صفحه")}
      checked={all}
      onChange={(e) => {
        for (const b of boxes()) b.checked = e.target.checked;
        document.dispatchEvent(new Event("change"));
      }}
      className="size-4 accent-purple-600"
    />
  );
}

export function BulkTaskBar({ users, returnPath, dry }: { users: { id: string; name: string }[]; returnPath: string; dry?: boolean }) {
  const { t } = useOpsI18n();
  const [state, action, pending] = useActionState<BulkWriteResult, FormData>(bulkCrmActivities, null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const sync = () => setCount(boxes().filter((b) => b.checked).length);
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  // After a run the list reloads; tick boxes of tasks that are gone or changed start empty again.
  useEffect(() => {
    if (state && state.done > 0) {
      for (const b of boxes()) b.checked = false;
      document.dispatchEvent(new Event("change"));
    }
  }, [state]);

  const button = "press rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
  return (
    <form
      id={BULK_FORM}
      action={action}
      onSubmit={(e) => {
        const op = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        if ((op === "cancel" || op === "done") && !window.confirm(op === "cancel" ? t("{n} کار در CRM قدیم «لغوشده» شوند؟", { n: String(count) }) : t("{n} کار در CRM قدیم «انجام‌شده» شوند؟", { n: String(count) })))
          e.preventDefault();
      }}
      className={`sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-purple-600 bg-white p-3 shadow-lg ${count || pending || state ? "" : "hidden"}`}
    >
      <input type="hidden" name="returnPath" value={returnPath} />
      <span className="text-sm font-bold text-purple-900">{t("{n} کار انتخاب شده", { n: String(count) })}</span>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <select name="userId" aria-label={t("همکار")} defaultValue="" className="rounded-full border border-border-strong bg-white px-3 py-1.5 text-xs text-purple-900">
        <option value="">{t("همکار…")}</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </select>
      <button type="submit" name="op" value="assign" disabled={pending || !count} className={`${button} bg-purple-600 text-white hover:bg-purple-900`}>
        {t("واگذاری")}
      </button>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <input type="date" name="date" aria-label={t("تاریخ جدید")} className="rounded-full border border-border-strong bg-white px-3 py-1 text-xs text-purple-900" />
      <button type="submit" name="op" value="due" disabled={pending || !count} className={`${button} bg-purple-600 text-white hover:bg-purple-900`}>
        {t("تغییر موعد")}
      </button>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <button type="submit" name="op" value="done" disabled={pending || !count} className={`${button} border border-border-strong text-purple-900 hover:border-purple-600`}>
        {t("انجام شد")}
      </button>
      <button type="submit" name="op" value="cancel" disabled={pending || !count} className={`${button} border border-border-strong text-secondary hover:border-danger hover:text-danger`}>
        {t("لغو")}
      </button>
      {pending && <span className="text-xs text-secondary">{t("در حال ثبت در CRM قدیم…")}</span>}
      {state && !pending && (
        <span role="status" className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>
          {state.message}
          {state.ok && dry ? ` ${t("(آزمایشی — ارسال نشد)")}` : ""}
        </span>
      )}
    </form>
  );
}
