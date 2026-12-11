"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import type { Locale } from "@/lib/taxonomy";
import { track, EVENT } from "@/lib/analytics";

/**
 * Customer sign-in / sign-up by e-mail code (security plan, 2026-12-11): type the e-mail, get a 6-digit code, type it.
 * No password to forget; the code proves the address is theirs, which is what lets the account show their contracts.
 * Used on /register (with a name field) and on /login ("sign in with a code", also the way back in without a password).
 */
const T: Record<Locale, Record<string, string>> = {
  fa: {
    firstName: "نام",
    lastName: "نام خانوادگی",
    email: "ایمیل",
    send: "ارسال کد ورود",
    sending: "در حال ارسال...",
    codeTitle: "کد را وارد کن",
    codeHint: "یک کد ۶ رقمی به این ایمیل فرستادیم:",
    code: "کد ۶ رقمی",
    verify: "ورود",
    verifying: "در حال ورود...",
    change: "تغییر ایمیل",
    resend: "ارسال دوباره کد",
    invalid: "کد درست نیست. دوباره امتحان کن.",
    expired: "این کد دیگر معتبر نیست. یک کد تازه بگیر.",
    tooMany: "تعداد کدها زیاد شد. چند دقیقه صبر کن و دوباره امتحان کن.",
    staff: "این ایمیل حساب کارکنان است. با ایمیل و رمز عبور وارد شو.",
    invalidEmail: "یک ایمیل درست وارد کن.",
    deactivated: "دسترسی این حساب غیرفعال شده.",
    generic: "مشکلی پیش آمد. دوباره امتحان کن.",
  },
  de: {
    firstName: "Vorname",
    lastName: "Nachname",
    email: "E-Mail",
    send: "Anmeldecode senden",
    sending: "Wird gesendet...",
    codeTitle: "Code eingeben",
    codeHint: "Wir haben einen 6-stelligen Code gesendet an:",
    code: "6-stelliger Code",
    verify: "Anmelden",
    verifying: "Anmeldung...",
    change: "E-Mail ändern",
    resend: "Code erneut senden",
    invalid: "Der Code stimmt nicht. Bitte erneut versuchen.",
    expired: "Dieser Code gilt nicht mehr. Fordern Sie einen neuen an.",
    tooMany: "Zu viele Codes. Bitte einige Minuten warten.",
    staff: "Dies ist ein Mitarbeiterkonto. Bitte mit E-Mail und Passwort anmelden.",
    invalidEmail: "Bitte eine gültige E-Mail-Adresse eingeben.",
    deactivated: "Der Zugang zu diesem Konto wurde deaktiviert.",
    generic: "Etwas ist schiefgelaufen. Bitte erneut versuchen.",
  },
  ru: {
    firstName: "Имя",
    lastName: "Фамилия",
    email: "Эл. почта",
    send: "Получить код для входа",
    sending: "Отправка...",
    codeTitle: "Введите код",
    codeHint: "Мы отправили 6-значный код на:",
    code: "6-значный код",
    verify: "Войти",
    verifying: "Вход...",
    change: "Изменить email",
    resend: "Отправить код ещё раз",
    invalid: "Неверный код. Попробуйте ещё раз.",
    expired: "Код больше не действует. Запросите новый.",
    tooMany: "Слишком много кодов. Подождите несколько минут.",
    staff: "Это аккаунт сотрудника. Войдите по email и паролю.",
    invalidEmail: "Введите правильный email.",
    deactivated: "Доступ к этому аккаунту отключён.",
    generic: "Что-то пошло не так. Попробуйте ещё раз.",
  },
};

const input =
  "rounded-lg border border-border-strong bg-white px-3.5 py-2.5 text-sm text-purple-900 outline-none transition-colors focus:border-purple-600 focus:ring-2 focus:ring-purple-600/25";
const primary =
  "press inline-flex items-center justify-center rounded-full bg-purple-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-purple-900 disabled:opacity-60";

export function EmailCodeForm({ locale, withName = false, signup = false }: { locale: Locale; withName?: boolean; signup?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = T[locale];
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, locale }) });
      if (res.ok) setStep("code");
      else {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error === "invalid_email" ? t.invalidEmail : body.error === "too_many_codes" || res.status === 429 ? t.tooMany : t.generic);
      }
    } catch {
      setError(t.generic);
    } finally {
      setBusy(false);
    }
  }

  async function onEmail(e: FormEvent) {
    e.preventDefault();
    await send();
  }

  async function onCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const code = String(new FormData(e.currentTarget).get("code") ?? "");
      const result = await signIn("email-code", { email, code, firstName, lastName, locale, redirect: false });
      const c = result?.code;
      if (c || result?.error) {
        setError(
          c === "email_code_invalid" ? t.invalid
          : c === "email_code_expired" ? t.expired
          : c === "rate_limited" ? t.tooMany
          : c === "staff_password" ? t.staff
          : c === "deactivated" ? t.deactivated
          : t.generic,
        );
        setBusy(false);
        return;
      }
      track(signup ? EVENT.SIGNUP : EVENT.LOGIN, { locale });
      router.push(searchParams.get("callbackUrl") || "/app");
      router.refresh();
    } catch {
      setError(t.generic);
      setBusy(false);
    }
  }

  const alert = error && (
    <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-xs font-medium text-danger">
      {error}
    </p>
  );

  if (step === "code") {
    return (
      <form onSubmit={onCode} className="grid gap-4 rounded-2xl border border-border bg-white p-6">
        <div>
          <h2 className="text-sm font-bold text-purple-900">{t.codeTitle}</h2>
          <p className="mt-1 text-xs text-secondary">
            {t.codeHint} <span className="font-latin font-semibold text-purple-900" dir="ltr">{email}</span>
          </p>
        </div>
        <input
          name="code"
          aria-label={t.code}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          autoFocus
          dir="ltr"
          className={`${input} font-latin text-center text-lg tracking-[0.4em]`}
        />
        {alert}
        <button type="submit" disabled={busy} className={primary}>
          {busy ? t.verifying : t.verify}
        </button>
        <div className="flex items-center justify-between text-xs">
          <button type="button" onClick={() => { setStep("email"); setError(null); }} className="font-semibold text-purple-600 hover:underline">
            {t.change}
          </button>
          <button type="button" disabled={busy} onClick={send} className="font-semibold text-purple-600 hover:underline disabled:opacity-60">
            {t.resend}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onEmail} className="grid gap-4 rounded-2xl border border-border bg-white p-6">
      {withName && (
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <label htmlFor="ec-first" className="text-xs font-semibold text-body">{t.firstName}</label>
            <input id="ec-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} required autoComplete="given-name" className={input} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="ec-last" className="text-xs font-semibold text-body">{t.lastName}</label>
            <input id="ec-last" value={lastName} onChange={(e) => setLastName(e.target.value)} required autoComplete="family-name" className={input} />
          </div>
        </div>
      )}
      <div className="grid gap-1.5">
        <label htmlFor="ec-email" className="text-xs font-semibold text-body">{t.email}</label>
        <input id="ec-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" dir="ltr" className={input} />
      </div>
      {alert}
      <button type="submit" disabled={busy} className={primary}>
        {busy ? t.sending : t.send}
      </button>
    </form>
  );
}
