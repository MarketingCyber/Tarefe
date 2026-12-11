import { ColumnFilterChips, ColumnHeader } from "@/components/crm/ColumnMenu";
import { memoryTable } from "@/lib/crm/table-query";
import { redirect } from "next/navigation";
import { UserPlus, ShieldWarning } from "@phosphor-icons/react/dist/ssr";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Badge } from "@/components/shared/Badge";
import { ConfirmDeleteForm } from "@/components/shared/ConfirmDeleteForm";
import { AdminResetPasswordForm } from "@/components/crm/AdminResetPasswordForm";
import { ROLE_FA } from "@/lib/status-labels";
import { createStaffAccount, changeRole, setAccessActive, resetStaffMfa, promoteCustomerToStaff } from "@/lib/team-actions";

import { getOpsI18n } from "@/lib/ops-i18n/server";
const TEAM_ERROR_LABEL: Record<string, string> = {
  too_short: "رمز عبور باید حداقل ۸ کاراکتر باشد.",
  mismatch: "رمز عبور و تکرار آن یکسان نیستند.",
  email_taken: "این ایمیل قبلاً ثبت شده.",
  not_customer: "این حساب دیگر حساب مشتری نیست؛ فهرست را ببینید.",
};

/**
 * Staff access management (2026-08-31) — closes a real gap: the only code
 * path anywhere that ever set role: "ADVISOR"/"ADMIN" was prisma/seed.ts,
 * so onboarding a new advisor meant someone with database access running
 * a script. ADMIN-only, stricter than every other per-resource gate in
 * /ops (src/lib/permissions.ts) — enforced both here (redirect) and in
 * every server action (defense in depth, same as every other ops page's
 * requireStaff() pattern).
 */
