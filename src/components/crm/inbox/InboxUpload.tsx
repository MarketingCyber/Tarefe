"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UploadSimple } from "@phosphor-icons/react";
import { uploadToInbox } from "@/lib/crm/doc-inbox/actions";
import { useOpsI18n } from "@/lib/ops-i18n/client";

/**
 * Drop zone of the document inbox: any number of PDFs / photos, sent one by one (each request ≤ 16 MB) with a
 * running count; each is read and matched on the server as it arrives.
 */
export function InboxUpload() {
  const { t, intl } = useOpsI18n();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const fa = (n: number) => n.toLocaleString(intl);

  async function send(files: File[]) {
    if (!files.length || progress) return;
    setSummary(null);
    const sum = { matched: 0, unassigned: 0, duplicates: 0, refused: 0 };
    setProgress({ done: 0, all: files.length });
    for (let i = 0; i < files.length; i++) {
      const fd = new FormData();
      fd.append("files", files[i]);
      const r = await uploadToInbox(null, fd).catch(() => null);
      if (r?.counts) for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += r.counts[k];
      else sum.refused++;
      setProgress({ done: i + 1, all: files.length });
    }
    setProgress(null);
    setSummary(
      t("{n} فایل خوانده شد: {m} با پیشنهاد، {u} بدون صاحب، {d} تکراری{r}.", {
        n: fa(files.length),
        m: fa(sum.matched),
        u: fa(sum.unassigned),
        d: fa(sum.duplicates),
        r: sum.refused ? t("، {n} رد شد (فقط PDF یا عکس تا ۱۵ مگابایت)", { n: fa(sum.refused) }) : "",
      }),
    );
    router.refresh();
    // The AI starts reading right after the last upload's response; a second refresh picks up its progress note, and
    // from then on InboxLiveRefresh keeps the page current.
    window.setTimeout(() => router.refresh(), 2500);
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void send([...e.dataTransfer.files]);
        }}
        disabled={!!progress}
        className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
          over ? "border-purple-600 bg-tint" : "border-border-strong bg-white hover:border-purple-600"
        }`}
      >
        <UploadSimple size={28} className="text-purple-600" aria-hidden />
        <span className="text-[15px] font-bold text-purple-900">
          {progress ? t("در حال خواندن {done} از {all}…", { done: fa(progress.done), all: fa(progress.all) }) : t("نامه‌ها را این‌جا بکشید یا کلیک کنید")}
        </span>
        <span className="text-xs text-secondary">{t("PDF یا عکس، هر تعداد — هر فایل تا ۱۵ مگابایت. هر نامه خوانده و به مشتری و قراردادش وصل پیشنهاد می‌شود؛ تا کسی «ثبت» نزند چیزی ثبت نمی‌شود.")}</span>
        {progress && (
          <span className="mt-1 h-1.5 w-64 overflow-hidden rounded-full bg-tint">
            <span className="block h-full bg-purple-600 transition-[width]" style={{ width: `${(progress.done / progress.all) * 100}%` }} />
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          void send([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {summary && <p className="mt-2 text-sm font-medium text-success">{summary}</p>}
    </div>
  );
}
