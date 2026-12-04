import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Loader2, Search } from "lucide-react";
import { useCohort } from "@/contexts/CohortContext";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel, type Painel, type PStudent } from "@/hooks/useGestaoPainel";
import { MIN_PCT } from "@/lib/completion";
import { dateOnly, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Análises da turma: todo gráfico e número da gestão fica aqui (decidido em 04/12).
 * As outras telas da gestão são para trabalhar; esta é para ver. Aba na URL (?aba=).
 */

const TCC_LABEL: Record<PStudent["tcc"], string> = {
  none: "Não enviado",
  pending: "Aguardando",
  changes_requested: "Com ajustes",
  approved: "Aprovado",
  rejected: "Reprovado",
};
const TCC_ORDER: Record<PStudent["tcc"], number> = { none: 0, rejected: 1, changes_requested: 2, pending: 3, approved: 4 };
const br = (d: string) => d.split("-").reverse().join("/");
const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
type SortKey = "name" | "pres" | "quiz" | "read" | "tcc";
type Tab = "geral" | "presenca" | "questionarios" | "leituras" | "tcc";
type Metric = "pres" | "quiz" | "read";
type Bar = { id: string; d: string; t: string; v: number; n: number; extra?: string; special?: boolean };

const TABS: [Tab, string][] = [
  ["geral", "Visão geral"],
  ["presenca", "Presença"],
  ["questionarios", "Questionários"],
  ["leituras", "Leituras"],
  ["tcc", "TCC e certificados"],
];

const sortFor = (t: Tab): SortKey => (t === "questionarios" ? "quiz" : t === "leituras" ? "read" : t === "tcc" ? "tcc" : "pres");

function csvCell(v: string | number) {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ── Séries ──────────────────────────────────────────────────────── */

function series(p: Painel) {
  const N = p.students.length;
  const ids = new Set(p.students.map((s) => s.id));
  const now = new Date();
  const nowHm = now.toTimeString().slice(0, 5);
  const ended = (date: string, end: string | null) => date < p.today || (date === p.today && (end || "23:59").slice(0, 5) <= nowHm);
  const pct = (n: number) => (N ? Math.round((n / N) * 100) : 0);

  const presence: Bar[] = p.lessons
    .filter((l) => (l.event_type === "aula" && l.mandatory_attendance) || l.event_type === "aula_especial")
    .filter((l) => ended(l.scheduled_date, l.end_time))
    .map((l) => {
      const n = new Set(p.attendance.filter((a) => a.lesson_id === l.id && ids.has(a.user_id)).map((a) => a.user_id)).size;
      return { id: l.id, d: ddmm(dateOnly(l.scheduled_date)), t: l.title, v: pct(n), n, special: l.event_type === "aula_especial" };
    });

  const lessonDate = new Map(p.lessons.map((l) => [l.id, l.scheduled_date]));
  const quizzes: Bar[] = p.quizzes
    .filter((q) => q.available_from && new Date(q.available_from) <= now)
    .sort((a, b) => ((a.available_until || "9") < (b.available_until || "9") ? -1 : 1))
    .map((q) => {
      const resp = p.quizResponses.filter((r) => r.quiz_id === q.id && ids.has(r.user_id));
      const total = p.questionCount.get(q.id) || 0;
      const scored = resp.filter((r) => r.score != null);
      const acc = total && scored.length ? Math.round((scored.reduce((a, r) => a + (r.score || 0), 0) / (scored.length * total)) * 100) : null;
      const open = !q.available_until || new Date(q.available_until) > now;
      const ref = q.available_until ? ddmm(new Date(q.available_until)) : ddmm(dateOnly(lessonDate.get(q.lesson_id || "") || p.today));
      return {
        id: q.id,
        d: ref,
        t: `${q.title.replace(/^Questionário:\s*/i, "")}${open ? " (aberto)" : ""}`,
        v: pct(resp.length),
        n: resp.length,
        extra: acc != null ? `acerto médio ${acc}%` : undefined,
        special: open,
      };
    });

  const readings: Bar[] = p.lessons
    .filter((l) => l.required_reading && new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`) <= now)
    .map((l) => {
      const n = new Set(p.readConfirms.filter((r) => r.lesson_id === l.id && ids.has(r.user_id)).map((r) => r.user_id)).size;
      return { id: l.id, d: ddmm(dateOnly(l.scheduled_date)), t: l.required_reading || l.title, v: pct(n), n };
    });

  // Quem nunca registrou / respondeu / confirmou (só depois do primeiro prazo).
  const attended = new Set(p.attendance.map((a) => a.user_id));
  const answered = new Set(p.quizResponses.map((r) => r.user_id));
  const confirmed = new Set(p.readConfirms.map((r) => r.user_id));
  const never = {
    pres: presence.length ? p.students.filter((s) => !attended.has(s.id)) : [],
    quiz: quizzes.length ? p.students.filter((s) => !answered.has(s.id)) : [],
    read: readings.length ? p.students.filter((s) => !confirmed.has(s.id)) : [],
  };
  return { presence, quizzes, readings, never };
}

/* ── Componentes ─────────────────────────────────────────────────── */

function BarChart({ title, sub, bars, N, empty, legend }: { title: string; sub: string; bars: Bar[]; N: number; empty: string; legend?: string }) {
  const [hov, setHov] = useState<number | null>(null);
  const h = hov != null ? bars[hov] : null;
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-3.5 rounded-xl border border-border bg-card px-5 pb-5 pt-6 sm:px-7">
      <figcaption className="flex flex-col gap-1">
        <span className="text-[17px] font-semibold">{title}</span>
        <span className="text-[13px] text-muted-foreground">{sub}</span>
      </figcaption>
      <span aria-live="polite" className="min-h-5 text-[13px]">
        {h ? `${h.d} · ${h.t} · ${h.v}% (${h.n} de ${N})${h.extra ? ` · ${h.extra}` : ""}` : bars.length ? "Toque ou passe o mouse sobre uma barra para ver o detalhe." : empty}
      </span>
      <div className="relative h-[240px] pl-10" onMouseLeave={() => setHov(null)}>
        <div className="pointer-events-none absolute inset-0">
          {(
            [
              [0, "100%", false],
              [25, "75%", true],
              [50, "50%", false],
            ] as const
          ).map(([top, label, strong]) => (
            <div key={label}>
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
          {bars.map((b, i) => (
            <button
              key={b.id}
              type="button"
              onMouseEnter={() => setHov(i)}
              onFocus={() => setHov(i)}
              onClick={() => setHov(i)}
              aria-label={`${b.d} · ${b.t} · ${b.v}% (${b.n} de ${N})${b.extra ? ` · ${b.extra}` : ""}`}
              className="relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center"
            >
              <span
                className={cn(
                  "block w-[22px] max-w-[70%] rounded-t transition-colors",
                  hov === i ? "bg-foreground" : b.special ? "bg-gold" : b.v < MIN_PCT ? "bg-destructive-mid" : "bg-primary",
                )}
                style={{ height: `${Math.max(b.v, 1)}%` }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="flex pl-10">
        {bars.map((b, i) => (
          <span key={b.id} className="flex min-w-0 flex-1 justify-center whitespace-nowrap font-mono text-[10px] text-muted-foreground">
            {bars.length <= 16 || i % 3 === 0 ? b.d : ""}
          </span>
        ))}
      </div>
      <span className="text-xs text-muted-foreground">{legend ?? "A linha escura marca o mínimo de 75%. Barras em vermelho ficaram abaixo dele."}</span>
    </figure>
  );
}

function Distribution({ title, students, metric, never, neverTitle }: { title: string; students: PStudent[]; metric: Metric; never?: PStudent[]; neverTitle?: string }) {
  const N = students.length;
  const below = students.filter((s) => s[metric] < MIN_PCT).length;
  const bands = (
    [
      ["Abaixo de 50%", 0, 50],
      ["50 a 74%", 50, 75],
      ["75 a 89%", 75, 90],
      ["90 a 100%", 90, 101],
    ] as const
  ).map(([label, lo, hi]) => ({ label, count: students.filter((s) => s[metric] >= lo && s[metric] < hi).length }));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3.5 rounded-xl border border-border bg-card px-6 py-[22px]">
        <div className="flex flex-col gap-1">
          <span className="text-[17px] font-semibold">{title}</span>
          <span className={cn("text-[13px]", below ? "text-[#8A3517]" : "text-muted-foreground")}>
            {below ? `${below} ${below === 1 ? "aluno abaixo" : "alunos abaixo"} de 75%` : "Ninguém abaixo de 75%"}
          </span>
        </div>
        {bands.map((b, i) => (
          <div key={b.label} className="grid grid-cols-[96px_minmax(0,1fr)_28px] items-center gap-2.5">
            <span className="text-[12.5px] text-ink-2">{b.label}</span>
            <div className="h-2.5 rounded-r bg-[#F1EEE7]">
              <div className={cn("h-2.5 rounded-r", i < 2 ? "bg-destructive-mid" : "bg-primary")} style={{ width: `${N ? (b.count / N) * 100 : 0}%` }} />
            </div>
            <span className="text-right font-mono text-xs">{b.count}</span>
          </div>
        ))}
      </div>
      {never && neverTitle && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card px-6 py-5">
          <span className="text-[15px] font-semibold">{neverTitle}</span>
          {never.length ? (
            <span className="text-[13.5px] leading-normal text-[#8A3517]">{never.map((s) => s.name).join(", ")}</span>
          ) : (
            <span className="text-[13.5px] text-muted-foreground">Ninguém. Todos participaram ao menos uma vez.</span>
          )}
        </div>
      )}
    </div>
  );
}

function TccFunnel({ p }: { p: Painel }) {
  const N = p.students.length;
  const count = (st: PStudent["tcc"][]) => p.students.filter((s) => st.includes(s.tcc)).length;
  const issued = new Set(p.certificates.map((c) => c.user_id));
  const steps = [
    ["Enviaram", count(["pending", "changes_requested", "approved", "rejected"])],
    ["Aguardando avaliação", count(["pending"])],
    ["Com ajustes pedidos", count(["changes_requested"])],
    ["Aprovados", count(["approved"])],
    ["Concluíram o curso", p.students.filter((s) => s.eligible).length],
    ["Certificados emitidos", p.students.filter((s) => issued.has(s.id)).length],
  ] as const;
  const failed = p.certificates.filter((c) => c.email_sent === false).length;
  const without = p.students.filter((s) => s.tcc === "none");
  return (
    <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
        <div className="flex flex-col gap-1">
          <span className="text-[17px] font-semibold">Do envio ao certificado</span>
          <span className="text-[13px] text-muted-foreground">
            Quantos alunos chegaram a cada etapa, de {N}
            {p.tccDeadline ? ` · prazo do TCC ${ddmm(new Date(p.tccDeadline))}` : ""}
          </span>
        </div>
        {steps.map(([label, n]) => (
          <div key={label} className="grid grid-cols-[150px_minmax(0,1fr)_36px] items-center gap-3 sm:grid-cols-[190px_minmax(0,1fr)_40px]">
            <span className="text-[13.5px] text-ink-2">{label}</span>
            <div className="h-3 rounded-r bg-[#F1EEE7]">
              <div className="h-3 rounded-r bg-primary" style={{ width: `${N ? (n / N) * 100 : 0}%` }} />
            </div>
            <span className="text-right font-mono text-[13px]">{n}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card px-6 py-5">
        <span className="text-[15px] font-semibold">Sem envio de TCC</span>
        {without.length ? (
          <span className="text-[13.5px] leading-normal text-[#8A3517]">{without.map((s) => s.name).join(", ")}</span>
        ) : (
          <span className="text-[13.5px] text-muted-foreground">Todos enviaram.</span>
        )}
        {failed > 0 && (
          <span className="pt-2 text-[13px] text-muted-foreground">
            {failed} {failed === 1 ? "certificado com e-mail não entregue" : "certificados com e-mail não entregue"}.{" "}
            <Link to="/gestao/certificados" className="font-medium text-primary hover:underline">
              Ver certificados →
            </Link>
          </span>
        )}
      </div>
    </section>
  );
}

/* ── Página ──────────────────────────────────────────────────────── */

export default function GestaoAnalises() {
  const { selectedCohort } = useCohort();
  const { data: p, loading } = useGestaoPainel();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([k]) => k === params.get("aba"))?.[0] ?? "geral") as Tab;
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(() => ({ key: sortFor(tab), dir: 1 }));

  const s = useMemo(() => (p ? series(p) : null), [p]);
  const rows = useMemo(() => {
    if (!p) return [];
    const term = fold(q.trim());
    return p.students
      .filter((x) => !term || fold(x.name).includes(term))
      .sort((a, b) => {
        const va = sort.key === "name" ? a.name : sort.key === "tcc" ? TCC_ORDER[a.tcc] : a[sort.key];
        const vb = sort.key === "name" ? b.name : sort.key === "tcc" ? TCC_ORDER[b.tcc] : b[sort.key];
        const c = typeof va === "string" ? va.localeCompare(vb as string, "pt-BR") : (va as number) - (vb as number);
        return c * sort.dir;
      });
  }, [p, q, sort]);

  function pickTab(t: Tab) {
    const next = new URLSearchParams(params);
    if (t === "geral") next.delete("aba");
    else next.set("aba", t);
    setParams(next, { replace: true });
    setSort({ key: sortFor(t), dir: 1 });
  }

  function exportCsv() {
    if (!p || !selectedCohort) return;
    const head = ["Aluno", "Presença (%)", "Aulas especiais (%)", "Questionários (%)", "Leituras (%)", "TCC", "Cumpre os critérios"];
    const lines = p.students.map((x) =>
      [x.name, Math.round(x.pres), Math.round(x.spec), Math.round(x.quiz), Math.round(x.read), TCC_LABEL[x.tcc], x.eligible ? "Sim" : "Não"].map(csvCell).join(";"),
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
  if (loading || !p || !s) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const N = p.students.length;
  const active = selectedCohort.is_active !== false;
  const avg = (f: (x: PStudent) => number) => (N ? Math.round(p.students.reduce((a, x) => a + f(x), 0) / N) : 0);
  const regular = s.presence.filter((b) => !b.special);
  const hasSpecial = s.presence.some((b) => b.special);
  const ctx = active
    ? `${selectedCohort.name} · ${N} alunos · até ${ddmm(new Date())}`
    : `${selectedCohort.name} · ${N} alunos · resultado final · encerrada em ${br(selectedCohort.end_date)}`;
  const kpis: { label: string; value: number; unit: string; tab: Tab }[] = [
    { label: "Presença média", value: avg((x) => x.pres), unit: "%", tab: "presenca" },
    { label: "Questionários respondidos", value: avg((x) => x.quiz), unit: "%", tab: "questionarios" },
    { label: "Leituras confirmadas", value: avg((x) => x.read), unit: "%", tab: "leituras" },
    { label: "TCCs enviados", value: p.students.filter((x) => x.tcc !== "none").length, unit: ` de ${N}`, tab: "tcc" },
  ];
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

      <div role="tablist" aria-label="Assunto" className="-mx-5 flex gap-6 overflow-x-auto border-b border-border px-5 sm:mx-0 sm:px-0">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => pickTab(k)}
            className={cn(
              "-mb-px h-11 shrink-0 border-b-2 text-[14.5px] transition-colors",
              tab === k ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "geral" && (
        <>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
            {kpis.map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={() => pickTab(k.tab)}
                className="group flex flex-col gap-2 bg-card px-[22px] py-5 text-left text-foreground transition-colors hover:bg-[#FBFAF7]"
              >
                <span className="text-[13.5px] font-semibold text-ink-2">{k.label}</span>
                <span className="text-[32px] font-medium leading-none tracking-[-0.03em] sm:text-4xl">
                  {k.value}
                  <span className="text-[17px] text-muted-foreground">{k.unit}</span>
                </span>
                <span className="text-[13px] font-medium text-primary group-hover:underline">Ver detalhes →</span>
              </button>
            ))}
          </div>
          <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <BarChart
              title="Presença por aula"
              sub={active ? "% da turma presente em cada aula obrigatória já realizada" : `% da turma presente em cada uma das ${regular.length} aulas`}
              bars={regular}
              N={N}
              empty="Nenhuma aula realizada ainda."
            />
            <Distribution title="Presença por aluno" students={p.students} metric="pres" />
          </section>
        </>
      )}

      {tab === "presenca" && (
        <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <BarChart
            title="Presença por aula"
            sub="% da turma presente em cada aula já realizada, regular e especial"
            bars={s.presence}
            N={N}
            empty="Nenhuma aula realizada ainda."
            legend={`A linha escura marca o mínimo de 75% das aulas regulares. Vermelho: aula regular abaixo dele.${hasSpecial ? " Dourado: aula especial (o mínimo delas é 20%, por aluno)." : ""}`}
          />
          <Distribution title="Presença por aluno" students={p.students} metric="pres" never={s.never.pres} neverTitle="Nunca registraram presença" />
        </section>
      )}

      {tab === "questionarios" && (
        <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <BarChart
            title="Resposta por questionário"
            sub="% da turma que respondeu, na ordem dos prazos; os abertos aparecem por último"
            bars={s.quizzes}
            N={N}
            empty="Nenhum questionário liberado ainda."
            legend="A linha escura marca o mínimo de 75%. Vermelho: encerrado abaixo dele. Dourado: ainda aberto."
          />
          <Distribution title="Questionários por aluno" students={p.students} metric="quiz" never={s.never.quiz} neverTitle="Nunca responderam um questionário" />
        </section>
      )}

      {tab === "leituras" && (
        <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <BarChart title="Confirmação por leitura" sub="% da turma que confirmou até o início da aula" bars={s.readings} N={N} empty="Nenhuma leitura com prazo vencido ainda." />
          <Distribution title="Leituras por aluno" students={p.students} metric="read" never={s.never.read} neverTitle="Nunca confirmaram uma leitura" />
        </section>
      )}

      {tab === "tcc" && <TccFunnel p={p} />}

      <section className="rounded-xl border border-border bg-card px-5 pb-2.5 pt-[22px] sm:px-7">
        <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">Alunos</span>
            <span className="font-mono text-[11.5px] text-muted-foreground">
              {rows.length} de {N} alunos · clique no cabeçalho para ordenar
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
            {rows.map((x, i) => {
              const c = (v: number) => (v < MIN_PCT ? "font-semibold text-[#8A3517]" : "");
              return (
                <div
                  key={x.id}
                  role="row"
                  className={cn(
                    "grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] gap-3 py-[11px] text-sm sm:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]",
                    i > 0 && "border-t border-line-soft",
                  )}
                >
                  <span role="cell" className="truncate font-medium">
                    {x.name}
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(x.pres))}>
                    {Math.round(x.pres)}%
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(x.quiz))}>
                    {Math.round(x.quiz)}%
                  </span>
                  <span role="cell" className={cn("tabular-nums", c(x.read))}>
                    {Math.round(x.read)}%
                  </span>
                  <span
                    role="cell"
                    className={cn(
                      "hidden sm:block",
                      x.tcc === "approved" ? "text-primary" : x.tcc === "pending" || x.tcc === "changes_requested" ? "text-gold-ink" : "text-muted-foreground",
                    )}
                  >
                    {TCC_LABEL[x.tcc]}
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
