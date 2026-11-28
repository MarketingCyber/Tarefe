/**
 * One block on a CRM record page (owner feedback 2026-11-28: sections were hard to tell apart). A white card with a
 * tinted title bar, so every block reads as its own unit: title (15px bold) → sub-heading (12px bold with a purple
 * mark, see CrmFormSections) → field label (12px grey) → value (14px semibold).
 */
export function Panel({
  title,
  aside,
  className = "",
  bodyClassName = "p-4",
  id,
  children,
}: {
  title: React.ReactNode;
  /** Small content at the end of the title bar (a count, a link, a button). */
  aside?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className={`overflow-hidden rounded-2xl border border-border bg-white shadow-[var(--shadow-card)] ${className}`}>
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-tint/60 px-4 py-2">
        <h2 className="text-[15px] font-bold text-purple-900">{title}</h2>
        {aside}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
