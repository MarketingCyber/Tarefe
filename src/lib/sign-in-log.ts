import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { renderEmail } from "@/lib/email-template";
import type { Locale } from "@/lib/taxonomy";

/** Short description of a user-agent for people ("Chrome · Windows"). */
export function describeAgent(ua: string | null | undefined): string {
  if (!ua) return "?";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "?";
  return `${browser} · ${os}`;
}

const ALERT: Record<Locale, { subject: string; heading: string; body: (what: string, when: string) => string; note: string }> = {
  fa: {
    subject: "ورود به CRM تعرفه از یک دستگاه تازه",
    heading: "ورود از دستگاه تازه",
    body: (what, when) => `حسابت همین الان از دستگاه یا مرورگری وارد CRM شد که قبلاً ندیده بودیم: ${what} — ${when}`,
    note: "اگر خودت بودی، کاری لازم نیست. اگر نه: فوراً رمز عبورت را عوض کن و به مدیر خبر بده.",
  },
  de: {
    subject: "Tarefe-CRM: Anmeldung von einem neuen Gerät",
    heading: "Anmeldung von einem neuen Gerät",
    body: (what, when) => `Ihr Konto wurde gerade von einem Gerät oder Browser angemeldet, den wir noch nicht kannten: ${what} — ${when}`,
    note: "Waren Sie das? Dann ist nichts zu tun. Wenn nicht: Ändern Sie sofort Ihr Passwort und informieren Sie die Leitung.",
  },
  ru: {
    subject: "Tarefe CRM: вход с нового устройства",
    heading: "Вход с нового устройства",
    body: (what, when) => `В ваш аккаунт только что вошли с устройства или браузера, которого мы раньше не видели: ${what} — ${when}`,
    note: "Если это были вы, ничего делать не нужно. Если нет: сразу смените пароль и сообщите руководителю.",
  },
};

/** Record a successful staff sign-in; e-mail the person when it is from a device not seen before (never on the very first). */
export async function recordStaffSignIn(user: { id: string; email: string; locale: Locale }, method: "totp" | "email_code", request: Request) {
  try {
    const userAgent = request.headers.get("user-agent")?.slice(0, 400) ?? null;
    const deviceKey = createHash("sha256").update(userAgent ?? "").digest("hex").slice(0, 32);
    const [seen, any] = await Promise.all([
      prisma.signInEvent.findFirst({ where: { userId: user.id, deviceKey }, select: { id: true } }),
      prisma.signInEvent.findFirst({ where: { userId: user.id }, select: { id: true } }),
    ]);
    const newDevice = !seen && !!any;
    await prisma.signInEvent.create({ data: { userId: user.id, method, ip: getClientIp(request), userAgent, deviceKey, newDevice } });
    if (newDevice) {
      const t = ALERT[user.locale] ?? ALERT.fa;
      const when = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
      await sendEmail({ to: user.email, subject: t.subject, ...renderEmail({ locale: user.locale, preheader: t.subject, heading: t.heading, paragraphs: [t.body(describeAgent(userAgent), when)], note: t.note }) });
    }
  } catch (e) {
    // Never block a sign-in because the log or the alert failed.
    console.error("sign-in log:", e instanceof Error ? e.message : e);
  }
}
