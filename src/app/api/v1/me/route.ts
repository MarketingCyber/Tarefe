import { prisma } from "@/lib/db";
import { ok, fail, readJson, requireUser, isLocale, avatarUrl } from "@/lib/app-api";

function profile(u: { id: string; email: string; name: string; firstName: string | null; lastName: string | null; locale: string; avatarPath: string | null }) {
  return { id: u.id, email: u.email, name: u.name, firstName: u.firstName, lastName: u.lastName, locale: u.locale, avatarUrl: avatarUrl(u.avatarPath) };
}

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const full = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  return ok(profile(full));
}

/** The customer can change their display name and app language. Email changes go through an advisor. */
export async function PATCH(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const body = await readJson<{ name?: unknown; firstName?: unknown; lastName?: unknown; locale?: unknown }>(request);
  if (!body) return fail(400, "invalid_body");

  const data: { name?: string; firstName?: string; lastName?: string; locale?: "fa" | "de" | "ru" } = {};
  // First and last name (owner, 2026-12-11): both required together; the full name follows them.
  if (body.firstName !== undefined || body.lastName !== undefined) {
    const f = typeof body.firstName === "string" ? body.firstName.trim() : "";
    const l = typeof body.lastName === "string" ? body.lastName.trim() : "";
    if (f.length < 1 || l.length < 1 || f.length > 60 || l.length > 60) return fail(400, "invalid_name", "First and last name, up to 60 characters each");
    Object.assign(data, { firstName: f, lastName: l, name: `${f} ${l}` });
  }
  if (body.name !== undefined && data.name === undefined) {
    if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.trim().length > 80) return fail(400, "invalid_name", "Name must be 2 to 80 characters");
    data.name = body.name.trim();
  }
  if (body.locale !== undefined) {
    if (!isLocale(body.locale)) return fail(400, "invalid_locale");
    data.locale = body.locale;
  }
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  return ok(profile(updated));
}

/**
 * Delete account (2026-10-29; both stores require it in-app). Effective at once: the customer is signed out
 * everywhere, can't sign in again (website or app), and their devices, notifications and login codes are gone.
 * Contracts, messages and documents are business records with legal retention periods, so they are not wiped
 * here: an urgent task tells the team to finish the deletion and keep only what the law requires.
 */
export async function DELETE(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;

  await prisma.$transaction([
    prisma.appSession.deleteMany({ where: { userId: user.id } }),
    prisma.device.deleteMany({ where: { userId: user.id } }),
    prisma.notification.deleteMany({ where: { userId: user.id } }),
    prisma.appLoginCode.deleteMany({ where: { email: user.email } }),
    prisma.user.update({ where: { id: user.id }, data: { active: false } }),
    prisma.task.create({
      data: {
        title: "حذف حساب از اپ درخواست شد",
        notes: `${user.name} (${user.email}) حسابش را در اپ حذف کرد. ورودش بسته شد؛ بقیه داده‌های شخصی را پاک کنید و فقط آنچه قانون نگه‌داشتنش را لازم می‌داند نگه دارید.`,
        priority: "URGENT",
        dueAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        customerId: user.id,
      },
    }),
  ]);
  return ok({ deleted: true });
}
