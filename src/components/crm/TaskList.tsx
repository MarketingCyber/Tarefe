import Link from "next/link";
import { CheckCircle, Circle } from "@phosphor-icons/react/dist/ssr";
import { toggleTaskStatus } from "@/lib/task-actions";
import { PRIORITY_FA } from "@/lib/status-labels";
import { getOpsI18n } from "@/lib/ops-i18n/server";
import { prisma } from "@/lib/db";
import { TaskPeople } from "@/components/crm/TaskPeople";

export interface TaskEntry {
  id: string;
  title: string;
  dueAt: Date | null;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  status: "OPEN" | "DONE";
  assignee: { name: string } | null;
  assigneeId?: string | null;
  /** The lead/contract/ticket/customer this task is about, when there is one — see /ops/tasks for how it's derived. */
  link?: { href: string; label: string } | null;
}

const PRIORITY_STYLE: Record<TaskEntry["priority"], string> = {
  LOW: "bg-tint text-secondary",
  NORMAL: "bg-tint text-purple-900",
  HIGH: "bg-warning-bg text-warning",
  URGENT: "bg-danger-bg text-danger",
};

function isOverdue(task: TaskEntry) {
  return task.status === "OPEN" && task.dueAt !== null && task.dueAt.getTime() < Date.now();
}

/**
 * One reusable list (Phase 8.4), same pattern as ActivityTimeline —
 * rendered on /ops/tasks, the lead detail page, and the ticket detail
 * page. `returnPath` tells the toggle action which page to revalidate
 * after a status flip, since the same component renders in three
 * different places.
 */
export async function TaskList({ tasks, returnPath }: { tasks: TaskEntry[]; returnPath: string }) {
  const { t, intl } = await getOpsI18n();
  // Assign / share (2026-11-28): every active staff member can be picked; shares of the listed tasks in one query.
  const [staff, shares] = await Promise.all([
    prisma.user.findMany({ where: { active: true, role: { not: "CUSTOMER" } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
    tasks.length ? prisma.taskShare.findMany({ where: { taskId: { in: tasks.map((x) => x.id) } }, select: { taskId: true, user: { select: { id: true, name: true, email: true } } } }) : [],
  ]);
  const people = staff.map((u) => ({ id: u.id, name: u.name || u.email }));
  if (tasks.length === 0) {
    return <p className="text-sm text-secondary">{t("هنوز تسکی ثبت نشده.")}</p>;
  }

  return (
    <ul className="space-y-2">
      {tasks.map((task) => (
        <li
          key={task.id}
          className={`flex items-start gap-3 rounded-xl border p-3 ${task.status === "DONE" ? "border-border bg-tint/50" : isOverdue(task) ? "border-danger/40 bg-danger-bg/40" : "border-border bg-white"}`}
        >
          <form action={toggleTaskStatus} className="mt-0.5 shrink-0">
            <input type="hidden" name="taskId" value={task.id} />
            <input type="hidden" name="nextStatus" value={task.status === "OPEN" ? "DONE" : "OPEN"} />
            <input type="hidden" name="returnPath" value={returnPath} />
            <button type="submit" className="press text-purple-600 hover:text-purple-900" aria-label={task.status === "OPEN" ? t("علامت‌گذاری به‌عنوان انجام‌شده") : t("بازگشایی مجدد")}>
              {task.status === "DONE" ? <CheckCircle size={20} weight="fill" /> : <Circle size={20} />}
            </button>
          </form>
          <div className="min-w-0 flex-1">
            <p className={`text-sm font-medium ${task.status === "DONE" ? "text-secondary line-through" : "text-purple-900"}`}>
              {task.title}
              {task.link && (
                <>
                  {" "}
                  <Link href={task.link.href} className="font-normal text-secondary hover:text-purple-600 hover:underline">
                    — {task.link.label}
                  </Link>
                </>
              )}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-secondary">
              <TaskPeople
                kind="site"
                id={task.id}
                owner={task.assigneeId ? { id: task.assigneeId, name: task.assignee?.name ?? "—" } : null}
                shared={shares.filter((s) => s.taskId === task.id).map((s) => ({ id: s.user.id, name: s.user.name || s.user.email }))}
                users={people}
                returnPath={returnPath}
              />
              {task.dueAt && (
                <span className={isOverdue(task) ? "font-semibold text-danger" : ""}>
                  {isOverdue(task) ? t("عقب‌افتاده: ") : t("سررسید: ")}
                  {task.dueAt.toLocaleDateString(intl, { calendar: "gregory" })}
                </span>
              )}
              <span className={`rounded-full px-2 py-0.5 font-medium ${PRIORITY_STYLE[task.priority]}`}>{t(PRIORITY_FA[task.priority] ?? task.priority)}</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
