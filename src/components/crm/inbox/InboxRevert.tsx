"use client";

import { useActionState } from "react";
import { revertInbox, fileAllSure, fileNewPolicies, aiReadWaiting, type InboxResult } from "@/lib/crm/doc-inbox/actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/** «برگرداندن» of a filing — asks first, then removes the inbox's note from the old CRM. */
export function InboxRevert({ id }: { id: string }) {
  const { t } = useOpsI18n();
  const [state, action, pending] = useActionState<InboxResult, FormData>(revertInbox, null);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(t("این ثبت برگردانده شود؟ یادداشت از CRM قدیم برداشته می‌شود و مدرک دوباره در فهرست می‌آید."))) e.preventDefault();
      }}
      className="inline-flex flex-col items-end gap-1"
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="press rounded-full border border-danger/40 px-3 py-1 text-xs font-medium text-danger hover:bg-danger-bg disabled:opacity-50">
        {pending ? t("در حال برگرداندن…") : t("برگرداندن")}
      </button>
      {state && <span className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</span>}
    </form>
  );
}

/** «ثبت همه مطمئن‌ها» — files every waiting document matched by its contract number, after a confirm. */
export function InboxFileAllSure({ count }: { count: number }) {
  const { t, intl } = useOpsI18n();
  const [state, action, pending] = useActionState<InboxResult, FormData>(async () => fileAllSure(), null);
  if (!count) return null;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(t("{n} مدرکی که شماره قراردادشان در نامه پیدا شد ثبت شوند؟", { n: count.toLocaleString(intl) }))) e.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <button type="submit" disabled={pending} className="press rounded-full bg-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-900 disabled:opacity-50">
        {pending ? t("در حال ثبت…") : t("ثبت همه مطمئن‌ها ({n})", { n: count.toLocaleString(intl) })}
      </button>
      {state && <span className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</span>}
    </form>
  );
}

/** «ثبت بیمه‌نامه‌های تازه» — new policies whose single matching contract has no number yet; asks first. */
export function InboxFileNewPolicies({ count }: { count: number }) {
  const { t, intl } = useOpsI18n();
  const [state, action, pending] = useActionState<InboxResult, FormData>(async () => fileNewPolicies(), null);
  if (!count) return null;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(t("{n} بیمه‌نامه تازه ثبت شوند؟ مشتری قطعی است، فقط یک قرارداد با همان بیمه‌گر و نوع بیمه دارد و شماره آن قرارداد در CRM خالی است؛ شماره نامه در قرارداد نوشته می‌شود. هر ثبت قابل برگرداندن است.", { n: count.toLocaleString(intl) }))) e.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <button type="submit" disabled={pending} className="press rounded-full bg-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-900 disabled:opacity-50">
        {pending ? t("در حال ثبت…") : t("ثبت بیمه‌نامه‌های تازه ({n})", { n: count.toLocaleString(intl) })}
      </button>
      {state && <span className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</span>}
    </form>
  );
}

/** «خواندن دوباره با هوش مصنوعی» — Claude reads every waiting letter again (summary, kind, customer), after a confirm. */
export function InboxAiReread({ count }: { count: number }) {
  const { t, intl } = useOpsI18n();
  const [state, action, pending] = useActionState<InboxResult, FormData>(async () => aiReadWaiting(), null);
  if (!count) return null;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(t("{n} نامه در انتظار دوباره با هوش مصنوعی خوانده شوند؟ خلاصه و پیشنهاد مشتری از نو ساخته می‌شود.", { n: count.toLocaleString(intl) }))) e.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <button type="submit" disabled={pending} className="press rounded-full border border-purple-600 px-4 py-1.5 text-xs font-semibold text-purple-600 hover:bg-tint disabled:opacity-50">
        {pending ? t("در حال شروع…") : t("خواندن دوباره با هوش مصنوعی ({n})", { n: count.toLocaleString(intl) })}
      </button>
      {state && <span className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</span>}
    </form>
  );
}
