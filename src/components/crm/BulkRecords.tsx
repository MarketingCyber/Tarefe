import { BULK_FORM } from "@/lib/crm/bulk-form";
import { BulkTaskBar, SelectAllTasks } from "@/components/crm/BulkTaskBar";
import { assignableUsers, writeMode } from "@/lib/dynamics/write";

/**
 * Tick boxes + one bar for assigning / sharing several leads, customers, contracts or tickets at once (2026-12-11,
 * owner: «assign and share options for the others too, as in the old Dynamics»). Dynamics moves / shares their calls,
 * appointments and tickets along by its own rules. Nothing shows while writing to the old CRM is off.
 */
export function TickAllCell() {
  if (writeMode() === "off") return null;
  return (
    <th className="w-8 px-2 py-3">
      <SelectAllTasks />
    </th>
  );
}

export function TickCell({ entity, id }: { entity: string; id: string }) {
  if (writeMode() === "off") return null;
  return (
    <td className="w-8 px-2 py-3 align-top">
      <input type="checkbox" name="ids" value={`${entity}:${id}`} form={BULK_FORM} aria-label="✓" className="mt-0.5 size-4 accent-purple-600" />
    </td>
  );
}

export async function RecordsBulkBar({ returnPath }: { returnPath: string }) {
  const mode = writeMode();
  if (mode === "off") return null;
  return <BulkTaskBar users={await assignableUsers()} returnPath={returnPath} dry={mode === "dry"} records />;
}
