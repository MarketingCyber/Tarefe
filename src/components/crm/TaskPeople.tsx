"use client";

import { useActionState } from "react";
import { X } from "@phosphor-icons/react";
import { assignCrmRecord, shareCrmActivity, unshareCrmActivity, type WriteResult } from "@/lib/crm/crm-write-actions";
import { reassignTask, shareTask, unshareTask } from "@/lib/task-actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

type Person = { id: string; name: string };

/**
 * «واگذاری / اشتراک» on a task row (2026-11-28, owner): hand the task over to a colleague completely, or share it with
 * colleagues who should see and work on it too (the owner stays responsible). Old-CRM activities go to Dynamics
 * (assign, GrantAccess / RevokeAccess); new-CRM tasks change here. Folded by default so the list stays compact.
 */
export function TaskPeople(
  props:
    | { kind: "crm"; entity: string; id: string; owner: Person | null; shared: Person[]; users: Person[]; returnPath: string; dry?: boolean }
    | { kind: "site"; id: string; owner: Person | null; shared: Person[]; users: Person[]; returnPath: string },
) {
  const { t } = useOpsI18n();
  const { owner, shared, users } = props;
  const others = users.filter((u) => u.id !== owner?.id && !shared.some((s) => s.id === u.id));
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1 text-xs [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-body">
          <bdi>{owner?.name ?? "—"}</bdi>
        </span>
        {shared.length > 0 && (
          <span className="rounded-full bg-tint px-1.5 py-0.5 text-[11px] text-secondary" title={shared.map((s) => s.name).join("، ")}>
            +{shared.length}
          </span>
        )}
        <span className="text-[11px] font-medium text-purple-600 group-open:hidden">{t("واگذاری / اشتراک")}</span>
      </summary>
      <div className="mt-2 space-y-2 rounded-lg border border-border bg-white p-2">
        {props.kind === "crm" ? <CrmForms {...props} others={others} /> : <SiteForms {...props} others={others} />}
        {shared.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {shared.map((s) =>
              props.kind === "crm" ? (
                <CrmShareChip key={s.id} person={s} entity={props.entity} id={props.id} returnPath={props.returnPath} />
              ) : (
                <li key={s.id}>
                  <form action={unshareTask} className="inline-flex items-center gap-1 rounded-full bg-tint px-2 py-0.5 text-[11px] text-body">
                    <input type="hidden" name="taskId" value={props.id} />
                    <input type="hidden" name="userId" value={s.id} />
                    <input type="hidden" name="returnPath" value={props.returnPath} />
                    <bdi>{s.name}</bdi>
                    <button type="submit" aria-label={t("برداشتن اشتراک با {name}", { name: s.name })} className="text-secondary hover:text-danger">
                      <X size={10} weight="bold" />
                    </button>
                  </form>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </details>
  );
}

const select = "min-w-0 flex-1 rounded-md border border-border-strong bg-white px-2 py-1 text-xs text-purple-900";
const button = "press shrink-0 rounded-md border border-border-strong px-2 py-1 text-[11px] font-semibold text-purple-900 hover:border-purple-600 disabled:opacity-50";

function CrmForms({ entity, id, users, others, returnPath, dry }: { entity: string; id: string; users: Person[]; others: Person[]; returnPath: string; dry?: boolean }) {
  const { t } = useOpsI18n();
  const [assigned, assign, assigning] = useActionState<WriteResult, FormData>(assignCrmRecord, null);
  const [sharedState, share, sharing] = useActionState<WriteResult, FormData>(shareCrmActivity, null);
  const hidden = (
    <>
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="returnPath" value={returnPath} />
    </>
  );
  return (
    <>
      <form action={assign} className="flex items-center gap-1">
        {hidden}
        <select name="userId" required defaultValue="" aria-label={t("واگذاری به")} className={select}>
          <option value="">{t("واگذاری به…")}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={assigning} className={button}>
          {t("واگذار")}
        </button>
      </form>
      <form action={share} className="flex items-center gap-1">
        {hidden}
        <select name="userId" required defaultValue="" aria-label={t("اشتراک با")} className={select}>
          <option value="">{t("اشتراک با…")}</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={sharing} className={button}>
          {t("اشتراک")}
        </button>
      </form>
      {[assigned, sharedState].map((s, i) =>
        s ? (
          <p key={i} role="status" className={`text-[11px] ${s.ok ? "text-success" : "text-danger"}`}>
            {s.message}
            {s.ok && dry ? ` ${t("(آزمایشی — ارسال نشد)")}` : ""}
          </p>
        ) : null,
      )}
    </>
  );
}

function CrmShareChip({ person, entity, id, returnPath }: { person: Person; entity: string; id: string; returnPath: string }) {
  const { t } = useOpsI18n();
  const [state, action, pending] = useActionState<WriteResult, FormData>(unshareCrmActivity, null);
  return (
    <li>
      <form action={action} className="inline-flex items-center gap-1 rounded-full bg-tint px-2 py-0.5 text-[11px] text-body">
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="userId" value={person.id} />
        <input type="hidden" name="returnPath" value={returnPath} />
        <bdi>{person.name}</bdi>
        <button type="submit" disabled={pending} aria-label={t("برداشتن اشتراک با {name}", { name: person.name })} className="text-secondary hover:text-danger">
          <X size={10} weight="bold" />
        </button>
        {state && !state.ok && <span className="text-danger">{state.message}</span>}
      </form>
    </li>
  );
}

function SiteForms({ id, users, others, returnPath }: { id: string; users: Person[]; others: Person[]; returnPath: string }) {
  const { t } = useOpsI18n();
  return (
    <>
      <form action={reassignTask} className="flex items-center gap-1">
        <input type="hidden" name="taskId" value={id} />
        <input type="hidden" name="returnPath" value={returnPath} />
        <select name="userId" required defaultValue="" aria-label={t("واگذاری به")} className={select}>
          <option value="">{t("واگذاری به…")}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" className={button}>
          {t("واگذار")}
        </button>
      </form>
      <form action={shareTask} className="flex items-center gap-1">
        <input type="hidden" name="taskId" value={id} />
        <input type="hidden" name="returnPath" value={returnPath} />
        <select name="userId" required defaultValue="" aria-label={t("اشتراک با")} className={select}>
          <option value="">{t("اشتراک با…")}</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" className={button}>
          {t("اشتراک")}
        </button>
      </form>
    </>
  );
}

/**
 * «اشتراک» on a lead / customer / contract / ticket (2026-12-11, owner: «as in the old Dynamics»): Dynamics' own
 * sharing (GrantAccess), which also shares the record's calls, appointments (and a customer's tickets) by its own rules.
 * Shows who it is shared with; × takes a share back.
 */
export function RecordShare({ entity, id, users, shared, ownerId, returnPath, dry }: { entity: string; id: string; users: Person[]; shared: Person[]; ownerId: string | null; returnPath: string; dry?: boolean }) {
  const { t } = useOpsI18n();
  const [state, share, sharing] = useActionState<WriteResult, FormData>(shareCrmActivity, null);
  const others = users.filter((u) => u.id !== ownerId && !shared.some((s) => s.id === u.id));
  return (
    <div className="space-y-2">
      <form action={share} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="returnPath" value={returnPath} />
        <select name="userId" required defaultValue="" aria-label={t("اشتراک با")} className="min-w-0 flex-1 rounded-lg border border-border-strong bg-white px-3 py-2 text-sm text-purple-900">
          <option value="">{t("اشتراک با…")}</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={sharing} className="press rounded-full border border-purple-600 px-4 py-2 text-xs font-semibold text-purple-900 hover:bg-tint disabled:opacity-50">
          {t("اشتراک")}
        </button>
      </form>
      {state && (
        <p role="status" className={`text-xs ${state.ok ? "text-success" : "text-danger"}`}>
          {state.message}
          {state.ok && dry ? ` ${t("(آزمایشی — ارسال نشد)")}` : ""}
        </p>
      )}
      {shared.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-secondary">{t("به اشتراک با:")}</span>
          <ul className="flex flex-wrap gap-1">
            {shared.map((s) => (
              <CrmShareChip key={s.id} person={s} entity={entity} id={id} returnPath={returnPath} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
