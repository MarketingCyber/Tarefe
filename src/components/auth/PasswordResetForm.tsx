"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { Locale } from "@/lib/taxonomy";

/**
 * "Forgot password" (2026-12-11): e-mail → 6-digit code → new password. Mainly for staff (the customer code sign-in
 * sends them nothing); customers who still have a password can use it too. After it, they sign in as usual.
 */
const T: Record<Locale, Record<string, string>> = {
  fa: {
    intro: "ایمیل حسابت را بنویس. یک کد ۶ رقمی می‌فرستیم تا رمز تازه بسازی.",
    email: "ایمیل",
    send: "ارسال کد",
    sending: "در حال ارسال...",
    sentTo: "اگر این ایمیل حساب با رمز عبور داشته باشد، یک کد ۶ رقمی برایش فرستادیم:",
    code: "کد ۶ رقمی",
    password: "رمز عبور تازه (دست‌کم ۱۰ نویسه)",
    confirm: "تکرار رمز عبور تازه",
    save: "ذخیره رمز تازه",
    saving: "در حال ذخیره...",
    change: "تغییر ایمیل",
    resend: "ارسال دوباره کد",
    done: "رمز تازه ذخیره شد. حالا با ایمیل و رمز تازه وارد شو.",
    toLogin: "رفتن به صفحه ورود",
    mismatch: "دو رمز یکی نیستند.",
    weak: "رمز باید دست‌کم ۱۰ نویسه باشد.",
    invalid: "کد درست نیست. دوباره امتحان کن.",
    expired: "این کد دیگر معتبر نیست. یک کد تازه بگیر.",
    tooMany: "تعداد تلاش‌ها زیاد شد. چند دقیقه صبر کن.",
    invalidEmail: "یک ایمیل درست وارد کن.",
    generic: "مشکلی پیش آمد. دوباره امتحان کن.",
  },
  de: {
    intro: "Geben Sie die E-Mail Ihres Kontos ein. Wir senden einen 6-stelligen Code für ein neues Passwort.",
    email: "E-Mail",
    send: "Code senden",
    sending: "Wird gesendet...",
    sentTo: "Wenn zu dieser E-Mail ein Konto mit Passwort gehört, haben wir einen 6-stelligen Code gesendet an:",
    code: "6-stelliger Code",
    password: "Neues Passwort (mindestens 10 Zeichen)",
    confirm: "Neues Passwort wiederholen",
    save: "Neues Passwort speichern",
    saving: "Wird gespeichert...",
    change: "E-Mail ändern",
    resend: "Code erneut senden",
    done: "Ihr neues Passwort ist gespeichert. Melden Sie sich jetzt mit E-Mail und neuem Passwort an.",
    toLogin: "Zur Anmeldung",
    mismatch: "Die Passwörter stimmen nicht überein.",
    weak: "Das Passwort muss mindestens 10 Zeichen haben.",
    invalid: "Der Code ist falsch. Bitte erneut versuchen.",
    expired: "Dieser Code ist nicht mehr gültig. Fordern Sie einen neuen an.",
    tooMany: "Zu viele Versuche. Bitte warten Sie einige Minuten.",
    invalidEmail: "Bitte geben Sie eine gültige E-Mail ein.",
    generic: "Etwas ist schiefgelaufen. Bitte erneut versuchen.",
  },
  ru: {
    intro: "Введите e-mail вашего аккаунта. Мы пришлём 6-значный код, чтобы задать новый пароль.",
    email: "E-mail",
    send: "Отправить код",
    sending: "Отправляем...",
    sentTo: "Если у этого адреса есть аккаунт с паролем, мы отправили 6-значный код на:",
    code: "6-значный код",
    password: "Новый пароль (не меньше 10 символов)",
    confirm: "Повторите новый пароль",
    save: "Сохранить пароль",
    saving: "Сохраняем...",
    change: "Изменить e-mail",
    resend: "Отправить код ещё раз",
    done: "Новый пароль сохранён. Теперь войдите с e-mail и новым паролем.",
    toLogin: "Ко входу",
    mismatch: "Пароли не совпадают.",
    weak: "Пароль должен быть не короче 10 символов.",
    invalid: "Неверный код. Попробуйте ещё раз.",
    expired: "Этот код больше не действует. Запросите новый.",
    tooMany: "Слишком много попыток. Подождите несколько минут.",
    invalidEmail: "Введите корректный e-mail.",
    generic: "Что-то пошло не так. Попробуйте ещё раз.",
  },
};

const field =
  "rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none transition-colors focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25";
const button =
  "press mt-1 inline-flex items-center justify-center rounded-full bg-purple-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-purple-900 disabled:opacity-60";

export function PasswordResetForm({ locale }: { locale: Locale }) {
  const t = T[locale];
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/password-reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, email, locale }) });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: res.ok, error: data.error };
  };
  const message = (e?: string) =>
    e === "invalid_email" ? t.invalidEmail : e === "code_invalid" ? t.invalid : e === "code_expired" ? t.expired : e === "weak_password" ? t.weak : e === "too_many_requests" || e === "too_many_codes" ? t.tooMany : t.generic;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const r = await call({ action: "send" }).catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    if (r.ok) setStep("code");
    else setError(message(r.error));
  };

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password") ?? "");
    if (password.length < 10) return setError(t.weak);
    if (password !== String(f.get("confirm") ?? "")) return setError(t.mismatch);
    setBusy(true);
    setError(null);
    const r = await call({ action: "set", code: String(f.get("code") ?? ""), password }).catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    if (r.ok) setStep("done");
    else setError(message(r.error));
  };

  const alert = error && (
    <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-xs font-medium text-danger">
      {error}
    </p>
  );

  if (step === "done")
    return (
      <div className="grid gap-4 rounded-2xl border border-border bg-white p-6">
        <p role="status" className="text-sm text-body">{t.done}</p>
        <Link href={`/${locale}/login`} className={button}>
          {t.toLogin}
        </Link>
      </div>
    );

  if (step === "code")
    return (
      <form onSubmit={save} className="grid gap-4 rounded-2xl border border-border bg-white p-6">
        <p className="text-sm text-body">
          {t.sentTo} <span dir="ltr" className="font-semibold text-purple-900">{email}</span>
        </p>
        <div className="grid gap-1.5">
          <label htmlFor="code" className="text-xs font-semibold text-body">{t.code}</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={12} dir="ltr" className={`${field} tracking-[0.3em]`} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="password" className="text-xs font-semibold text-body">{t.password}</label>
          <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} className={field} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="confirm" className="text-xs font-semibold text-body">{t.confirm}</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={10} className={field} />
        </div>
        {alert}
        <button type="submit" disabled={busy} className={button}>
          {busy ? t.saving : t.save}
        </button>
        <div className="flex justify-between text-xs font-semibold text-purple-600">
          <button type="button" onClick={() => { setStep("email"); setError(null); }} className="hover:underline">{t.change}</button>
          <button type="button" onClick={() => send()} disabled={busy} className="hover:underline">{t.resend}</button>
        </div>
      </form>
    );

  return (
    <form onSubmit={send} className="grid gap-4 rounded-2xl border border-border bg-white p-6">
      <p className="text-sm text-body">{t.intro}</p>
      <div className="grid gap-1.5">
        <label htmlFor="email" className="text-xs font-semibold text-body">{t.email}</label>
        <input id="email" name="email" type="email" required autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
      </div>
      {alert}
      <button type="submit" disabled={busy} className={button}>
        {busy ? t.sending : t.send}
      </button>
    </form>
  );
}
