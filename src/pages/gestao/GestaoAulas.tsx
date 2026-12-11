import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, ChevronDown, Loader2, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import SidePanel from "@/components/layout/SidePanel";
import { dateOnly, ddmm } from "@/lib/ptDates";
import { fileExt, fileSizeLabel } from "@/lib/fileUrl";
import { cn } from "@/lib/utils";

/**
 * Gestão · Módulos e aulas. Lista por módulo à esquerda, editor da aula à direita.
 * Campos da aula vão num rascunho (Salvar/Descartar); arquivos sobem na hora.
 */

type Module = { id: string; title: string; description: string | null; order_index: number };
type LFile = { id: string; file_name: string; file_path: string; file_size: number | null; is_reading: boolean };
type Lesson = {
  id: string;
  module_id: string;
  title: string;
  description: string | null;
  video_url: string | null;
  scheduled_date: string | null;
  start_time: string | null;
  end_time: string | null;
  event_type: string;
  mandatory_attendance: boolean;
  professor_name: string | null;
  required_reading: string | null;
  order_index: number;
  lesson_files: LFile[];
};
type Draft = {
  title: string;
  date: string;
  start: string;
  end: string;
  type: string;
  mandatory: boolean;
  prof: string;
  desc: string;
  video: string;
  reading: string;
};
type QuizRef = { id: string; lesson_id: string | null; available_from: string | null; available_until: string | null };

const NEW = "nova";
/** Mesmo padrão do Lote F: nome que começa com "Cap" ou "Leitura" é o texto da leitura. */
const READING_NAME = /^\s*(cap(\.|ítulo|itulo)?\s|cap\.|leitura\s)/i;
const TYPES: [string, string][] = [
  ["aula", "Aula"],
  ["aula_especial", "Aula especial"],
  ["aula_sincrona", "Aula síncrona"],
];
const MON = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const tag = (d: string | null) => (d ? `${d.slice(8, 10)} ${MON[Number(d.slice(5, 7)) - 1]}` : "sem data");

const toDraft = (l: Lesson | null): Draft => ({
  title: l?.title ?? "",
  date: l?.scheduled_date ?? "",
  start: l?.start_time?.slice(0, 5) ?? "",
  end: l?.end_time?.slice(0, 5) ?? "",
  type: l?.event_type ?? "aula",
  mandatory: l?.mandatory_attendance ?? true,
  prof: l?.professor_name ?? "",
  desc: l?.description ?? "",
  video: l?.video_url ?? "",
  reading: l?.required_reading ?? "",
});

function gapsOf(l: Pick<Lesson, "professor_name" | "event_type" | "required_reading" | "lesson_files">) {
  const g: string[] = [];
  if (!l.professor_name?.trim()) g.push("professor");
  if (l.event_type === "aula" && !l.required_reading?.trim()) g.push("leitura");
  if (l.required_reading?.trim() && !l.lesson_files.some((f) => f.is_reading)) g.push("texto da leitura");
  return g;
}

function storageName(fileName: string) {
  const i = fileName.lastIndexOf(".");
  const ext = i >= 0 ? fileName.slice(i).toLowerCase() : "";
  const base = (i >= 0 ? fileName.slice(0, i) : fileName)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `${base || "arquivo"}-${crypto.randomUUID()}${ext}`;
}

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("m-0 flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card px-5 py-[22px] sm:px-6", className)}>
      <legend className="-ml-1.5 px-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

