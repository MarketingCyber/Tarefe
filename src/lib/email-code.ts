import { prisma } from "@/lib/db";
import { CODE_TTL_MINUTES, MAX_CODE_ATTEMPTS, hashLoginCode, newLoginCode, normalizeEmail, sameHash } from "@/lib/app-auth";
import { sendEmail } from "@/lib/email";
import { renderEmail } from "@/lib/email-template";
import type { Locale } from "@/lib/taxonomy";

/**
 * One-time 6-digit codes sent by e-mail (security plan, owner 2026-12-11). One table (app_login_codes) and one set of
 * rules for every purpose:
 *  - "app":   mobile-app sign-in (the original use, routes under /api/v1/auth)
 *  - "web":   customer sign-in / sign-up on the website (no password; proves the address is theirs)
 *  - "staff": the second step of every staff sign-in to the CRM when no authenticator app is set up
 *  - "reset": "forgot password" (staff and anyone else with a password): the code lets them set a new one
 * A code is valid for CODE_TTL_MINUTES, only for its own purpose, for MAX_CODE_ATTEMPTS tries, and once.
 * Only a hash is stored. At most MAX_PER_WINDOW codes per address and purpose in WINDOW_MS.
 */
export type CodePurpose = "app" | "web" | "staff" | "reset";

const MAX_PER_WINDOW = 3;
const WINDOW_MS = 10 * 60 * 1000;

// "app" keeps its original hash input, so codes sent just before a deploy still work.
const hashFor = (purpose: CodePurpose, email: string, code: string) =>
  hashLoginCode(purpose === "app" ? email : `${purpose}:${email}`, code);

const TEXT: Record<Exclude<CodePurpose, "app">, Record<Locale, { subject: (c: string) => string; heading: string; body: string; note: string }>> = {
  web: {
    fa: {
      subject: (c) => `کد ورود تو به تعرفه: ${c}`,
      heading: "کد ورود به تعرفه",
      body: `این کد را در صفحه ورود وارد کن. تا ${CODE_TTL_MINUTES} دقیقه معتبر است.`,
      note: "اگر خودت این کد را نخواسته‌ای، این ایمیل را نادیده بگیر. بدون این کد کسی وارد حسابت نمی‌شود.",
    },
    de: {
      subject: (c) => `Ihr Tarefe-Anmeldecode: ${c}`,
      heading: "Ihr Anmeldecode für Tarefe",
      body: `Geben Sie diesen Code auf der Anmeldeseite ein. Er gilt ${CODE_TTL_MINUTES} Minuten.`,
      note: "Sie haben den Code nicht angefordert? Dann ignorieren Sie diese E-Mail. Ohne den Code kann sich niemand anmelden.",
    },
    ru: {
      subject: (c) => `Ваш код для входа в Tarefe: ${c}`,
      heading: "Код для входа в Tarefe",
      body: `Введите этот код на странице входа. Он действует ${CODE_TTL_MINUTES} минут.`,
      note: "Если вы не запрашивали код, просто проигнорируйте это письмо. Без кода никто не войдёт в ваш аккаунт.",
    },
  },
  reset: {
    fa: {
      subject: (c) => `کد ساختن رمز تازه در تعرفه: ${c}`,
      heading: "رمز عبور تازه",
      body: `برای ساختن رمز عبور تازه، این کد را در صفحه «فراموشی رمز» وارد کن. تا ${CODE_TTL_MINUTES} دقیقه معتبر است.`,
      note: "اگر خودت این را نخواسته‌ای، این ایمیل را نادیده بگیر؛ رمزت عوض نمی‌شود.",
    },
    de: {
      subject: (c) => `Code für ein neues Tarefe-Passwort: ${c}`,
      heading: "Neues Passwort",
      body: `Geben Sie diesen Code auf der Seite „Passwort vergessen" ein, um ein neues Passwort festzulegen. Er gilt ${CODE_TTL_MINUTES} Minuten.`,
      note: "Sie haben das nicht angefordert? Dann ignorieren Sie diese E-Mail; Ihr Passwort bleibt unverändert.",
    },
    ru: {
      subject: (c) => `Код для нового пароля Tarefe: ${c}`,
      heading: "Новый пароль",
      body: `Введите этот код на странице «Забыли пароль», чтобы задать новый пароль. Он действует ${CODE_TTL_MINUTES} минут.`,
      note: "Если вы этого не запрашивали, проигнорируйте письмо — пароль не изменится.",
    },
  },
  staff: {
    fa: {
      subject: (c) => `کد تأیید ورود به CRM: ${c}`,
      heading: "مرحله دوم ورود به CRM تعرفه",
      body: `رمز عبورت درست بود. برای ورود این کد را وارد کن. تا ${CODE_TTL_MINUTES} دقیقه معتبر است.`,
      note: "اگر همین الان وارد نمی‌شدی، کسی رمز عبورت را دارد: فوراً رمز را عوض کن و به مدیر خبر بده.",
    },
    de: {
      subject: (c) => `CRM-Bestätigungscode: ${c}`,
      heading: "Zweiter Schritt der CRM-Anmeldung",
      body: `Ihr Passwort war korrekt. Geben Sie diesen Code ein, um sich anzumelden. Er gilt ${CODE_TTL_MINUTES} Minuten.`,
      note: "Sie melden sich gerade nicht an? Dann kennt jemand Ihr Passwort: Ändern Sie es sofort und informieren Sie die Leitung.",
    },
    ru: {
      subject: (c) => `Код подтверждения CRM: ${c}`,
      heading: "Второй шаг входа в CRM",
      body: `Пароль верный. Введите этот код, чтобы войти. Он действует ${CODE_TTL_MINUTES} минут.`,
      note: "Если вы сейчас не входите, кто-то знает ваш пароль: сразу смените его и сообщите руководителю.",
    },
  },
};

export type IssueResult = "sent" | "too_many";

/** Create a code and e-mail it. */
export async function issueEmailCode(rawEmail: string, purpose: Exclude<CodePurpose, "app">, locale: Locale, ip?: string): Promise<IssueResult> {
  const email = normalizeEmail(rawEmail);
  const recent = await prisma.appLoginCode.count({ where: { email, purpose, createdAt: { gt: new Date(Date.now() - WINDOW_MS) } } });
  if (recent >= MAX_PER_WINDOW) return "too_many";
  const code = newLoginCode();
  await prisma.appLoginCode.create({
    data: { email, purpose, codeHash: hashFor(purpose, email, code), expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000), ip },
  });
  const t = TEXT[purpose][locale];
  await sendEmail({ to: email, subject: t.subject(code), ...renderEmail({ locale, preheader: t.subject(code), heading: t.heading, paragraphs: [t.body], code, note: t.note }) });
  return "sent";
}

export type CheckResult = "ok" | "invalid" | "expired";

/** Check a code; a right code is used up, a wrong one counts as an attempt. */
export async function checkEmailCode(rawEmail: string, purpose: CodePurpose, rawCode: string): Promise<CheckResult> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\D/g, "");
  const record = await prisma.appLoginCode.findFirst({
    where: { email, purpose, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!record || record.attempts >= MAX_CODE_ATTEMPTS) return "expired";
  if (code.length !== 6 || !sameHash(record.codeHash, hashFor(purpose, email, code))) {
    await prisma.appLoginCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    return "invalid";
  }
  const claimed = await prisma.appLoginCode.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
  return claimed.count === 1 ? "ok" : "expired";
}
