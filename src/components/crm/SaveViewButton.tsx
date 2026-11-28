"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "@phosphor-icons/react";
import { saveView } from "@/lib/crm/view-actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/** «ذخیره این نما»: names the list's current filters and saves them as the staff member's own view. */
export function SaveViewButton({ path }: { path: string }) {
  const { t } = useOpsI18n();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong px-3 py-1 text-xs font-medium text-secondary hover:border-purple-600 hover:text-purple-600"
      >
        <Plus size={11} weight="bold" aria-hidden />
        {t("ذخیره این نما")}
      </button>
    );
  return (
    <form action={async (fd) => (await saveView(fd), setOpen(false))} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="query" value={sp.toString()} />
      <input
        name="name"
        required
        autoFocus
        maxLength={60}
        placeholder={t("نام نما، مثلاً «بیمه دندان من»")}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="w-52 rounded-full border border-border-strong bg-white px-3 py-1 text-xs outline-none focus:border-purple-600"
      />
      <button type="submit" className="press rounded-full bg-purple-600 px-3 py-1 text-xs font-semibold text-white hover:bg-purple-900">
        {t("ذخیره")}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="px-1 text-xs text-secondary hover:text-purple-600">
        {t("انصراف")}
      </button>
    </form>
  );
}