export default function GestaoAulas() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [params, setParams] = useSearchParams();
  const selId = params.get("aula");
  const [modules, setModules] = useState<Module[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [quizzes, setQuizzes] = useState<QuizRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [newModuleId, setNewModuleId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(toDraft(null));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [modPanel, setModPanel] = useState<{ id: string | null; title: string; desc: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [m, l, q] = await Promise.all([
      supabase.from("modules").select("id, title, description, order_index").order("order_index"),
      supabase
        .from("lessons")
        .select(
          "id, module_id, title, description, video_url, scheduled_date, start_time, end_time, event_type, mandatory_attendance, professor_name, required_reading, order_index, lesson_files(id, file_name, file_path, file_size, is_reading)",
        )
        .order("scheduled_date", { nullsFirst: false })
        .order("order_index"),
      supabase.from("quizzes").select("id, lesson_id, available_from, available_until").not("lesson_id", "is", null),
    ]);
    setModules((m.data || []) as Module[]);
    setLessons((l.data || []) as unknown as Lesson[]);
    setQuizzes((q.data || []) as QuizRef[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Aulas da turma escolhida (pelo período); sem data aparecem sempre.
  const visible = useMemo(() => {
    const c = selectedCohort;
    return lessons.filter((l) => !c || !l.scheduled_date || (l.scheduled_date >= c.start_date && l.scheduled_date <= c.end_date));
  }, [lessons, selectedCohort]);

  const isNew = selId === NEW;
  const selected = isNew ? null : (visible.find((l) => l.id === selId) ?? null);
  const current = selected ?? (selId ? null : (visible.find((l) => !l.scheduled_date || l.scheduled_date >= new Date().toLocaleDateString("en-CA")) ?? visible[0] ?? null));
  const editing: Lesson | null = isNew ? null : current;
  const moduleOf = isNew ? modules.find((m) => m.id === newModuleId) ?? modules[0] : modules.find((m) => m.id === editing?.module_id);

  useEffect(() => {
    setDraft(toDraft(editing));
    setConfirmDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, isNew]);

  const original = toDraft(editing);
  const dirty = isNew ? !!draft.title.trim() : JSON.stringify(draft) !== JSON.stringify(original);

  function select(id: string) {
    if (dirty && !window.confirm("Você tem alterações não salvas nesta aula. Descartar?")) return;
    const next = new URLSearchParams(params);
    next.set("aula", id);
    setParams(next, { replace: false });
  }
  function back() {
    const next = new URLSearchParams(params);
    next.delete("aula");
    setParams(next);
  }

  const files = editing?.lesson_files ?? [];
  const liveGaps = gapsOf({
    professor_name: draft.prof,
    event_type: draft.type,
    required_reading: draft.reading,
    lesson_files: files,
  });
  const readingFile = files.find((f) => f.is_reading);
  const quiz = editing ? quizzes.find((q) => q.lesson_id === editing.id) : undefined;
  const allGaps = visible.filter((l) => gapsOf(l).length > 0).length;

  async function save() {
    if (!draft.title.trim()) {
      toast.error("Dê um título para a aula.");
      return;
    }
    if (draft.start && draft.end && draft.end <= draft.start) {
      toast.error("O horário de fim precisa ser depois do início.");
      return;
    }
    if (draft.video && !/^https?:\/\//i.test(draft.video.trim())) {
      toast.error("O vídeo precisa ser um link que começa com https://");
      return;
    }
    setSaving(true);
    const row = {
      title: draft.title.trim(),
      description: draft.desc.trim() || null,
      video_url: draft.video.trim() || null,
      scheduled_date: draft.date || null,
      start_time: draft.start || null,
      end_time: draft.end || null,
      event_type: draft.type,
      mandatory_attendance: draft.mandatory,
      professor_name: draft.prof.trim() || null,
      required_reading: draft.reading.trim() || null,
    };
    let id = editing?.id;
    if (isNew) {
      const mod = moduleOf;
      if (!mod) {
        setSaving(false);
        toast.error("Crie um módulo antes da primeira aula.");
        return;
      }
      const { data, error } = await supabase
        .from("lessons")
        .insert({ ...row, module_id: mod.id, order_index: lessons.filter((l) => l.module_id === mod.id).length })
        .select("id")
        .single();
      if (error || !data) {
        setSaving(false);
        toast.error("Não foi possível criar a aula", { description: error?.message });
        return;
      }
      id = data.id;
    } else if (id) {
      const { error } = await supabase.from("lessons").update(row).eq("id", id);
      if (error) {
        setSaving(false);
        toast.error("Não foi possível salvar", { description: error.message });
        return;
      }
    }
    // Evento do calendário ligado à aula (o portal antigo e outros relatórios ainda leem).
    if (id) {
      if (row.scheduled_date) {
        const ev = {
          title: row.title,
          description: row.description,
          event_date: row.scheduled_date,
          event_type: row.event_type,
          start_time: row.start_time,
        };
        const { data: existing } = await supabase.from("calendar_events").select("id").eq("lesson_id", id).maybeSingle();
        if (existing) await supabase.from("calendar_events").update(ev).eq("id", existing.id);
        else if (user) await supabase.from("calendar_events").insert({ ...ev, created_by: user.id, lesson_id: id });
      } else {
        await supabase.from("calendar_events").delete().eq("lesson_id", id);
      }
    }
    await load();
    setSaving(false);
    toast.success(isNew ? "Aula criada" : "Aula salva");
    if (isNew && id) {
      const next = new URLSearchParams(params);
      next.set("aula", id);
      setParams(next, { replace: true });
    }
  }

  async function deleteLesson() {
    if (!editing) return;
    const [{ count: att }, { count: conf }] = await Promise.all([
      supabase.from("attendance_records").select("id", { count: "exact", head: true }).eq("lesson_id", editing.id),
      supabase.from("reading_confirmations").select("id", { count: "exact", head: true }).eq("lesson_id", editing.id),
    ]);
    if ((att ?? 0) > 0 || (conf ?? 0) > 0 || quiz) {
      toast.error("Esta aula não pode ser excluída", {
        description: "Ela já tem presenças, leituras confirmadas ou questionário. Excluir apagaria o histórico dos alunos.",
      });
      setConfirmDelete(false);
      return;
    }
    if (files.length) await supabase.storage.from("course-files").remove(files.map((f) => f.file_path));
    await supabase.from("lesson_files").delete().eq("lesson_id", editing.id);
    await supabase.from("calendar_events").delete().eq("lesson_id", editing.id);
    const { error } = await supabase.from("lessons").delete().eq("id", editing.id);
    if (error) {
      toast.error("Não foi possível excluir", { description: error.message });
      return;
    }
    toast.success("Aula excluída");
    await load();
    back();
  }

  async function upload(list: FileList | File[]) {
    if (!editing) return;
    const arr = Array.from(list);
    if (!arr.length) return;
    setUploading(true);
    for (const file of arr) {
      if (file.size > 50 * 1024 * 1024) {
        toast.error(`"${file.name}" tem mais de 50 MB.`);
        continue;
      }
      const path = `lessons/${editing.id}/${storageName(file.name)}`;
      const { error: upErr } = await supabase.storage.from("course-files").upload(path, file);
      if (upErr) {
        toast.error(`Não foi possível enviar "${file.name}"`, { description: upErr.message });
        continue;
      }
      // Arquivo com cara de texto ("Cap. 01 - ...", "Leitura 02 _ ...") numa aula com leitura
      // ainda sem texto marcado já entra marcado. Slides ("02. Bibliologia.pdf") não.
      const makeReading =
        !!editing.required_reading && !editing.lesson_files.some((f) => f.is_reading) && READING_NAME.test(file.name) && arr.filter((f) => READING_NAME.test(f.name)).length === 1;
      const { error } = await supabase.from("lesson_files").insert({
        lesson_id: editing.id,
        file_name: file.name,
        file_path: path,
        file_type: file.type,
        file_size: file.size,
        is_reading: makeReading,
      });
      if (error) {
        await supabase.storage.from("course-files").remove([path]);
        toast.error(`"${file.name}" foi enviado, mas não pôde ser registrado`, { description: error.message });
      }
    }
    setUploading(false);
    await load();
  }

  async function toggleReading(f: LFile) {
    if (!editing) return;
    // Só um arquivo é o texto da leitura.
    if (!f.is_reading) await supabase.from("lesson_files").update({ is_reading: false }).eq("lesson_id", editing.id);
    const { error } = await supabase.from("lesson_files").update({ is_reading: !f.is_reading }).eq("id", f.id);
    if (error) toast.error("Não foi possível marcar", { description: error.message });
    await load();
  }

  async function removeFile(f: LFile) {
    if (!window.confirm(`Remover "${f.file_name}" da aula?`)) return;
    await supabase.storage.from("course-files").remove([f.file_path]);
    const { error } = await supabase.from("lesson_files").delete().eq("id", f.id);
    if (error) toast.error("Não foi possível remover", { description: error.message });
    await load();
  }

  async function saveModule() {
    if (!modPanel || !modPanel.title.trim() || !user) return;
    const row = { title: modPanel.title.trim(), description: modPanel.desc.trim() || null };
    const { error } = modPanel.id
      ? await supabase.from("modules").update(row).eq("id", modPanel.id)
      : await supabase.from("modules").insert({ ...row, created_by: user.id, order_index: (modules.at(-1)?.order_index ?? -1) + 1 });
    if (error) {
      toast.error("Não foi possível salvar o módulo", { description: error.message });
      return;
    }
    toast.success(modPanel.id ? "Módulo salvo" : "Módulo criado");
    setModPanel(null);
    await load();
  }

  async function deleteModule(id: string) {
    if (lessons.some((l) => l.module_id === id)) {
      toast.error("Só dá para excluir um módulo sem aulas.");
      return;
    }
    if (!window.confirm("Excluir este módulo?")) return;
    const { error } = await supabase.from("modules").delete().eq("id", id);
    if (error) toast.error("Não foi possível excluir", { description: error.message });
    setModPanel(null);
    await load();
  }

  function newLesson() {
    if (dirty && !window.confirm("Você tem alterações não salvas nesta aula. Descartar?")) return;
    setNewModuleId(editing?.module_id ?? modules.at(-1)?.id ?? null);
    const next = new URLSearchParams(params);
    next.set("aula", NEW);
    setParams(next);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-24 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  /* ── Lista ── */
  const modNumber = new Map(modules.map((m, i) => [m.id, i + 1]));
  const list = (
    <nav aria-label="Módulos e aulas" className={cn("flex min-w-0 flex-col gap-4 px-5 py-6 lg:border-r lg:border-border", selId && "hidden lg:flex")}>
      <div role="group" aria-label="Filtro" className="flex rounded-[10px] border border-input bg-card p-[3px]">
        {[false, true].map((g) => (
          <button
            key={String(g)}
            type="button"
            aria-pressed={onlyGaps === g}
            onClick={() => setOnlyGaps(g)}
            className={cn(
              "flex h-[34px] flex-1 items-center justify-center gap-1.5 rounded-[7px] text-[13px] font-medium transition-colors",
              onlyGaps === g ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary",
            )}
          >
            {g ? "Com pendências" : "Todas"}
            {g && <span className="font-mono text-[11px]">{allGaps}</span>}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {modules.map((m, mi) => {
          const rows = visible.filter((l) => l.module_id === m.id && (!onlyGaps || gapsOf(l).length > 0));
          if (onlyGaps && rows.length === 0) return null;
          const open = !closed.has(m.id);
          return (
            <div key={m.id} className={cn(mi > 0 && "border-t border-border")}>
              <div className="group flex items-center">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setClosed((s) => (s.has(m.id) ? new Set([...s].filter((x) => x !== m.id)) : new Set([...s, m.id])))}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-3.5 pl-4 pr-1 text-left"
                >
                  <span className="w-[22px] shrink-0 font-mono text-[11px] text-gold-ink">M{modNumber.get(m.id)}</span>
                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{m.title}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{visible.filter((l) => l.module_id === m.id).length}</span>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-ink-4 transition-transform", !open && "-rotate-90")} />
                </button>
                <button
                  type="button"
                  aria-label={`Editar módulo ${m.title}`}
                  onClick={() => setModPanel({ id: m.id, title: m.title, desc: m.description || "" })}
                  className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-4 opacity-100 hover:bg-secondary hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
              {open && (
                <div className="px-1.5 pb-2">
                  {rows.length === 0 && <p className="m-0 px-2.5 pb-2 text-[12.5px] text-muted-foreground">Nenhuma aula nesta turma.</p>}
                  {rows.map((l) => {
                    const g = gapsOf(l);
                    const on = current?.id === l.id && !isNew;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        aria-current={on ? "true" : undefined}
                        onClick={() => select(l.id)}
                        className={cn("flex w-full gap-2.5 rounded-lg px-2.5 py-[9px] text-left transition-colors", on ? "bg-[#F1EEE7]" : "hover:bg-[#FBFAF7]")}
                      >
                        <span className="w-10 shrink-0 font-mono text-[10.5px] leading-[1.5] text-muted-foreground">{tag(l.scheduled_date)}</span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-[13.5px] font-medium leading-[1.3]">{l.title}</span>
                          <span className={cn("flex items-center gap-1.5 text-[11.5px]", g.length ? "text-gold-ink" : "text-primary")}>
                            {g.length ? <span className="h-1.5 w-1.5 rounded-full bg-gold" /> : <Check className="h-3 w-3" strokeWidth={2.5} />}
                            {g.length ? `falta ${g.join(", ")}` : l.event_type === "aula_especial" ? "aula especial" : "completa"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {modules.length === 0 && <p className="m-0 p-4 text-sm text-muted-foreground">Nenhum módulo ainda. Comece criando um.</p>}
      </div>
      <p className="m-0 px-1 text-[12.5px] leading-normal text-muted-foreground">“Com pendências” mostra aulas sem professor, sem leitura ou com a leitura sem o texto marcado.</p>
    </nav>
  );

  /* ── Editor ── */
  const editor =
    editing || isNew ? (
      <section className={cn("relative flex min-w-0 flex-col gap-[22px] px-5 pb-28 pt-6 sm:px-8 lg:px-12 lg:pt-8", !selId && "hidden lg:flex")}>
        <button type="button" onClick={back} className="flex items-center gap-1.5 self-start text-sm text-ink-3 lg:hidden">
          <ArrowLeft className="h-4 w-4" />
          Módulos e aulas
        </button>
        <div className="flex flex-col gap-2">
          {isNew ? (
            <label className="flex items-center gap-2 font-mono text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">
              Módulo
              <select
                value={moduleOf?.id ?? ""}
                onChange={(e) => setNewModuleId(e.target.value)}
                className="h-8 rounded-md border border-input bg-card px-2 font-sans text-[13px] normal-case tracking-normal text-foreground"
              >
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    M{modNumber.get(m.id)} · {m.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">
              Módulo {moduleOf ? modNumber.get(moduleOf.id) : ""} · {moduleOf?.title}
            </span>
          )}
          <textarea
            rows={1}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value.replace(/\n/g, " ") })}
            aria-label="Título da aula"
            placeholder="Título da aula"
            className="w-full resize-none border-0 border-b border-dashed border-transparent bg-transparent p-0 text-[30px] font-light leading-[1.15] tracking-[-0.025em] text-foreground outline-none [field-sizing:content] placeholder:text-ink-4 hover:border-input focus:border-input sm:text-[40px]"
          />
        </div>

        {liveGaps.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] bg-[#F7EEDC] px-4 py-3 text-[13.5px] text-[#5B4312]">
            <span className="font-semibold">Falta para ficar completa:</span>
            {liveGaps.map((g) => (
              <span key={g} className="rounded-full border border-[#E6D3AC] bg-white px-2 py-[3px] font-mono text-[11.5px]">
                {g}
              </span>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-[10px] bg-[#E6EAF2] px-4 py-3 text-[13.5px] text-primary">
            <Check className="h-4 w-4" strokeWidth={2.5} />
            Aula completa para os alunos.
          </div>
        )}

        <Section title="Quando">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <label className={labelCls}>
              Data
              <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className={field} />
            </label>
            <label className={labelCls}>
              Início
              <input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} className={field} />
            </label>
            <label className={labelCls}>
              Fim
              <input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} className={field} />
            </label>
          </div>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
            <div role="group" aria-label="Tipo" className="flex self-start rounded-[10px] border border-input p-[3px]">
              {TYPES.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={draft.type === v}
                  onClick={() => setDraft({ ...draft, type: v, mandatory: v === "aula" ? draft.mandatory : false })}
                  className={cn("h-[34px] rounded-[7px] px-3 text-[13px] font-medium sm:px-3.5", draft.type === v ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.mandatory}
              onClick={() => setDraft({ ...draft, mandatory: !draft.mandatory })}
              className="flex items-center gap-3 py-1 text-left"
            >
              <span className={cn("h-6 w-11 rounded-full p-0.5 transition-colors", draft.mandatory ? "bg-primary" : "bg-[#C9C3B5]")}>
                <span className={cn("block h-5 w-5 rounded-full bg-white transition-transform", draft.mandatory && "translate-x-5")} />
              </span>
              <span className="flex flex-col">
                <span className="text-sm font-medium">Presença obrigatória</span>
                <span className="text-xs text-muted-foreground">{draft.mandatory ? "Conta no percentual de presença" : "Não conta no percentual"}</span>
              </span>
            </button>
          </div>
          <span className="text-[12.5px] text-muted-foreground">
            A aula entra sozinha no calendário da turma. Registro de presença aberto 30 min antes do início até 2 h depois do fim.
          </span>
        </Section>

        <Section title="Conteúdo">
          <label className={labelCls}>
            Professor
            <input type="text" value={draft.prof} onChange={(e) => setDraft({ ...draft, prof: e.target.value })} placeholder="Ex.: Prof. João Silva" className={field} />
          </label>
          <label className={labelCls}>
            Descrição
            <textarea
              rows={3}
              value={draft.desc}
              onChange={(e) => setDraft({ ...draft, desc: e.target.value })}
              placeholder="O que os alunos vão estudar nesta aula"
              className={cn(field, "h-auto resize-y py-2.5 leading-relaxed")}
            />
          </label>
          <label className={labelCls}>
            <span>
              Vídeo complementar <span className="font-normal text-muted-foreground">(opcional)</span>
            </span>
            <input type="url" value={draft.video} onChange={(e) => setDraft({ ...draft, video: e.target.value })} placeholder="https://youtube.com/watch?v=…" className={field} />
          </label>
          {!draft.video && (
            <span className="-mt-2 text-[12.5px] text-muted-foreground">Um vídeo de apoio sobre o tema, como um link do YouTube. Ele abre dentro do portal.</span>
          )}
        </Section>

        <Section title="Leitura obrigatória e materiais">
          <label className={labelCls}>
            Referência da leitura
            <input
              type="text"
              value={draft.reading}
              onChange={(e) => setDraft({ ...draft, reading: e.target.value })}
              placeholder="Ex.: Grudem, Teologia Sistemática — cap. 36"
              className={field}
            />
          </label>
          {readingFile ? (
            <span className="flex items-center gap-2 text-[13px] text-primary">
              <Check className="h-4 w-4" strokeWidth={2.5} />
              Os alunos baixam “{readingFile.file_name}” na aba Leitura.
            </span>
          ) : draft.reading.trim() ? (
            <span className="text-[13px] text-gold-ink">Marque abaixo qual arquivo é o texto da leitura, para ele aparecer na aba Leitura.</span>
          ) : null}
          {isNew ? (
            <p className="m-0 rounded-[10px] border border-dashed border-[#C9C3B5] bg-[#FBFAF7] p-4 text-[13.5px] text-muted-foreground">
              Salve a aula para enviar os arquivos.
            </p>
          ) : (
            <>
              <div className="rounded-[10px] border border-border">
                {files.map((f, i) => (
                  <div key={f.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 pl-3.5 pr-2.5", i > 0 && "border-t border-line-soft")}>
                    <span className="w-[38px] shrink-0 font-mono text-[10.5px] uppercase text-gold-ink">{fileExt(f.file_name)}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[13.5px] font-medium">{f.file_name}</span>
                      {f.file_size ? <span className="font-mono text-[11px] text-muted-foreground">{fileSizeLabel(f.file_size)}</span> : null}
                    </span>
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-pressed={f.is_reading}
                        onClick={() => void toggleReading(f)}
                        className={cn(
                          "flex h-[34px] items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors",
                          f.is_reading ? "border-gold bg-[#F7EEDC] text-[#6B4E17]" : "border-input bg-card text-ink-2 hover:bg-secondary",
                        )}
                      >
                        {f.is_reading && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                        {f.is_reading ? "Texto da leitura" : "Marcar como leitura"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remover ${f.file_name}`}
                        onClick={() => void removeFile(f)}
                        className="flex h-[34px] w-[34px] items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </span>
                  </div>
                ))}
                {files.length === 0 && <p className="m-0 p-4 text-[13.5px] text-muted-foreground">Nenhum arquivo ainda.</p>}
              </div>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void upload(e.dataTransfer.files);
                }}
                disabled={uploading}
                className={cn(
                  "flex min-h-[72px] flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-[10px] border-[1.5px] border-dashed px-4 py-3 text-sm text-ink-2 transition-colors",
                  dragOver ? "border-primary bg-[#E6EAF2]" : "border-[#C9C3B5] bg-[#FBFAF7] hover:bg-secondary",
                )}
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploading ? "Enviando…" : "Arraste arquivos ou clique para enviar"}
                <span className="font-mono text-[11.5px] text-muted-foreground">PDF, Word, PowerPoint, MP3</span>
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.mp3,.m4a,.xls,.xlsx,.txt,.epub,image/*"
                onChange={(e) => {
                  if (e.target.files) void upload(e.target.files);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </Section>

        {!isNew && editing && (
          <Section title="Questionário" className="sm:flex-row sm:items-center sm:justify-between">
            {quiz ? (
              <>
                <span className="text-sm">
                  Questionário da aula ·{" "}
                  <span className="text-ink-3">
                    {quiz.available_from ? `abre ${ddmm(new Date(quiz.available_from))}` : "sem abertura"}
                    {quiz.available_until ? ` · fecha ${ddmm(new Date(quiz.available_until))}` : ""}
                  </span>
                </span>
                <Link to={`/gestao/questionarios?quiz=${quiz.id}`} className="flex h-[38px] items-center self-start rounded-lg border border-input bg-card px-3.5 text-[13px] text-ink-2 hover:bg-secondary">
                  Editar questionário
                </Link>
              </>
            ) : (
              <>
                <span className="text-sm text-ink-3">Esta aula ainda não tem questionário.</span>
                <Link to={`/gestao/questionarios?novo=1&aula=${editing.id}`} className="flex h-[38px] items-center self-start rounded-lg border border-input bg-card px-3.5 text-[13px] text-ink-2 hover:bg-secondary">
                  Criar questionário
                </Link>
              </>
            )}
          </Section>
        )}

        {!isNew && editing && (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
            {confirmDelete ? (
              <span className="flex flex-wrap items-center gap-2.5 text-[13.5px]">
                Excluir “{editing.title}” e os arquivos dela?
                <button type="button" onClick={() => void deleteLesson()} className="h-9 rounded-lg bg-destructive px-3.5 text-[13px] font-medium text-white">
                  Excluir
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="h-9 rounded-lg border border-input bg-card px-3.5 text-[13px] text-ink-2">
                  Cancelar
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-[13px] text-destructive hover:underline">
                <Trash2 className="h-3.5 w-3.5" />
                Excluir aula
              </button>
            )}
          </div>
        )}

        {(dirty || isNew) && (
          <div className="sticky bottom-[84px] z-10 flex lg:bottom-6 flex-wrap items-center justify-between gap-3 rounded-xl bg-sidebar px-5 py-3.5 text-[#E9E4D8] shadow-lg sm:pl-[22px]">
            <span className="text-sm">{isNew ? "Aula nova, ainda não salva." : "Você tem alterações não salvas nesta aula."}</span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => (isNew ? back() : setDraft(original))}
                className="h-10 rounded-lg border border-[#3C4F78] px-3.5 text-[13.5px] text-[#E9E4D8] hover:bg-white/5"
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="flex h-10 items-center gap-2 rounded-lg bg-gold px-[18px] text-[13.5px] font-semibold text-sidebar hover:bg-[#D3A757] disabled:opacity-70"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {isNew ? "Criar aula" : "Salvar aula"}
              </button>
            </span>
          </div>
        )}
      </section>
    ) : (
      <section className="hidden items-center justify-center p-12 text-sm text-muted-foreground lg:flex">
        {modules.length ? "Escolha uma aula na lista ou crie uma nova." : "Crie o primeiro módulo para começar."}
      </section>
    );

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-8 lg:pl-5 lg:pr-12">
        <div className="flex flex-col">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{selectedCohort ? selectedCohort.name : "Todas as turmas"}</span>
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.01em]">Módulos e aulas</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/gestao/importar?tipo=lessons" className="hidden h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary sm:flex">
            <Upload className="h-4 w-4" />
            Importar planilha
          </Link>
          <button
            type="button"
            onClick={() => setModPanel({ id: null, title: "", desc: "" })}
            className="h-10 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary"
          >
            Novo módulo
          </button>
          <button
            type="button"
            onClick={newLesson}
            disabled={!modules.length}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Nova aula
          </button>
        </div>
      </div>
      <div className="grid flex-grow grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)]">
        {list}
        {editor}
      </div>

      <SidePanel
        open={!!modPanel}
        onOpenChange={(o) => !o && setModPanel(null)}
        label={modPanel?.id ? "Editar módulo" : "Novo módulo"}
        footer={
          <div className="flex items-center justify-between gap-3">
            {modPanel?.id ? (
              <button type="button" onClick={() => void deleteModule(modPanel.id!)} className="flex items-center gap-1.5 text-[13px] text-destructive hover:underline">
                <Trash2 className="h-3.5 w-3.5" />
                Excluir módulo
              </button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <button type="button" onClick={() => setModPanel(null)} className="h-10 rounded-lg border border-input bg-card px-4 text-[13.5px] text-ink-2 hover:bg-secondary">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void saveModule()}
                disabled={!modPanel?.title.trim()}
                className="h-10 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440] disabled:opacity-50"
              >
                {modPanel?.id ? "Salvar" : "Criar módulo"}
              </button>
            </span>
          </div>
        }
      >
        {modPanel && (
          <div className="flex flex-col gap-4 px-5 pb-6 sm:px-8">
            <label className={labelCls}>
              Nome do módulo
              <input autoFocus value={modPanel.title} onChange={(e) => setModPanel({ ...modPanel, title: e.target.value })} placeholder="Ex.: Cristologia" className={field} />
            </label>
            <label className={labelCls}>
              Descrição <span className="font-normal text-muted-foreground">(opcional)</span>
              <textarea
                rows={4}
                value={modPanel.desc}
                onChange={(e) => setModPanel({ ...modPanel, desc: e.target.value })}
                className={cn(field, "h-auto resize-y py-2.5 leading-relaxed")}
              />
            </label>
            {!modPanel.id && <span className="text-[12.5px] text-muted-foreground">O módulo entra no fim da lista.</span>}
          </div>
        )}
      </SidePanel>
    </div>
  );
}
