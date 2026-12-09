/**
 * Progress of the one «ثبت همه مطمئن‌ها» run (filed in the background with after(): 33 letters into the old CRM take
 * minutes, longer than the 60 s proxy limit). One web process, so a module variable is enough; shown on the inbox page.
 */
export const bulk: { running: boolean; total: number; done: number; by: string; error: string | null; finishedAt: Date | null } = {
  running: false,
  total: 0,
  done: 0,
  by: "",
  error: null,
  finishedAt: null,
};

/** Claude reading uploaded letters in the background (ai.ts): a queue, a few at a time; shown on the inbox page. */
export const aiQueue: { ids: string[]; running: number; total: number; done: number; failed: number; lastError: string | null } = {
  ids: [],
  running: 0,
  total: 0,
  done: 0,
  failed: 0,
  lastError: null,
};
