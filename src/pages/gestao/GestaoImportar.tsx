import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import {
  KINDS,
  TEMPLATE_NOTES,
  downloadErrors,
  downloadTemplate,
  fold,
  readSheet,
  toLesson,
  toModule,
  toQuestion,
  toQuiz,
  validate,
  type Kind,
  type Lookups,
  type Row,
} from "@/lib/importSheets";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";

/**
 * Gestão · Importar dados (Configuração). Planilha → conferência linha a linha →
 * grava só as linhas prontas. Módulos, aulas, questionários e perguntas.
 * Turmas, alunos e eventos não entram aqui: turma se cria em Turmas, aluno entra
 * pelo convite em Alunos (que manda a senha), e a formatura fica em Turmas.
 */

type Stage = { file: string; rows: { line: number; cells: Record<string, string> }[] } | null;
type Done = { ok: number; failed: Row[] } | null;
const DONE_WORD: Record<Kind, [string, string]> = {
  modulos: ["módulo importado", "módulos importados"],
  aulas: ["aula importada", "aulas importadas"],
  questionarios: ["questionário importado", "questionários importados"],
  perguntas: ["pergunta importada", "perguntas importadas"],
};

export default function GestaoImportar() {
  const { user } = useAuth();
  const [kind, setKind] = useState<Kind>("aulas");
  const [lk, setLk] = useState<Lookups | null>(null);
  const [stage, setStage] = useState<Stage>(null);
  const [onlyErr, setOnlyErr] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [done, setDone] = useState<Done>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cfg = KINDS[kind];

  const loadLookups = useCallback(async () => {
    const [m, l, q, r, qq] = await Promise.all([
      supabase.from("modules").select("id, title, order_index"),
      fetchAll(() => supabase.from("lessons").select("id, title, module_id, scheduled_date, end_time").order("id")),
      fetchAll(() => supabase.from("quizzes").select("id, title").order("id")),
      // Sem paginar, respostas além das 1.000 primeiras sumiam e um questionário já respondido podia ser sobrescrito.
      fetchAll(() => supabase.from("quiz_responses").select("quiz_id").order("id")),
      fetchAll(() => supabase.from("quiz_questions").select("quiz_id, order_index").order("id")),
    ]);
    const answered = new Set((r.data || []).map((x) => x.quiz_id));
    const maxOrder = new Map<string, number>();
    (qq.data || []).forEach((x) => maxOrder.set(x.quiz_id, Math.max(maxOrder.get(x.quiz_id) ?? -1, x.order_index ?? 0)));
    setLk({
      modules: (m.data || []) as Lookups["modules"],
      lessons: (l.data || []) as Lookups["lessons"],
      quizzes: (q.data || []).map((x) => ({ id: x.id, title: x.title, answered: answered.has(x.id), questions: (maxOrder.get(x.id) ?? -1) + 1 })),
    });
  }, []);

  useEffect(() => {
    void loadLookups();
  }, [loadLookups]);

  const rows: Row[] = useMemo(() => {
    if (!stage || !lk) return [];
    const batch = stage.rows.map((r) => r.cells);
    return stage.rows.map((r) => ({ ...r, ...validate(kind, r.cells, lk, batch) }));
  }, [stage, lk, kind]);
  const okRows = rows.filter((r) => !r.error);
  const errRows = rows.filter((r) => r.error);
  const shown = onlyErr ? errRows : rows;

  const pickKind = (k: Kind) => {
    setKind(k);
    setStage(null);
    setDone(null);
    setOnlyErr(false);
  };

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return toast.error("Envie uma planilha .xlsx, .xls ou .csv.");
    try {
      const { rows: data, missing } = readSheet(await f.arrayBuffer(), kind);
      if (missing.length) return toast.error("A planilha não tem as colunas obrigatórias", { description: `Falta: ${missing.join(", ")}. Baixe o modelo para ver os nomes certos.` });
      if (!data.length) return toast.error("A planilha está vazia.");
      if (data.length > 500) return toast.error("Planilha grande demais", { description: "Importe no máximo 500 linhas por vez." });
      setDone(null);
      setOnlyErr(false);
      setStage({ file: f.name, rows: data.map((cells, i) => ({ line: i + 2, cells })) });
    } catch {
      toast.error("Não foi possível ler a planilha", { description: "Confira se o arquivo abre no Excel ou no Google Planilhas." });
    }
  }

  const applyFix = (line: number) => {
    if (!stage) return;
    const r = rows.find((x) => x.line === line);
    if (!r?.fix) return;
    const fix = r.fix;
    setStage({ ...stage, rows: stage.rows.map((x) => (x.line === line ? { ...x, cells: { ...x.cells, [fix.col]: fix.value } } : x)) });
  };

  async function runImport() {
    if (!lk || !user || !okRows.length || busy !== null) return;
    setBusy(0);
    const failed: Row[] = [...errRows];
    let ok = 0;
    let nextModuleOrder = lk.modules.reduce((a, m) => Math.max(a, (m as { order_index?: number }).order_index ?? 0), -1) + 1;
    const lessonsPerModule = new Map<string, number>();
    lk.lessons.forEach((l) => lessonsPerModule.set(l.module_id, (lessonsPerModule.get(l.module_id) ?? 0) + 1));
    const qOrder = new Map(lk.quizzes.map((q) => [q.id, q.questions]));

    for (let i = 0; i < okRows.length; i++) {
      const r = okRows[i];
      let error: string | null = null;
      try {
        if (kind === "modulos") {
          const row = toModule(r.cells, nextModuleOrder, user.id);
          const res = await supabase.from("modules").insert(row);
          if (res.error) error = res.error.message;
          else if (!r.cells.order) nextModuleOrder++;
        } else if (kind === "aulas") {
          const row = toLesson(r.cells, lk);
          const order = lessonsPerModule.get(row.module_id) ?? 0;
          const res = await supabase.from("lessons").insert({ ...row, order_index: order }).select("id").single();
          if (res.error) error = res.error.message;
          else {
            lessonsPerModule.set(row.module_id, order + 1);
            // Mesmo evento de calendário que a tela de Módulos e aulas cria.
            if (row.scheduled_date)
              await supabase.from("calendar_events").insert({
                title: row.title,
                description: row.description,
                event_date: row.scheduled_date,
                event_type: row.event_type,
                start_time: row.start_time,
                lesson_id: res.data.id,
                created_by: user.id,
              });
          }
        } else if (kind === "questionarios") {
          const res = await supabase.from("quizzes").insert(toQuiz(r.cells, lk, user.id));
          if (res.error) error = res.error.message;
        } else {
          const quiz = lk.quizzes.find((q) => fold(q.title) === fold(r.cells.quiz))!;
          const order = qOrder.get(quiz.id) ?? 0;
          const res = await supabase.from("quiz_questions").insert(toQuestion(r.cells, quiz.id, order));
          if (res.error) error = res.error.message;
          else qOrder.set(quiz.id, order + 1);
        }
      } catch (e) {
        error = e instanceof Error ? e.message : "Erro desconhecido";
      }
      if (error) failed.push({ ...r, error: `Não gravou: ${error}` });
      else ok++;
      setBusy(Math.round(((i + 1) / okRows.length) * 100));
    }
    setBusy(null);
    setStage(null);
    setDone({ ok, failed: failed.sort((a, b) => a.line - b.line) });
    void loadLookups();
  }

  const colLabel = (key: string) => cfg.cols.find((c) => c.key === key)?.label.replace(/\s*\(.*\)$/, "") ?? key;
  const required = cfg.cols.filter((c) => c.required).map((c) => c.label.replace(/\s*\(.*\)$/, ""));
  const optional = cfg.cols.filter((c) => !c.required).map((c) => c.label.replace(/\s*\(.*\)$/, ""));

  return (
    <PageBody>
      <PageHeader
        eyebrow="Configuração"
        title="Importar dados"
        description="Para cadastrar muita coisa de uma vez a partir de uma planilha. A tela confere cada linha antes de gravar e só importa as que estão prontas."
      />

      <div role="tablist" className="flex flex-wrap gap-2">
        {(Object.keys(KINDS) as Kind[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => pickKind(k)}
            disabled={busy !== null}
            className={cn("h-10 rounded-full border px-4 text-[14px]", kind === k ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary")}
          >
            {KINDS[k].label}
          </button>
        ))}
      </div>

      {done ? (
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
          <span className="flex items-center gap-2.5 text-[20px] font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E6EAF2] text-primary">
              <Check className="h-4 w-4" />
            </span>
            {done.ok} {DONE_WORD[kind][done.ok === 1 ? 0 : 1]}
          </span>
          <span className="text-[14px] leading-normal text-ink-3">{cfg.done}</span>
          {done.failed.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg bg-[#F7EEDC] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[13.5px] text-[#5A4214]">
                {done.failed.length === 1 ? "1 linha ficou de fora por erro." : `${done.failed.length} linhas ficaram de fora por erro.`} Corrija na planilha e importe só essas.
              </span>
              <button
                type="button"
                onClick={() => downloadErrors(kind, done.failed)}
                className="flex h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar linhas com erro
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            <Link to={cfg.link[0]} className="flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90">
              {cfg.link[1]}
            </Link>
            <button type="button" onClick={() => setDone(null)} className="h-10 rounded-lg border border-input bg-card px-4 text-sm text-ink-2 hover:bg-secondary">
              Importar outra planilha
            </button>
          </div>
        </section>
      ) : !stage ? (
        <section className="grid grid-cols-1 gap-6 rounded-xl border border-border bg-card px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Colunas obrigatórias</span>
              <span className="text-[14.5px] font-medium">{required.join(" · ")}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Opcionais</span>
              <span className="text-[14px] leading-normal text-ink-2">{optional.join(" · ")}</span>
            </div>
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-normal text-ink-3">
              {TEMPLATE_NOTES[kind].map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => downloadTemplate(kind)}
              className="flex h-10 items-center gap-2 self-start rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary"
            >
              <Download className="h-4 w-4" />
              Baixar modelo de {cfg.label.toLowerCase()}
            </button>
          </div>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void onFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed px-6 py-8 text-center",
              drag ? "border-primary bg-[#E6EAF2]" : "border-[#C9C3B5] bg-[#FBFAF7] hover:bg-[#F6F4EF]",
              !lk && "pointer-events-none opacity-60",
            )}
          >
            {lk ? <FileSpreadsheet className="h-7 w-7 text-primary" /> : <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />}
            <span className="text-[15px] font-medium">Arraste a planilha aqui ou clique para escolher</span>
            <span className="text-[12.5px] text-muted-foreground">.xlsx, .xls ou .csv · até 500 linhas · a primeira aba é lida</span>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="sr-only"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </section>
      ) : (
        <section className="flex flex-col rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center gap-2 truncate text-[15px] font-semibold">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary" />
                {stage.file}
              </span>
              <span className="text-[13px] text-ink-3">
                {rows.length} {rows.length === 1 ? "linha" : "linhas"} · <span className="font-medium text-primary">{okRows.length} prontas</span>
                {errRows.length > 0 && (
                  <>
                    {" "}
                    · <span className="font-medium text-[#8A3517]">{errRows.length} com erro</span>
                  </>
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {errRows.length > 0 && (
                <button
                  type="button"
                  aria-pressed={onlyErr}
                  onClick={() => setOnlyErr(!onlyErr)}
                  className={cn("h-9 rounded-lg border px-3 text-[13px]", onlyErr ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary")}
                >
                  Só as com erro
                </button>
              )}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy !== null}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary"
              >
                <Upload className="h-3.5 w-3.5" />
                Trocar arquivo
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="sr-only"
                onChange={(e) => {
                  void onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="overflow-x-auto px-5 sm:px-7">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="w-12 py-3 pr-3 font-normal">Linha</th>
                  {cfg.preview.map((k) => (
                    <th key={k} className="py-3 pr-4 font-normal">
                      {colLabel(k)}
                    </th>
                  ))}
                  <th className="w-[34%] py-3 font-normal">Situação</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line} className={cn("border-b border-line-soft align-top", r.error && "bg-[#FBF3EE]")}>
                    <td className="py-3 pr-3 font-mono text-[12px] text-muted-foreground">{r.line}</td>
                    {cfg.preview.map((k) => (
                      <td key={k} className={cn("max-w-[260px] py-3 pr-4 text-[13.5px]", r.fix?.col === k && "font-semibold text-[#8A3517]")}>
                        <span className="line-clamp-2 break-words">{r.cells[k] || <span className="text-ink-4">—</span>}</span>
                      </td>
                    ))}
                    <td className="py-3 text-[13px]">
                      {r.error ? (
                        <span className="flex flex-col items-start gap-1.5">
                          <span className="leading-normal text-[#8A3517]">{r.error}</span>
                          {r.fix && (
                            <button type="button" onClick={() => applyFix(r.line)} className="h-7 rounded-md border border-input bg-card px-2.5 text-xs font-medium text-ink-2 hover:bg-secondary">
                              {r.fix.label}
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-primary">
                          <Check className="h-3.5 w-3.5" />
                          Pronta
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <span className="text-[12.5px] leading-normal text-muted-foreground">
              {errRows.length
                ? "As linhas com erro ficam de fora. Use os botões de correção ou ajuste a planilha e troque o arquivo."
                : "Tudo pronto. Nada é gravado até você confirmar."}
            </span>
            <div className="flex items-center gap-3">
              {busy !== null && (
                <span className="h-1.5 w-32 overflow-hidden rounded-full bg-[#EEEBE4]">
                  <span className="block h-1.5 rounded-full bg-primary transition-all" style={{ width: `${busy}%` }} />
                </span>
              )}
              <button type="button" onClick={() => setStage(null)} disabled={busy !== null} className="h-11 rounded-lg px-3 text-sm text-ink-3 hover:text-foreground">
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void runImport()}
                disabled={!okRows.length || busy !== null}
                className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:bg-[#E4E0D6] disabled:text-muted-foreground"
              >
                {busy !== null && <Loader2 className="h-4 w-4 animate-spin" />}
                {errRows.length ? `Importar as ${okRows.length} prontas` : `Importar ${okRows.length} ${cfg.what}`}
              </button>
            </div>
          </div>
        </section>
      )}
    </PageBody>
  );
}
