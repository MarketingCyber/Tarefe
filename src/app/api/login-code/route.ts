import { NextResponse } from "next/server";
import { findUserByEmail, normalizeEmail } from "@/lib/email-address";
import { issueEmailCode } from "@/lib/email-code";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { isLocale } from "@/lib/app-api";
import { EmailNotConfiguredError } from "@/lib/email";

/**
 * Step 1 of the customer sign-in / sign-up on the website (owner, 2026-12-11): e-mail a 6-digit code (step 2 is the
 * "email-code" provider in lib/auth.ts). Same answer whether or not an account exists, so it can't be used to find
 * out who is a customer. Staff and deactivated accounts get no code (staff sign in with password + second step).
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!rateLimit(`login-code:${ip}`, 5).allowed) return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { email?: unknown; locale?: unknown } | null;
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  const locale = isLocale(body?.locale) ? body.locale : "fa";

  const user = await findUserByEmail(email);
  if (user && (user.role !== "CUSTOMER" || !user.active)) return NextResponse.json({ sent: true });
  try {
    const r = await issueEmailCode(email, "web", locale, ip);
    if (r === "too_many") return NextResponse.json({ error: "too_many_codes" }, { status: 429 });
  } catch (e) {
    console.error("login code e-mail:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: e instanceof EmailNotConfiguredError ? "email_unavailable" : "send_failed" }, { status: 503 });
  }
  return NextResponse.json({ sent: true });
}