export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, intl } = await getOpsI18n();
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/ops");

  const sp = await searchParams;
  const teamError = typeof sp.teamError === "string" ? sp.teamError : undefined;
  const teamDone = sp.teamDone === "promoted";
  // «این ایمیل حساب مشتری دارد»: the existing customer account, offered to be turned into staff (2026-12-11).
  const wantedRole = typeof sp.role === "string" && sp.role in ROLE_FA && sp.role !== "CUSTOMER" ? sp.role : "ADVISOR";
  const customer =
    teamError === "customer_exists" && typeof sp.existing === "string"
      ? await prisma.user.findFirst({
          where: { id: sp.existing, role: "CUSTOMER" },
          select: { id: true, name: true, email: true, createdAt: true, _count: { select: { contracts: true, documents: true } } },
        })
      : null;
  const staff = await prisma.user.findMany({
    where: { role: { in: ["ADVISOR", "ADMIN", "LEAD_MANAGER", "CONTENT_EDITOR", "ANALYST", "MARKETER"] } },
    orderBy: { createdAt: "asc" },
  });
  const table = memoryTable(
    sp,
    {
      name: { get: (m) => m.name },
      email: { get: (m) => m.email },
      role: { get: (m) => t(ROLE_FA[m.role] ?? m.role) },
      active: { get: (m) => (m.active ? t("فعال") : t("غیرفعال")) },
      mfa: { get: (m) => (m.mfaEnabled ? t("فعال") : t("غیرفعال")) },
      joined: { get: (m) => m.createdAt, kind: "date" },
    },
    staff,
  );
  const labels = { name: t("نام"), email: t("ایمیل"), role: t("نقش"), active: t("وضعیت"), mfa: t("۲FA"), joined: t("عضویت") };

  return (
    <div className="container-page py-8">
      <h1 className="text-2xl font-bold text-purple-900">{t("کارکنان")}</h1>
      <p className="mt-1 text-sm text-secondary">{t("دسترسی مشاوران و ادمین‌ها را از همین‌جا مدیریت کن — دادن دسترسی، گرفتن دسترسی، تغییر نقش، ریست رمز عبور یا احراز هویت دومرحله‌ای.")}</p>

      {teamDone && (
        <p role="status" className="mt-4 rounded-lg bg-success-bg px-3 py-2 text-xs font-medium text-success">
          {t("حساب به کارکنان اضافه شد. با همان ایمیل و رمز عبور خودش وارد می‌شود.")}
        </p>
      )}

      {customer && (
        <div role="alert" className="mt-4 rounded-xl border border-warning bg-warning-bg p-4 text-sm">
          <p className="font-bold text-purple-900">{t("این ایمیل یک حساب مشتری دارد")}</p>
          <p className="mt-1 text-body">
            <span className="font-medium">{customer.name}</span> · <span className="font-latin">{customer.email}</span> ·{" "}
            {t("ساخته‌شده {date}", { date: customer.createdAt.toLocaleDateString(intl, { calendar: "gregory" }) })} ·{" "}
            {t("{c} قرارداد، {d} مدرک", { c: customer._count.contracts.toLocaleString(intl), d: customer._count.documents.toLocaleString(intl) })}
          </p>
          <p className="mt-2 text-xs text-secondary">
            {t("اگر این حساب همکار شماست، همین حساب را به کارکنان تبدیل کنید: با همان ایمیل و رمز عبور خودش وارد می‌شود، قراردادها و مدارک خودش سر جایش می‌ماند و به پنل عملیات هم دسترسی پیدا می‌کند. اگر مال یک مشتری است، این کار را نکنید.")}
          </p>
          <form action={promoteCustomerToStaff} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="userId" value={customer.id} />
            <select name="role" defaultValue={wantedRole} aria-label={t("نقش")} className="rounded-lg border border-border-strong bg-white px-3 py-2 text-sm text-purple-900">
              {["ADVISOR", "LEAD_MANAGER", "CONTENT_EDITOR", "ANALYST", "MARKETER", "ADMIN"].map((r) => (
                <option key={r} value={r}>
                  {t(ROLE_FA[r])}
                </option>
              ))}
            </select>
            <button type="submit" className="press rounded-full bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-900">
              {t("تبدیل این حساب به کارکنان")}
            </button>
          </form>
        </div>
      )}

      {teamError && !customer && (
        <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-xs font-medium text-danger">
          {TEAM_ERROR_LABEL[teamError] ? t(TEAM_ERROR_LABEL[teamError]) : t("مشکلی پیش آمد.")}
        </p>
      )}

      <div className="mt-6 rounded-xl border border-border bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-purple-900">
          <UserPlus size={17} weight="bold" />
          {t("افزودن عضو جدید")}
        </h2>
        <form action={createStaffAccount} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            name="name"
            placeholder={t("نام و نام خانوادگی")}
            required
            className="rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25"
          />
          {/* No font-latin (found 2026-08-31) — the placeholder itself is
              Farsi ("ایمیل"); forcing Inter here dropped it to the
              browser's own fallback font instead of the site's, since
              Inter has no Farsi glyphs. What's actually typed is Latin
              either way, and IRANSansX renders that fine. */}
          <input
            name="email"
            type="email"
            placeholder={t("ایمیل")}
            required
            className="rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25"
          />
          <select
            name="role"
            defaultValue="ADVISOR"
            className="rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25"
          >
            <option value="ADVISOR">{t(ROLE_FA.ADVISOR)}</option>
            <option value="LEAD_MANAGER">{t(ROLE_FA.LEAD_MANAGER)}</option>
            <option value="CONTENT_EDITOR">{t(ROLE_FA.CONTENT_EDITOR)}</option>
            <option value="ANALYST">{t(ROLE_FA.ANALYST)}</option>
            <option value="MARKETER">{t(ROLE_FA.MARKETER)}</option>
            <option value="ADMIN">{t(ROLE_FA.ADMIN)}</option>
          </select>
          {/* No font-latin — same reason as the email field above. */}
          <input
            name="password"
            type="password"
            placeholder={t("رمز عبور موقت (حداقل ۸ کاراکتر)")}
            required
            minLength={8}
            className="rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25"
          />
          <input
            name="confirmPassword"
            type="password"
            placeholder={t("تکرار رمز عبور")}
            required
            minLength={8}
            className="rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25"
          />
          <button
            type="submit"
            className="press w-fit rounded-full bg-purple-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-purple-900 sm:col-span-2 lg:col-span-5"
          >
            {t("افزودن")}
          </button>
        </form>
        <p className="mt-3 text-xs text-secondary">
          {t("چون این پروژه هنوز سرویس ایمیل ندارد، دعوت‌نامه‌ای ارسال نمی‌شود — رمز عبور موقت را خودت مستقیماً به فرد جدید بده؛ او می‌تواند بعداً از پروفایل خودش تغییرش دهد.")}
        </p>
      </div>

      <ColumnFilterChips labels={labels} />
      <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-start text-xs text-secondary">
              <ColumnHeader col="name" label={labels.name} values={table.values.name} />
              <ColumnHeader col="email" label={labels.email} values={table.values.email} />
              <ColumnHeader col="role" label={labels.role} values={table.values.role} />
              <ColumnHeader col="active" label={labels.active} values={table.values.active} />
              <ColumnHeader col="mfa" label={labels.mfa} values={table.values.mfa} />
              <ColumnHeader col="joined" kind="date" label={labels.joined} />
              <th className="px-4 py-3 text-start font-medium">{t("عملیات")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((member) => {
              const isSelf = member.id === session.user.id;
              return (
                <tr key={member.id} className="border-b border-border last:border-0 align-top">
                  <td className="px-4 py-3 font-medium text-purple-900">{member.name}</td>
                  <td className="font-latin px-4 py-3 text-xs text-secondary">{member.email}</td>
                  <td className="px-4 py-3">
                    <Badge tone={member.role === "ADMIN" ? "purple" : "neutral"}>{t(ROLE_FA[member.role] ?? member.role)}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={member.active ? "success" : "danger"}>{member.active ? t("فعال") : t("غیرفعال")}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={member.mfaEnabled ? "success" : "neutral"}>{member.mfaEnabled ? t("فعال") : t("غیرفعال")}</Badge>
                  </td>
                  <td className="px-4 py-3 text-xs text-secondary">{member.createdAt.toLocaleDateString(intl, { calendar: "gregory" })}</td>
                  <td className="px-4 py-3">
                    {isSelf ? (
                      <span className="text-xs text-secondary">{t("همین حساب توئه")}</span>
                    ) : (
                      <div className="flex flex-col items-start gap-2">
                        <form action={changeRole} className="flex items-center gap-1.5">
                          <input type="hidden" name="userId" value={member.id} />
                          <select
                            name="role"
                            defaultValue={member.role}
                            className="rounded-md border border-border-strong bg-white px-2 py-1 text-xs text-purple-900 outline-none focus:border-purple-600"
                          >
                            <option value="ADVISOR">{t(ROLE_FA.ADVISOR)}</option>
                            <option value="LEAD_MANAGER">{t(ROLE_FA.LEAD_MANAGER)}</option>
                            <option value="CONTENT_EDITOR">{t(ROLE_FA.CONTENT_EDITOR)}</option>
                            <option value="ANALYST">{t(ROLE_FA.ANALYST)}</option>
                            <option value="MARKETER">{t(ROLE_FA.MARKETER)}</option>
                            <option value="ADMIN">{t(ROLE_FA.ADMIN)}</option>
                          </select>
                          <button type="submit" className="press text-xs font-medium text-secondary hover:text-purple-600">
                            {t("تغییر نقش")}
                          </button>
                        </form>

                        {member.active ? (
                          <ConfirmDeleteForm
                            action={setAccessActive}
                            id={member.id}
                            hiddenFields={{ userId: member.id, active: "false" }}
                            message={t("دسترسی {name} گرفته شود؟ او دیگر نمی‌تواند وارد شود، اما تاریخچه‌اش (سرنخ‌ها، فعالیت‌ها) حذف نمی‌شود.", { name: member.name })}
                            className="press text-xs font-medium text-danger hover:underline"
                          >
                            {t("گرفتن دسترسی")}
                          </ConfirmDeleteForm>
                        ) : (
                          <form action={setAccessActive}>
                            <input type="hidden" name="userId" value={member.id} />
                            <input type="hidden" name="active" value="true" />
                            <button type="submit" className="press text-xs font-medium text-success hover:underline">
                              {t("بازگرداندن دسترسی")}
                            </button>
                          </form>
                        )}

                        {member.mfaEnabled && (
                          <form action={resetStaffMfa}>
                            <input type="hidden" name="userId" value={member.id} />
                            <button type="submit" className="press flex items-center gap-1 text-xs font-medium text-secondary hover:text-purple-600">
                              <ShieldWarning size={13} />
                              {t("ریست ۲FA")}
                            </button>
                          </form>
                        )}

                        <AdminResetPasswordForm userId={member.id} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
