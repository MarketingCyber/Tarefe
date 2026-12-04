"use client";

import { useActionState, useEffect, useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { fileInbox, inboxContracts, inboxPolicyPreview, searchInboxCustomers, type InboxResult, type ProposedChange } from "@/lib/crm/doc-inbox/actions";
import type { ContractRow } from "@/lib/crm/doc-inbox/match";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/**
 * Where an inbox document goes: the suggested customer and contract (changeable — search any customer, pick any of
 * their contracts or "only on the customer"), «نمایش به مشتری», and «ثبت». Nothing is filed without this click.
 */
type Person = { id: string; name: string; no: string | null; plz?: string | null };
const dmy = (ymd: string) => ymd.split("-").reverse().join(".");

export function InboxAssign({
  id,
  customer,
  candidates,
  contractId,
  contracts: initial,
  visible,
  followUp,
  outgoing,
  policy,
  dry,
}: {
  id: string;
  customer: Person | null;
  candidates: Person[];
  contractId: string | null;
  contracts: ContractRow[];
  visible: boolean;
  followUp: boolean;
  outgoing: boolean;
  policy: boolean;
  dry: boolean;
}) {
  const { t, intl } = useOpsI18n();
  const [state, action, pending] = useActionState<InboxResult, FormData>(fileInbox, null);
  const [person, setPerson] = useState<Person | null>(customer);
  const [contracts, setContracts] = useState<ContractRow[]>(initial);
  const [contract, setContract] = useState<string>(contractId ?? "");
  const [searching, setSearching] = useState(!customer);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Person[]>([]);
  // Policy on a contract: what filing changes on that contract (boss 2026-12-04) — each change can be unticked.
  const [changes, setChanges] = useState<ProposedChange[]>([]);
  useEffect(() => {
    if (!policy || !contract) {
      setChanges([]);
      return;
    }
    let live = true;
    inboxPolicyPreview(id, contract).then((r) => live && setChanges(r));
    return () => {
      live = false;
    };
  }, [id, policy, contract]);

  useEffect(() => {
    if (!searching || q.trim().length < 2) return;
    let live = true;
    const tm = setTimeout(() => searchInboxCustomers(q).then((r) => live && setHits(r)), 250);
    return () => {
      live = false;
      clearTimeout(tm);
    };
  }, [q, searching]);

  async function choose(p: Person) {
    setPerson(p);
    setSearching(false);
    setHits([]);
    setQ("");
    setContract("");
    setContracts(await inboxContracts(p.id));
  }

  const STATE = [t("باز"), t("موفق"), t("ناموفق")];
  return (
    <form action={action} className="space-y-2.5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="customerId" value={person?.id ?? ""} />
      <input type="hidden" name="contractId" value={contract} />
      <div>
        <p className="text-xs text-secondary">{t("مشتری")}</p>
        {person && !searching ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
            <a href={`/ops/customers/${person.id}`} target="_blank" rel="noreferrer" className="font-semibold text-purple-900 hover:underline">
              <bdi>{person.name}</bdi>
            </a>
            {person.no && <span className="text-xs text-secondary">#{person.no}</span>}
            <button type="button" onClick={() => setSearching(true)} className="text-xs font-medium text-purple-600 hover:underline">
              {t("تغییر")}
            </button>
          </p>
        ) : (
          <div className="relative mt-1">
            <label className="flex items-center gap-2 rounded-lg border border-border-strong bg-white px-2 py-1.5 focus-within:border-purple-600">
              <MagnifyingGlass size={14} className="text-secondary" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("نام، شماره مشتری، ایمیل یا تلفن…")} className="min-w-0 flex-1 bg-transparent text-sm outline-none" autoFocus={!!customer} />
            </label>
            {hits.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-border bg-white shadow-lg">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => void choose(h)} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start text-sm hover:bg-tint">
                      <bdi>{h.name}</bdi>
                      <span className="text-xs text-secondary">{[h.no && `#${h.no}`, h.plz].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {candidates.length > 0 && (
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-secondary">
            {t("یا:")}
            {candidates.map((c) => (
              <button key={c.id} type="button" onClick={() => void choose(c)} className="rounded-full border border-border-strong px-2 py-0.5 hover:border-purple-600">
                <bdi>{c.name}</bdi>
              </button>
            ))}
          </p>
        )}
      </div>

      {person && (
        <label className="block">
          <span className="text-xs text-secondary">{t("قرارداد")}</span>
          <select value={contract} onChange={(e) => setContract(e.target.value)} className="mt-0.5 w-full rounded-lg border border-border-strong bg-white px-2 py-1.5 text-sm">
            <option value="">{t("فقط روی خود مشتری (بدون قرارداد)")}</option>
            {contracts.map((c) => (
              <option key={c.id} value={c.id}>
                {[c.name, c.number, c.company, STATE[c.state] ?? "", c.created ? new Date(c.created).toLocaleDateString(intl, { calendar: "gregory" }) : ""].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
      )}

      {changes.length > 0 && (
        <fieldset className="rounded-lg border border-border bg-tint/40 px-2.5 py-2">
          <legend className="px-1 text-xs font-semibold text-purple-900">{t("تغییر در قرارداد هنگام ثبت")}</legend>
          <input type="hidden" name="changesShown" value="1" />
          {changes.map((c) => (
            <label key={c.key} className="flex items-start gap-1.5 py-0.5 text-xs text-body">
              <input type="checkbox" name="change" value={c.key} defaultChecked={c.checked} className="mt-0.5 accent-purple-600" />
              <span>
                {c.key === "police" ? t("پلیسه دانلود شد: بله") : (
                  <>
                    {t(c.key === "number" ? "شماره قرارداد" : c.key === "start" ? "تاریخ شروع" : "تاریخ اتمام")}:{" "}
                    <span className="font-latin text-secondary">{c.key === "number" ? (c.old ?? t("خالی")) : c.old ? dmy(c.old) : t("خالی")}</span>
                    {" ← "}
                    <span className="font-latin font-semibold">{c.key === "number" ? c.value : dmy(c.value)}</span>
                    {!c.checked && <span className="ms-1 text-warning">{t("(فاصله زیاد — بررسی کنید)")}</span>}
                  </>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-1.5 text-xs text-body">
            <input type="checkbox" name="visible" defaultChecked={visible} className="accent-purple-600" />
            {t("نمایش به مشتری در اپ و پنل")}
          </label>
          <label className="flex items-center gap-1.5 text-xs text-body">
            <input type="checkbox" name="followUp" defaultChecked={followUp && !outgoing && !policy} disabled={policy} className="accent-purple-600" />
            {policy ? t("بیمه‌نامه: بدون تسک پیگیری") : outgoing ? t("تسک پیگیری (این نامه از خود تعرفه است)") : t("تسک پیگیری برای مسئول مشتری (فردا)")}
          </label>
        </div>
        <button type="submit" disabled={!person || pending} className="press rounded-full bg-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-900 disabled:opacity-50">
          {pending ? t("در حال ثبت…") : dry ? t("ثبت (آزمایشی)") : t("ثبت در CRM")}
        </button>
      </div>
      {state && <p className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>{state.message}</p>}
    </form>
  );
}
