import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readUploadedFile } from "@/lib/document-storage";
import { canAccessPipeline } from "@/lib/permissions";

/**
 * A document-inbox file, opened in the browser (inline) for CRM staff only. Customers see the documents filed for
 * them through /api/documents/[id] (the projected Document), never through this route.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canAccessPipeline(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const doc = await prisma.inboxDocument.findUnique({ where: { id }, select: { storagePath: true, mime: true, filename: true } });
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data = await readUploadedFile(doc.storagePath).catch(() => null);
  if (!data) return NextResponse.json({ error: "File missing" }, { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": doc.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.filename)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
