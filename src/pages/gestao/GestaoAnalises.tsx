import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Loader2, Search } from "lucide-react";
import { useCohort } from "@/contexts/CohortContext";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel, type PStudent } from "@/hooks/useGestaoPainel";
import { MIN_PCT } from "@/lib/completion";
import { dateOnly, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

const TCC_LABEL: Record<PStudent["tcc"], string> = {
  none: "Não enviado",
  pending: "Aguardando",
  changes_requested: "Com ajustes",
  approved: "Aprovado",
  rejected: "Reprovado",
};
const TCC_ORDER: Record<PStudent["tcc"], number> = { none: 0, rejected: 1, changes_requested: 2, pending: 3, approved: 4 };
const br = (d: string) => d.split("-").reverse().join("/");
type SortKey = "name" | "pres" | "quiz" | "read" | "tcc";

function csvCell(v: string | number) {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function GestaoAnalises() {
  const { selectedCohort } = useCohort();
  const { data: p, loading } = useGestaoPainel();
  const [hov, setHov] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "pres", dir: 1 });

  const d = useMemo(() => {
    if (!p) return null;
    const N = p.students.length;
    const ids = new Set(p.students.map((s) => s.id));
    const nowHm = new Date().toTimeString().slice(0, 5);
    const lessons = p.lessons.filter(
      (l) =>
        l.event_type === "aula" &&
        l.mandatory_attendance &&
        (l.scheduled_date < p.today || (l.scheduled_date === p.today && (l.end_time || "23:59").slice(0, 5) <= nowHm)),
    );
    const bars = lessons.map((l) => {
      const n = new Set(p.attendance.filter((a) => a.lesson_id === l.id && ids.has(a.user_id)).map((a) => a.user_id)).size;
      const v = N ? Math.round((n / N) * 100) : 0;
      return { id: l.id, d: ddmm(dateOnly(l.scheduled_date)), t: l.title, v, n };
    });
    const avg = (f: (s: PStudent) => number) => (N ? Math.round(p.students.reduce((a, s) => a + f(s), 0) / N) : 0);
    const bands = (
      [
        ["Abaixo de 50%", 0, 50],
        ["50 a 74%", 50, 75],
        ["75 a 89%", 75, 90],
        ["90 a 100%", 90, 101],
      ] as const
    ).map(([label, lo, hi]) => ({ label, count: p.students.filter((s) => s.pres >= lo && s.pres < hi).length }));
    return {
      N,
      bars,
      bands,
      below: p.students.filter((s) => s.pres < MIN_PCT).length,
      kPres: avg((s) => s.pres),
      kQuiz: avg((s) => s.quiz),
      kRead: avg((s) => s.read),
      kTcc: p.students.filter((s) => s.tcc !== "none").length,
    };
  }, [p]);

  const rows = useMemo(() => {
    if (!p) return [];
    const term = q.trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
    return p.students
      .filter((s) => !term || s.name.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "").includes(term))
      .sort((a, b) => {
        const va = sort.key === "name" ? a.name : sort.key === "tcc" ? TCC_ORDER[a.tcc] : a[sort.key];
        const vb = sort.key === "name" ? b.name : sort.key === "tcc" ? TCC_ORDER[b.tcc] : b[sort.key];
        const c = typeof va === "string" ? va.localeCompare(vb as string, "pt-BR") : (va as number) - (vb as number);
        return c * sort.dir;
      });
  }, [p, q, sort]);

  function exportCsv() {
    if (!p || !selectedCohort) return;
    const head = ["Aluno", "Presença (%)", "Questionários (%)", "Leituras (%)", "TCC", "Concluiu"];
    const lines = p.students.map((s) =>
      [s.name, Math.round(s.pres), Math.round(s.quiz), Math.round(s.read), TCC_LABEL[s.tcc], s.eligible ? "Sim" : "Não"].map(csvCell).join(";"),
    );
    // BOM para o Excel abrir os acentos certos; ";" é o separador do Excel em pt-BR.
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Análises - ${selectedCohort.name} - ${p.today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="Análises" description="Escolha uma turma no menu para ver as análises." />
      </PageBody>
    );
  }
  if (loading || !p || !d) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const active = selectedCohort.is_active !== false;
  const ctx = active
    ? `${selectedCohort.name} · ${d.N} alunos · até ${ddmm(new Date())}`
    : `${selectedCohort.name} · ${d.N} alunos · resultado final · encerrada em ${br(selectedCohort.end_date)}`;
  const hovBar = hov != null ? d.bars[hov] : null;
  const sortBtn = (key: SortKey, label: string, className?: string) => {
    const on = sort.key === key;
    return (
      <button
        type="button"
        role="columnheader"
        aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
        onClick={() => setSort({ key, dir: on ? ((-sort.dir) as 1 | -1) : 1 })}
        className={cn("text-left font-mono text-[10.5px] uppercase tracking-[0.06em] hover:text-foreground", on ? "text-foreground" : "text-muted-foreground", className)}
      >
        {label}
        {on ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    );
  };
  const kpis = [
    { label: "Presença média", value: d.kPres, unit: "%", to: "/gestao/presenca", cta: "Ver presença" },
    { label: "Questionários respondidos", value: d.kQuiz, unit: "%", to: "/gestao/questionarios", cta: "Ver questionários" },
    { label: "Leituras confirmadas", value: d.kRead, unit: "%", to: "/gestao/leituras", cta: "Ver leituras" },
    { label: "TCCs enviados", value: d.kTcc, unit: ` de ${d.N}`, to: "/gestao/tcc", cta: "Ver TCC" },
  ];

  return (
    <PageBody>
      <PageHeader
        eyebrow={ctx}
        title="Análises"
        actions={
          <button
            type="button"
            onClick={exportCsv}
            className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary"
          >
            <Download className="h-4 w-4" />
            Exportar planilha
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        {kpis.map((k) => (
          <Link key={k.label} to={k.to} className="group flex flex-col gap-2 bg-card px-[22px] py-5 text-foreground transition-colors hover:bg-[#FBFAF7]">
            <span className="text-[13.5px] font-semibold text-ink-2">{k.label}</span>
            <span className="text-[32px] font-medium leading-none tracking-[-0.03em] sm:text-4xl">
              {k.value}
              <span className="text-[17px] text-muted-foreground">{k.unit}</span>
            </span>
            <span className="text-[13px] font-medium text-primary group-hover:underline">{k.cta} →</span>
          </Link>
        ))}
      </div>

      <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <figure className="m-0 flex min-w-0 flex-col gap-3.5 rounded-xl border border-border bg-card px-5 pb-5 pt-6 sm:px-7">
          <figcaption className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">Presença por aula</span>
            <span className="text-[13px] text-muted-foreground">
              {active ? "% da turma presente em cada aula obrigatória já realizada" : `% da turma presente em cada uma das ${d.bars.length} aulas`}
            </span>
          </figcaption>
          <span aria-live="polite" className="min-h-5 text-[13px]">
            {hovBar ? `${hovBar.d} · ${hovBar.t} · ${hovBar.v}% (${hovBar.n} de ${d.N})` : d.bars.length ? "Toque ou passe o mouse sobre uma barra para ver o detalhe." : "Nenhuma aula realizada ainda."}
          </span>
          <div className="relative h-[240px] pl-10" onMouseLeave={() => setHov(null)}>
            <div className="pointer-events-none absolute inset-0">
              {[
                [0, "100%", false],
                [25, "75%", true],
                [50, "50%", false],
              ].map(([top, label, strong]) => (
                <div key={String(label)}>
                  <div className={cn("absolute left-10 right-0", strong ? "border-t-[1.5px] border-foreground" : "border-t border-line-soft")} style={{ top: `${top}%` }} />
                  <span className={cn("absolute left-0 font-mono text-[10.5px]", strong ? "text-foreground" : "text-muted-foreground")} style={{ top: `calc(${top}% - 7px)` }}>
                    {label}
                  </span>
                </div>
              ))}
              <div className="absolute bottom-0 left-10 right-0 border-t border-[#C9C3B5]" />
              <span className="absolute -bottom-[7px] left-0 font-mono text-[10.5px] text-muted-foreground">0</span>
            </div>
            <div className="flex h-full">
              {d.bars.map((b, i) => (
                <button
                  key={b.id}
                  type="button"
                  onMouseEnter={() => setHov(i)}
                  onFocus={() => setHov(i)}
                  aria-label={`${b.d} · ${b.t} · ${b.v}% (${b.n} de ${d.N})`}
                  className="relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center"
                >
                  <span
                    className={cn("block w-[22px] max-w-[70%] rounded-t transition-colors", hov === i ? "bg-foreground" : b.v < MIN_PCT ? "bg-destructive-mid" : "bg-primary")}
                    style={{ height: `${b.v}%` }}
                  />
                </button>
              ))}
            </div>
          </div>
          <div className="flex pl-10">
            {d.bars.map((b, i) => (
              <span key={b.id} className="flex min-w-0 flex-1 justify-center whitespace-nowrap font-mono text-[10px] text-muted-foreground">
                {d.bars.length <= 16 || i % 3 === 0 ? b.d : ""}
              </span>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">A linha escura marca o mínimo de 75%. Barras em vermelho ficaram abaixo dele.</span>
        </figure>

        <div className="flex flex-col gap-3.5 rounded-xl border border-border bg-card px-6 py-[22px]">
          <div className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">Presença por aluno</span>
            <span className={cn("text-[13px]", d.below ? "text-[#8A3517]" : "text-muted-foreground")}>
              {d.below ? `${d.below} ${d.below === 1 ? "aluno abaixo" : "alunos abaixo"} de 75%` : "Ninguém abaixo de 75%"}
            </span>
          </div>
          {d.bands.map((b, i) => (
            <div key={b.label} className="grid grid-cols-[96px_minmax(0,1fr)_28px] items-center gap-2.5">
              <span className="text-[12.5px] text-ink-2">{b.label}</span>
              <div className="h-2.5 rounded-r bg-[#F1EEE7]">
                <div className={cn("h-2.5 rounded-r", i < 2 ? "bg-destructive-mid" : "bg-primary")} style={{ width: `${d.N ? (b.count / d.N) * 100 : 0}%` }} />
              </div>
              <span className="text-right font-mono text-xs">{b.count}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card px-5 pb-2.5 pt-[22px] sm:px-7">
        <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">Alunos</span>
            <span className="font-mono text-[11.5px] text-muted-foreground">
              {rows.length} de {d.N} alunos · clique no cabeçalho para ordenar
            </span>
          </div>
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
        </div>
        <div role="table" aria-label="Alunos">
          <div role="row" className="grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] gap-3 border-b border-border py-2 sm:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
            {sortBtn("name", "Aluno")}
            {sortBtn("pres", "Presença")}
            {sortBtn("quiz", "Quest.")}
            {sortBtn("read", "Leituras")}
            {sortBtn("tcc", "TCC", "hidden sm:block")}
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {rows.map((s, i) => {
              const c = (v: number) => (v < MIN_PCT ? "font-semibold text-[#8A3517]" : "");
              return (
                <div
                  key={s.id}
                  role="row"
                  className={cn(
                    "grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] gap-3 py-[11px] text-sm sm:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]",
                    i > 0 && "border-t border-line-soft",
                  )}
                >
                  <span role="cell" className="truncate font-medium">
                    {s.name}
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(s.pres))}>
                    {Math.round(s.pres)}%
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(s.quiz))}>
                    {Math.round(s.quiz)}%
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(s.read))}>
                    {Math.round(s.read)}%
                  </span>
                  <span
                    role="cell"
                    className={cn("hidden sm:block", s.tcc === "approved" ? "text-primary" : s.tcc === "pending" || s.tcc === "changes_requested" ? "text-gold-ink" : "text-muted-foreground")}
                  >
                    {TCC_LABEL[s.tcc]}
                  </span>
                </div>
              );
            })}
            {rows.length === 0 && <p className="m-0 py-6 text-sm text-muted-foreground">Nenhum aluno encontrado.</p>}
          </div>
        </div>
      </section>
    </PageBody>
  );
}
