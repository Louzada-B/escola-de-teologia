import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Download, Loader2, MapPin, Search } from "lucide-react";
import ClassLocationPanel from "@/components/gestao/ClassLocationPanel";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel, type PLesson } from "@/hooks/useGestaoPainel";
import { MIN_PCT, MIN_SPECIAL } from "@/lib/completion";
import { dateOnly, ddmm, longDay } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Gestão · Presença: grade aluno × aula (só aulas obrigatórias até hoje).
 * Clicar num quadrado lança ou tira a presença. O ponto dourado marca a presença
 * lançada pela gestão (marked_by diferente do aluno); para o aluno é uma presença normal.
 * Gráficos ficam em Análises.
 */

const br = (d: string) => d.split("-").reverse().join("/");
const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const short = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

function csvCell(v: string | number) {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function GestaoPresenca() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const { data: p, loading, setData } = useGestaoPainel();
  const [col, setCol] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [locOpen, setLocOpen] = useState(false);

  // Quem nunca entrou (só o admin consegue ler; para o professor, ninguém aparece como pendente).
  useEffect(() => {
    void supabase.functions.invoke("students-status").then(({ data }) => {
      const st = (data?.statuses || {}) as Record<string, { last_sign_in_at: string | null }>;
      setPending(new Set(Object.entries(st).filter(([, v]) => !v.last_sign_in_at).map(([k]) => k)));
    });
  }, []);

  const closed = selectedCohort ? !selectedCohort.is_active : false;

  const cols = useMemo(() => {
    if (!p) return { regular: [] as PLesson[], special: [] as PLesson[] };
    const upto = (l: PLesson) => l.scheduled_date <= p.today && l.mandatory_attendance;
    return {
      regular: p.lessons.filter((l) => l.event_type === "aula" && upto(l)),
      special: p.lessons.filter((l) => l.event_type === "aula_especial" && upto(l)),
    };
  }, [p]);
  const all = [...cols.regular, ...cols.special];
  const current = all.find((l) => l.id === col) ?? cols.regular.at(-1) ?? all.at(-1) ?? null;

  const att = useMemo(() => {
    const m = new Map<string, { marked_by: string | null }>();
    (p?.attendance || []).forEach((a) => m.set(`${a.user_id}:${a.lesson_id}`, { marked_by: a.marked_by }));
    return m;
  }, [p]);

  const modules = useMemo(() => {
    const groups: { id: string; n: number; count: number }[] = [];
    const order = [...new Set((p?.lessons || []).map((l) => l.module_id).filter(Boolean))] as string[];
    cols.regular.forEach((l) => {
      const last = groups.at(-1);
      if (last && last.id === l.module_id) last.count++;
      else groups.push({ id: l.module_id || "", n: order.indexOf(l.module_id || "") + 1, count: 1 });
    });
    return groups;
  }, [p, cols.regular]);

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="Presença" description="Escolha uma turma no menu para ver a presença." />
      </PageBody>
    );
  }
  if (loading || !p) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const students = p.students;
  const active = students.filter((s) => !pending.has(s.id));
  const isP = (sid: string, lid: string) => att.has(`${sid}:${lid}`);
  const term = fold(q.trim());
  const rows = students.filter((s) => !term || fold(s.name).includes(term));
  const avg = active.length ? Math.round(active.reduce((a, s) => a + s.pres, 0) / active.length) : 0;
  const presentN = current ? active.filter((s) => isP(s.id, current.id)).length : 0;
  const absent = current ? active.filter((s) => !isP(s.id, current.id)) : [];

  async function toggle(sid: string, lesson: PLesson) {
    if (closed || !p) return;
    const key = `${sid}:${lesson.id}`;
    setBusy(key);
    const had = att.has(key);
    const { error } = had
      ? await supabase.from("attendance_records").delete().eq("user_id", sid).eq("lesson_id", lesson.id)
      : await supabase.from("attendance_records").insert({ user_id: sid, lesson_id: lesson.id, latitude: 0, longitude: 0 });
    setBusy(null);
    if (error && error.code !== "23505") return toast.error("Não foi possível salvar", { description: error.message });
    const name = students.find((s) => s.id === sid)?.name.split(" ")[0] ?? "";
    // Atualiza a grade e as porcentagens sem recarregar tudo.
    const attendance = had
      ? p.attendance.filter((a) => !(a.user_id === sid && a.lesson_id === lesson.id))
      : [...p.attendance, { user_id: sid, lesson_id: lesson.id, checked_in_at: new Date().toISOString(), marked_by: user?.id ?? null }];
    const set = new Set(attendance.filter((a) => a.user_id === sid).map((a) => a.lesson_id));
    const pct = (ls: PLesson[]) => (ls.length ? (ls.filter((l) => set.has(l.id)).length / ls.length) * 100 : 100);
    setData({ ...p, attendance, students: p.students.map((s) => (s.id === sid ? { ...s, pres: pct(cols.regular), spec: pct(cols.special) } : s)) });
    toast.success(had ? "Presença retirada" : "Presença lançada", { description: `${name} · ${lesson.title}, ${ddmm(dateOnly(lesson.scheduled_date))}` });
  }

  function exportCsv() {
    if (!p || !selectedCohort) return;
    const head = ["Aluno", ...cols.regular.map((l) => short(l.scheduled_date)), ...cols.special.map((l) => `Especial ${short(l.scheduled_date)}`), "Aulas (%)", "Especiais (%)"];
    const lines = students.map((s) =>
      [s.name, ...all.map((l) => (isP(s.id, l.id) ? "P" : "F")), Math.round(s.pres), Math.round(s.spec)].map(csvCell).join(";"),
    );
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Presença - ${selectedCohort.name} - ${p.today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const cell = (sid: string, l: PLesson) => {
    const key = `${sid}:${l.id}`;
    const pr = att.get(key);
    const byStaff = !!pr && !!pr.marked_by && pr.marked_by !== sid;
    const name = students.find((s) => s.id === sid)?.name ?? "";
    const label = `${name}, ${l.title}: ${pr ? "presente" : "falta"}${byStaff ? " (lançada pela gestão)" : ""}`;
    return (
      <button
        key={l.id}
        type="button"
        onClick={() => void toggle(sid, l)}
        disabled={closed || busy === key}
        aria-label={label}
        title={label}
        className={cn("flex h-[38px] w-[36px] shrink-0 items-center justify-center", l.id === current?.id && "bg-[#F1EEE7]", closed && "cursor-default")}
      >
        <span className={cn("relative h-4 w-4 rounded", pr ? "bg-primary" : "border border-[#C9C3B5] bg-white", busy === key && "opacity-40")}>
          {byStaff && <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-gold" />}
        </span>
      </button>
    );
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow={`${cols.regular.length} ${cols.regular.length === 1 ? "aula" : "aulas"} e ${cols.special.length} ${cols.special.length === 1 ? "aula especial" : "aulas especiais"} ${closed ? `· turma encerrada em ${br(selectedCohort.end_date)}` : "até hoje"} · mínimo de 75% nas aulas e 20% nas especiais`}
        title="Presença"
        actions={
          <div className="flex items-end gap-6">
            <div className="flex flex-col gap-1">
              <span className="text-[12.5px] text-ink-3">Média da turma</span>
              <span className="text-[30px] font-semibold leading-none tracking-[-0.02em]">{avg}%</span>
            </div>
            {selectedCohort.gps_obrigatorio && !closed && (
              <button type="button" onClick={() => setLocOpen(true)} className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
                <MapPin className="h-4 w-4" />
                <span className="hidden sm:inline">Local da aula</span>
              </button>
            )}
            <button type="button" onClick={exportCsv} className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Exportar planilha</span>
            </button>
          </div>
        }
      />

      {current ? (
        <section className="grid grid-cols-1 items-center gap-5 rounded-xl border border-border bg-card px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-7">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
              {current.event_type === "aula_especial" ? "Aula especial" : "Aula"} · {longDay(dateOnly(current.scheduled_date))}
            </span>
            <span className="text-[22px] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[26px]">{current.title}</span>
            {closed ? (
              <span className="pt-2 text-[13px] leading-normal text-ink-3">
                {absent.length ? `Faltaram (${absent.length}): ${absent.map((s) => s.name).join(", ")}.` : "Ninguém faltou nesta aula."} Turma encerrada: a presença não pode mais ser lançada.
              </span>
            ) : absent.length ? (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <span className="text-[13px] text-ink-3">Faltaram ({absent.length}):</span>
                {absent.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void toggle(s.id, current)}
                    disabled={busy === `${s.id}:${current.id}`}
                    title="Marcar presença"
                    className="flex h-8 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60"
                  >
                    {s.name.split(" ").slice(0, 2).join(" ")}
                    <span className="font-semibold text-primary">+ presente</span>
                  </button>
                ))}
              </div>
            ) : (
              <span className="pt-2 text-[13px] text-primary">Todos registraram presença.</span>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="flex justify-between text-[13px] text-ink-3">
              Presentes
              <span className="text-[15px] font-semibold text-foreground">
                {presentN} de {active.length}
              </span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-[#EEEBE4]">
              <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${active.length ? (presentN / active.length) * 100 : 0}%` }} />
            </span>
            <span className="text-xs text-muted-foreground">Clique na data de outra aula para trocar.</span>
          </div>
        </section>
      ) : (
        <p className="m-0 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Nenhuma aula obrigatória realizada ainda nesta turma.</p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative w-full sm:w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar aluno"
            aria-label="Buscar aluno"
            className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
        </label>
        <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-ink-3">
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-3.5 rounded bg-primary" />
            Presente
          </span>
          <span className="flex items-center gap-1.5">
            <span className="relative h-3.5 w-3.5 rounded bg-primary">
              <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-gold" />
            </span>
            Lançada pela gestão
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-3.5 rounded border border-[#C9C3B5] bg-white" />
            Falta
          </span>
        </div>
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="inline-flex min-w-full flex-col px-4 py-2 sm:px-5">
          <div className="flex items-end border-b border-border pb-1.5">
            <span className="sticky left-0 z-[1] w-[150px] shrink-0 bg-card pb-2.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground sm:w-[180px]">Aluno</span>
            <div className="flex flex-col">
              <div className="flex">
                {modules.map((m, i) => (
                  <span key={`${m.id}-${i}`} className="truncate border-l border-line-soft pl-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground" style={{ width: m.count * 36 }}>
                    {m.count > 1 ? `Módulo ${m.n}` : `M${m.n}`}
                  </span>
                ))}
                {cols.special.length > 0 && (
                  <span className="ml-3.5 truncate font-mono text-[10px] uppercase tracking-[0.06em] text-gold-ink" style={{ width: cols.special.length * 36 }}>
                    {cols.special.length > 1 ? "Especiais" : "Esp."}
                  </span>
                )}
              </div>
              <div className="flex">
                {all.map((l, i) => {
                  const on = l.id === current?.id;
                  const n = active.filter((s) => isP(s.id, l.id)).length;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCol(l.id)}
                      title={`${l.title} · ${n} de ${active.length} presentes`}
                      className={cn(
                        "h-7 w-[36px] shrink-0 rounded font-mono text-[10px]",
                        i === cols.regular.length && cols.special.length ? "ml-3.5" : "",
                        on ? "bg-primary text-white" : l.event_type === "aula_especial" ? "text-gold-ink hover:bg-secondary" : "text-ink-3 hover:bg-secondary",
                      )}
                    >
                      {short(l.scheduled_date)}
                    </button>
                  );
                })}
              </div>
            </div>
            <span className="ml-auto w-16 shrink-0 pb-2.5 pl-3 text-right font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Aulas</span>
            <span className="w-[76px] shrink-0 pb-2.5 text-right font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Especiais</span>
          </div>
          {rows.map((s, ri) => {
            const pend = pending.has(s.id);
            return (
              <div key={s.id} className={cn("flex items-center", ri > 0 && "border-t border-line-soft")}>
                <span className="sticky left-0 z-[1] w-[150px] shrink-0 truncate bg-card py-2.5 pr-2 text-[13.5px] sm:w-[180px]" title={s.name}>
                  {s.name}
                </span>
                {pend ? (
                  <span className="py-2.5 text-[12.5px] text-ink-4">Convite pendente · ainda não entrou no portal</span>
                ) : (
                  <div className="flex">
                    {cols.regular.map((l) => cell(s.id, l))}
                    {cols.special.length > 0 && <span className="w-3.5 shrink-0" />}
                    {cols.special.map((l) => cell(s.id, l))}
                  </div>
                )}
                <span className={cn("ml-auto w-16 shrink-0 pl-3 text-right text-sm tabular-nums", pend ? "text-ink-4" : s.pres < MIN_PCT && "font-semibold text-[#8A3517]")}>
                  {pend ? "—" : `${Math.round(s.pres)}%`}
                </span>
                <span className={cn("w-[76px] shrink-0 text-right text-sm tabular-nums", pend ? "text-ink-4" : cols.special.length && s.spec < MIN_SPECIAL && "font-semibold text-[#8A3517]")}>
                  {pend || !cols.special.length ? "—" : `${Math.round(s.spec)}%`}
                </span>
              </div>
            );
          })}
          {rows.length === 0 && <p className="m-0 py-6 text-sm text-muted-foreground">Nenhum aluno encontrado.</p>}
        </div>
      </section>
      <p className="m-0 text-[13px] leading-normal text-ink-3">
        {closed
          ? `Turma encerrada em ${br(selectedCohort.end_date)}: a presença ficou fechada e não pode mais ser lançada nem alterada. O ponto dourado mostra as presenças lançadas pela gestão durante o curso.`
          : "Clique em um quadrado para lançar ou tirar a presença de um aluno. A presença lançada pela gestão fica marcada com o ponto dourado só aqui. Para o aluno, ela aparece como uma presença normal."}{" "}
        <Link to="/gestao/analises?aba=presenca" className="font-medium text-primary hover:underline">
          Gráficos de presença em Análises →
        </Link>
      </p>
      <ClassLocationPanel open={locOpen} onOpenChange={setLocOpen} />
    </PageBody>
  );
}
