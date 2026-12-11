import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { findUserByEmail, normalizeEmail } from "@/lib/email-address";
import { checkEmailCode, issueEmailCode } from "@/lib/email-code";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { isLocale } from "@/lib/app-api";
import { sendEmail, EmailNotConfiguredError } from "@/lib/email";
import { renderEmail } from "@/lib/email-template";
import { passwordChangedEmail } from "@/lib/password-reset";

/**
 * "Forgot password" (owner, 2026-12-11: a staff member was locked out and the customer code sign-in, rightly, sends
 * staff nothing). Step "send": e-mail a 6-digit "reset" code to an active account that signs in with a password
 * (every staff account, and customers who still have one). Same answer whether or not the account exists.
 * Step "set": right code + new password (10+ characters) → password replaced, address marked proven, and a notice
 * goes to the address. Staff still pass the second step (authenticator or e-mailed code) at the next sign-in.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!rateLimit(`password-reset:${ip}`, 8).allowed) return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  const locale = isLocale(body?.locale) ? body.locale : "fa";
  if (!rateLimit(`password-reset-acct:${email}`, 6).allowed) return NextResponse.json({ error: "too_many_requests" }, { status: 429 });

  if (body?.action === "send") {
    const user = await findUserByEmail(email);
    if (!user || !user.active || (user.role === "CUSTOMER" && !user.passwordHash)) return NextResponse.json({ sent: true });
    try {
      const r = await issueEmailCode(email, "reset", locale, ip);
      if (r === "too_many") return NextResponse.json({ error: "too_many_codes" }, { status: 429 });
    } catch (e) {
      console.error("password reset e-mail:", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: e instanceof EmailNotConfiguredError ? "email_unavailable" : "send_failed" }, { status: 503 });
    }
    return NextResponse.json({ sent: true });
  }

  if (body?.action === "set") {
    const code = typeof body.code === "string" ? body.code : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 10 || password.length > 200) return NextResponse.json({ error: "weak_password" }, { status: 400 });
    const r = await checkEmailCode(email, "reset", code);
    if (r !== "ok") return NextResponse.json({ error: r === "invalid" ? "code_invalid" : "code_expired" }, { status: 400 });
    const user = await findUserByEmail(email);
    if (!user || !user.active) return NextResponse.json({ error: "code_expired" }, { status: 400 });
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(password, 10), emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
    });
    console.info(`password reset by e-mail code: user=${user.id} role=${user.role} ip=${ip}`);
    const notice = passwordChangedEmail(locale);
    await sendEmail({ to: email, subject: notice.subject, ...renderEmail({ locale, preheader: notice.subject, heading: notice.heading, paragraphs: [notice.body], note: notice.note }) }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "bad_request" }, { status: 400 });
}
