import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { ok, fail, requireUser, avatarUrl } from "@/lib/app-api";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Profile photo (owner, 2026-12-11: "editable, no bugs like the previous one"). The phone sends any photo; the server
 * turns it into a 400x400 WebP (orientation fixed, metadata such as GPS stripped) and stores it privately. Each upload
 * gets a new file name, the old file is removed, and the URL changes with it — so no stale photo after a change.
 */
const DIR = process.env.DOCUMENT_UPLOAD_DIR || path.join(process.cwd(), "private-uploads");
const MAX = 15 * 1024 * 1024;
const full = (p: string) => path.join(DIR, p);

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { avatarPath: true } });
  if (!u?.avatarPath) return fail(404, "no_avatar");
  const data = await readFile(full(u.avatarPath)).catch(() => null);
  if (!data) return fail(404, "no_avatar");
  return new Response(new Uint8Array(data), { headers: { "content-type": "image/webp", "cache-control": "private, max-age=31536000, immutable" } });
}

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (!rateLimit(`avatar:${user.id}`, 10).allowed) return fail(429, "too_many_requests");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return fail(400, "no_file", "Choose a photo");
  if (file.size > MAX) return fail(413, "too_large", "The photo is too large");

  let webp: Buffer;
  try {
    const sharp = (await import("sharp")).default;
    webp = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 60_000_000 })
      .rotate()
      .resize(400, 400, { fit: "cover", position: "attention" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return fail(415, "not_an_image", "This file is not a photo we can read");
  }

  await mkdir(full("avatars"), { recursive: true });
  const avatarPath = `avatars/${user.id}-${randomUUID().slice(0, 8)}.webp`;
  await writeFile(full(avatarPath), webp);
  const before = await prisma.user.findUnique({ where: { id: user.id }, select: { avatarPath: true } });
  await prisma.user.update({ where: { id: user.id }, data: { avatarPath } });
  if (before?.avatarPath) await unlink(full(before.avatarPath)).catch(() => undefined);
  return ok({ avatarUrl: avatarUrl(avatarPath) });
}

export async function DELETE(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const before = await prisma.user.findUnique({ where: { id: user.id }, select: { avatarPath: true } });
  await prisma.user.update({ where: { id: user.id }, data: { avatarPath: null } });
  if (before?.avatarPath) await unlink(full(before.avatarPath)).catch(() => undefined);
  return ok({ avatarUrl: null });
}
