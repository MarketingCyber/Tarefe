"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

/**
 * A staff member's own saved views of a CRM list (components/crm/SavedViews.tsx): the current filters / sort under a
 * name, shown as a chip on that list. Only the owner sees and deletes them.
 */
const LISTS = ["/ops/customers", "/ops/contracts", "/ops/tickets", "/ops/leads", "/ops/tasks"];

export async function saveView(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) return;
  const path = String(formData.get("path") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  const query = String(formData.get("query") ?? "").replace(/^\?/, "").slice(0, 4000);
  if (!LISTS.includes(path) || !name) return;
  const params = new URLSearchParams(query);
  params.delete("page");
  params.delete("view_id");
  await prisma.savedView.create({ data: { userId: session.user.id, path, name, query: params.toString() } });
  revalidatePath(path);
}

export async function deleteView(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) return;
  const id = String(formData.get("id") ?? "");
  const view = await prisma.savedView.findUnique({ where: { id } });
  if (!view || view.userId !== session.user.id) return;
  await prisma.savedView.delete({ where: { id } });
  revalidatePath(view.path);
}
