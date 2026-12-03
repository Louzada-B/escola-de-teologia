import { useEffect, useState } from "react";
import { Check, Download, Loader2 } from "lucide-react";
import SidePanel from "@/components/layout/SidePanel";
import { supabase } from "@/integrations/supabase/client";
import { dateOnly, ddmm, hm, shortDay } from "@/lib/ptDates";
import type { Lesson } from "@/hooks/useStudentPainel";

type FileRow = { id: string; file_name: string; file_path: string; file_type: string | null; file_size: number | null };

const sizeLabel = (b: number | null) => {
  if (!b) return "";
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
};
const extOf = (name: string) => (name.split(".").pop() || "arq").slice(0, 4).toUpperCase();

/** Gaveta "Leitura obrigatória": texto da aula, arquivo para baixar e a confirmação. */
export default function ReadingDrawer({
  lesson,
  open,
  onOpenChange,
  onConfirm,
  saving,
}: {
  lesson: Lesson | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: () => void;
  saving: boolean;
}) {
  const [files, setFiles] = useState<FileRow[] | null>(null);

  useEffect(() => {
    if (!open || !lesson) return;
    setFiles(null);
    supabase
      .from("lesson_files")
      .select("id, file_name, file_path, file_type, file_size, is_reading")
      .eq("lesson_id", lesson.id)
      .then(({ data }) => {
        const all = (data || []) as (FileRow & { is_reading: boolean | null })[];
        const reading = all.filter((f) => f.is_reading);
        setFiles(reading);
      });
  }, [open, lesson]);

  if (!lesson) return null;
  const d = dateOnly(lesson.scheduled_date!);
  const deadline = `${shortDay(d).split(",")[0].toLowerCase()}, ${ddmm(d)}${lesson.start_time ? `, ${hm(lesson.start_time)}` : ""}`;

  return (
    <SidePanel open={open} onOpenChange={onOpenChange} label="Leitura obrigatória">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="m-0 text-[26px] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[30px]">{lesson.required_reading}</h2>
          <span className="text-sm text-ink-4">
            Para a aula de {shortDay(d).toLowerCase()} · {lesson.title}
          </span>
        </div>

        {files === null ? (
          <div className="h-[78px] animate-pulse rounded-[10px] border border-border bg-subtle" />
        ) : (
          files.map((f) => (
            <div key={f.id} className="flex items-center gap-3.5 rounded-[10px] border border-border px-4 py-3.5">
              <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded border border-border bg-[#FAF8F4] font-mono text-[10px] text-gold-ink">
                {extOf(f.file_name)}
              </span>
              <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                <span className="truncate text-sm font-medium leading-snug">{f.file_name}</span>
                <span className="font-mono text-[11.5px] text-muted-foreground">
                  {[extOf(f.file_name), sizeLabel(f.file_size)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <a
                href={supabase.storage.from("course-files").getPublicUrl(f.file_path).data.publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={f.file_name}
                className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-sm text-ink-2 transition-colors hover:bg-secondary"
              >
                <Download className="h-[15px] w-[15px]" />
                <span className="hidden sm:inline">Baixar texto</span>
              </a>
            </div>
          ))
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-[14.5px] font-semibold">Confirme até o início da aula: {deadline}</span>
          <p className="m-0 text-[13.5px] leading-[1.55] text-ink-3">
            Depois do início da aula não é mais possível confirmar. Confirmar antes é o ideal, mas o percentual só muda depois que a
            aula acontecer.
          </p>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving}
            className="flex h-12 flex-grow items-center justify-center gap-2.5 rounded-lg bg-primary text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-70"
          >
            {saving ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : <Check className="h-[17px] w-[17px]" strokeWidth={2.2} />}
            Confirmo que li
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-12 rounded-lg border border-input bg-card px-[18px] text-[15px] text-ink-2 transition-colors hover:bg-secondary"
          >
            Agora não
          </button>
        </div>
      </div>
    </SidePanel>
  );
}
