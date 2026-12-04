import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, Check, Download, Loader2, Search } from "lucide-react";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel, type PLesson } from "@/hooks/useGestaoPainel";
import { MIN_PCT } from "@/lib/completion";
import { dateOnly, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Gestão · Leituras: grade aluno × leitura. Prazo = início da aula. Mostra as leituras
 * já vencidas e a próxima (ainda aberta). A confirmação pela gestão grava
 * confirmed_by_professor = true e ganha o ponto dourado. Gráficos ficam em Análises.
 */

const br = (d: string) => d.split("-").reverse().join("/");
const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const short = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const deadline = (l: PLesson) => new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`);

function csvCell(v: string | number) {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function GestaoLeituras() {
  const { selectedCohort } = useCohort();
  const { data: p, loading, setData } = useGestaoPainel();
  const [col, setCol] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [reminding, setReminding] = useState(false);
  const [reminded, setReminded] = useState<string | null>(null);

  useEffect(() => {
    void supabase.functions.invoke("students-status").then(({ data }) => {
      const st = (data?.statuses || {}) as Record<string, { last_sign_in_at: string | null }>;
      setPending(new Set(Object.entries(st).filter(([, v]) => !v.last_sign_in_at).map(([k]) => k)));
    });
  }, []);

  const closed = selectedCohort ? !selectedCohort.is_active : false;
  const now = new Date();

  // Leituras vencidas + a próxima, que ainda está aberta.
  const cols = useMemo(() => {
    if (!p) return [] as PLesson[];
    const withReading = p.lessons.filter((l) => l.required_reading?.trim());
    const past = withReading.filter((l) => deadline(l) <= new Date());
    const next = withReading.find((l) => deadline(l) > new Date());
    return next && !closed ? [...past, next] : past;
  }, [p, closed]);

  const conf = useMemo(() => {
    const m = new Map<string, boolean>();
    (p?.readConfirms || []).forEach((r) => m.set(`${r.user_id}:${r.lesson_id}`, !!r.confirmed_by_professor));
    return m;
  }, [p]);

  const modules = useMemo(() => {
    const order = [...new Set((p?.lessons || []).map((l) => l.module_id).filter(Boolean))] as string[];
    const groups: { id: string; n: number; count: number }[] = [];
    cols.forEach((l) => {
      const last = groups.at(-1);
      if (last && last.id === l.module_id) last.count++;
      else groups.push({ id: l.module_id || "", n: order.indexOf(l.module_id || "") + 1, count: 1 });
    });
    return groups;
  }, [p, cols]);

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="Leituras" description="Escolha uma turma no menu para ver as leituras." />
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
  const isC = (sid: string, lid: string) => conf.has(`${sid}:${lid}`);
  const due = cols.filter((l) => deadline(l) <= now);
  const current = cols.find((l) => l.id === col) ?? cols.at(-1) ?? null;
  const currentOpen = !!current && deadline(current) > now && !closed;
  const confirmedN = current ? active.filter((s) => isC(s.id, current.id)).length : 0;
  const missing = current ? active.filter((s) => !isC(s.id, current.id)) : [];
  const term = fold(q.trim());
  const rows = students.filter((s) => !term || fold(s.name).includes(term));
  const avg = active.length ? Math.round(active.reduce((a, s) => a + s.read, 0) / active.length) : 0;
  const filesOf = (l: PLesson) => p.readingFiles.has(l.id);

  async function toggle(sid: string, l: PLesson) {
    if (closed || !p) return;
    const key = `${sid}:${l.id}`;
    setBusy(key);
    const had = conf.has(key);
    const { error } = had
      ? await supabase.from("reading_confirmations").delete().eq("user_id", sid).eq("lesson_id", l.id)
      : await supabase.from("reading_confirmations").insert({ user_id: sid, lesson_id: l.id, confirmed_by_professor: true });
    setBusy(null);
    if (error && error.code !== "23505") return toast.error("Não foi possível salvar", { description: error.message });
    const readConfirms = had
      ? p.readConfirms.filter((r) => !(r.user_id === sid && r.lesson_id === l.id))
      : [...p.readConfirms, { user_id: sid, lesson_id: l.id, confirmed_by_professor: true }];
    const set = new Set(readConfirms.filter((r) => r.user_id === sid).map((r) => r.lesson_id));
    const read = due.length ? (due.filter((x) => set.has(x.id)).length / due.length) * 100 : 100;
    setData({ ...p, readConfirms, students: p.students.map((s) => (s.id === sid ? { ...s, read } : s)) });
    const name = students.find((s) => s.id === sid)?.name.split(" ")[0] ?? "";
    toast.success(had ? "Confirmação retirada" : "Leitura confirmada pela gestão", { description: `${name} · aula de ${ddmm(dateOnly(l.scheduled_date))}` });
  }

  async function remind() {
    if (!current || !missing.length) return;
    setReminding(true);
    const { error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "reading", ref_id: current.id, user_ids: missing.map((s) => s.id) },
    });
    setReminding(false);
    if (error) return toast.error("Não foi possível enviar o lembrete", { description: error.message });
    setReminded(current.id);
    toast.success("Lembrete enviado", { description: `${missing.length} ${missing.length === 1 ? "aluno recebe" : "alunos recebem"} notificação e e-mail.` });
  }

  function exportCsv() {
    if (!selectedCohort) return;
    const head = ["Aluno", ...cols.map((l) => short(l.scheduled_date)), "Leituras (%)"];
    const lines = students.map((s) =>
      [s.name, ...cols.map((l) => (isC(s.id, l.id) ? "C" : deadline(l) > now ? "" : "N")), Math.round(s.read)].map(csvCell).join(";"),
    );
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Leituras - ${selectedCohort.name} - ${p?.today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const cell = (sid: string, l: PLesson) => {
    const key = `${sid}:${l.id}`;
    const has = conf.has(key);
    const byStaff = conf.get(key) === true;
    const open = deadline(l) > now;
    const name = students.find((s) => s.id === sid)?.name ?? "";
    const label = `${name}, leitura da aula de ${ddmm(dateOnly(l.scheduled_date))}: ${has ? (byStaff ? "confirmada pela gestão" : "confirmada") : open ? "ainda aberta" : "não confirmada"}`;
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
        <span
          className={cn(
            "relative h-4 w-4 rounded",
            has ? "bg-primary" : open ? "border border-dashed border-[#C9C3B5] bg-[#FBFAF7]" : "border border-[#C9C3B5] bg-white",
            busy === key && "opacity-40",
          )}
        >
          {byStaff && <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-gold" />}
        </span>
      </button>
    );
  };

  return (
    <PageBody>
      <PageHeader
        eyebrow={`${due.length} ${due.length === 1 ? "leitura" : "leituras"} com prazo vencido${closed ? ` · turma encerrada em ${br(selectedCohort.end_date)}` : ""} · prazo: início da aula · mínimo de 75%`}
        title="Leituras"
        actions={
          <div className="flex items-end gap-6">
            <div className="flex flex-col gap-1">
              <span className="text-[12.5px] text-ink-3">Média da turma</span>
              <span className="text-[30px] font-semibold leading-none tracking-[-0.02em]">{avg}%</span>
            </div>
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
              {currentOpen ? `Próxima leitura · prazo ${ddmm(dateOnly(current.scheduled_date))}` : `Leitura · aula de ${ddmm(dateOnly(current.scheduled_date))}`}
            </span>
            <span className="text-[20px] font-medium leading-[1.2] tracking-[-0.02em] sm:text-[24px]">{current.required_reading}</span>
            <span className="text-[13px] text-ink-3">
              Aula: {current.title} ·{" "}
              {filesOf(current) ? "o texto fica anexado na aula, em " : <span className="text-gold-ink">a aula ainda não tem o texto marcado, em </span>}
              <Link to={`/gestao/aulas?aula=${current.id}`} className="font-medium text-primary hover:underline">
                Módulos e aulas
              </Link>
            </span>
            {closed ? (
              <span className="pt-2 text-[13px] leading-normal text-ink-3">
                {missing.length ? `Não confirmaram (${missing.length}): ${missing.map((s) => s.name).join(", ")}.` : "Todos confirmaram."} Turma encerrada: as leituras não podem mais ser confirmadas.
              </span>
            ) : missing.length ? (
              currentOpen ? (
                <span className="pt-2 text-[13px] text-ink-3">
                  {missing.length} {missing.length === 1 ? "aluno ainda não confirmou" : "alunos ainda não confirmaram"}. O prazo é o início da aula.
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <span className="text-[13px] text-ink-3">Não confirmaram ({missing.length}):</span>
                  {missing.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void toggle(s.id, current)}
                      disabled={busy === `${s.id}:${current.id}`}
                      title="Confirmar pelo aluno"
                      className="flex h-8 items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60"
                    >
                      {s.name.split(" ").slice(0, 2).join(" ")}
                      <span className="font-semibold text-primary">+ confirmar</span>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <span className="pt-2 text-[13px] text-primary">Todos confirmaram.</span>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="flex justify-between text-[13px] text-ink-3">
              Confirmaram
              <span className="text-[15px] font-semibold text-foreground">
                {confirmedN} de {active.length}
              </span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-[#EEEBE4]">
              <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${active.length ? (confirmedN / active.length) * 100 : 0}%` }} />
            </span>
            {currentOpen && missing.length > 0 ? (
              reminded === current.id ? (
                <span className="flex items-center gap-1.5 text-[13px] text-primary">
                  <Check className="h-4 w-4" />
                  Lembrete enviado agora
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void remind()}
                  disabled={reminding}
                  className="flex h-9 items-center gap-1.5 self-start rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60"
                >
                  {reminding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />}
                  Lembrar quem falta
                </button>
              )
            ) : (
              <span className="text-xs text-muted-foreground">Clique na data de outra leitura para trocar.</span>
            )}
          </div>
        </section>
      ) : (
        <p className="m-0 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Nenhuma aula com leitura cadastrada nesta turma.</p>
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
            Confirmada pelo aluno
          </span>
          <span className="flex items-center gap-1.5">
            <span className="relative h-3.5 w-3.5 rounded bg-primary">
              <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-gold" />
            </span>
            Confirmada pela gestão
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 w-3.5 rounded border border-[#C9C3B5] bg-white" />
            Não confirmada
          </span>
          {!closed && (
            <span className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded border border-dashed border-[#C9C3B5] bg-[#FBFAF7]" />
              Ainda aberta
            </span>
          )}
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
              </div>
              <div className="flex">
                {cols.map((l) => {
                  const on = l.id === current?.id;
                  const n = active.filter((s) => isC(s.id, l.id)).length;
                  const open = deadline(l) > now;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCol(l.id)}
                      title={`${l.required_reading} · ${n} de ${active.length} confirmaram${open ? " · ainda aberta" : ""}`}
                      className={cn("h-7 w-[36px] shrink-0 rounded font-mono text-[10px]", on ? "bg-primary text-white" : open ? "text-gold-ink hover:bg-secondary" : "text-ink-3 hover:bg-secondary")}
                    >
                      {short(l.scheduled_date)}
                    </button>
                  );
                })}
              </div>
            </div>
            <span className="ml-auto w-20 shrink-0 pb-2.5 pl-3 text-right font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Leituras</span>
          </div>
          {rows.map((s, ri) => {
            const pend = pending.has(s.id);
            return (
              <div key={s.id} className={cn("flex items-center", ri > 0 && "border-t border-line-soft")}>
                <span className="sticky left-0 z-[1] w-[150px] shrink-0 truncate bg-card py-2.5 pr-2 text-[13.5px] sm:w-[180px]" title={s.name}>
                  {s.name}
                </span>
                {pend ? <span className="py-2.5 text-[12.5px] text-ink-4">Convite pendente · ainda não entrou no portal</span> : <div className="flex">{cols.map((l) => cell(s.id, l))}</div>}
                <span className={cn("ml-auto w-20 shrink-0 pl-3 text-right text-sm tabular-nums", pend ? "text-ink-4" : s.read < MIN_PCT && "font-semibold text-[#8A3517]")}>
                  {pend ? "—" : `${Math.round(s.read)}%`}
                </span>
              </div>
            );
          })}
          {rows.length === 0 && <p className="m-0 py-6 text-sm text-muted-foreground">Nenhum aluno encontrado.</p>}
        </div>
      </section>
      <p className="m-0 text-[13px] leading-normal text-ink-3">
        {closed
          ? `Turma encerrada em ${br(selectedCohort.end_date)}: as leituras não podem mais ser confirmadas. O ponto dourado mostra as confirmações feitas pela gestão.`
          : "Clique em um quadrado para confirmar ou desfazer a leitura de um aluno. A confirmação pela gestão fica com o ponto dourado só aqui. A referência e o texto de cada leitura ficam na aula, em Módulos e aulas."}{" "}
        <Link to="/gestao/analises?aba=leituras" className="font-medium text-primary hover:underline">
          Gráficos de leituras em Análises →
        </Link>
      </p>
    </PageBody>
  );
}
