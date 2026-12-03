import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, CalendarDays, Check, HelpCircle, Loader2, Lock, MapPin } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { useInbox } from "@/contexts/InboxContext";
import { supabase } from "@/integrations/supabase/client";
import { PageBody } from "@/components/layout/PageHeader";
import ReadingDrawer from "@/components/painel/ReadingDrawer";
import { useStudentPainel, type Lesson, type Metric, type PainelData, type TccState } from "@/hooks/useStudentPainel";
import { presenceWindow, usePresenceCheckIn } from "@/hooks/usePresenceCheckIn";
import { logActivityAttempt, friendlyError, newAttemptId } from "@/lib/attemptLog";
import { downloadIcs } from "@/lib/ics";
import {
  clock,
  dateOnly,
  ddmm,
  greeting,
  hm,
  longDay,
  monthTag,
  relativeDays,
  shortDay,
  timeRange,
  weekdayName,
} from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/* ── Peças de tipografia ──────────────────────────────────────────── */

function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink", className)}>{children}</span>;
}

function SectionTitle({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="m-0 text-[19px] font-semibold tracking-[-0.01em] md:text-[21px]">{title}</h2>
    </div>
  );
}

const card = "rounded-xl border border-border bg-card";
const btnPrimary =
  "flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-70";
const doneChip =
  "flex h-11 shrink-0 animate-in zoom-in-90 items-center justify-center gap-2 rounded-lg border border-border bg-[#FAF8F4] px-3.5 text-sm text-ink-2 duration-300";

/* ── Pendências ───────────────────────────────────────────────────── */

function PendingRow({
  n,
  label,
  live,
  title,
  meta,
  done,
  action,
}: {
  n: number;
  label: ReactNode;
  live?: boolean;
  title: ReactNode;
  meta: ReactNode;
  done: boolean;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-t border-line-soft py-5 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-grow gap-4 sm:gap-5">
        <span className="w-6 shrink-0 pt-px font-mono text-[13px] text-gold-dark">{String(n).padStart(2, "0")}</span>
        <div className="flex min-w-0 flex-grow flex-col gap-1">
          <span
            className={cn(
              "flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em]",
              live ? "text-gold-ink" : "text-muted-foreground",
            )}
          >
            {live && <span className="h-[7px] w-[7px] animate-pulse rounded-full bg-gold" />}
            {label}
          </span>
          <span className={cn("text-base font-semibold", done ? "text-ink-faint line-through decoration-1" : "text-foreground")}>
            {title}
          </span>
          <span className="text-sm text-ink-4" aria-live="polite">
            {meta}
          </span>
        </div>
      </div>
      <div className="pl-10 sm:w-[200px] sm:pl-0 [&>*]:w-full">{action}</div>
    </div>
  );
}

function useMinuteTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
}

function Pendencias({
  data,
  onRegister,
  registering,
  presenceAt,
  onOpenReading,
}: {
  data: PainelData;
  onRegister: () => void;
  registering: boolean;
  presenceAt: Date | null;
  onOpenReading: () => void;
}) {
  useMinuteTick();
  const navigate = useNavigate();
  const now = new Date();
  const rows: ReactNode[] = [];
  let doneN = 0;
  const lesson = data.todayLesson;

  if (lesson) {
    const w = presenceWindow(lesson);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const beforeOpen = !!w && nowMins < w.open;
    const left = w ? w.close - nowMins : null;
    if (data.presenceDone) doneN++;
    rows.push(
      <PendingRow
        key="aula"
        n={rows.length + 1}
        live={!data.presenceDone}
        label={`Aula de hoje${lesson.start_time ? ` · ${timeRange(lesson.start_time, lesson.end_time)}` : ""}`}
        title={lesson.title}
        done={false}
        meta={
          data.presenceDone
            ? `Presença registrada${presenceAt ? ` às ${clock(presenceAt)}` : ""}`
            : registering
              ? "Registrando…"
              : beforeOpen
                ? `O registro abre às ${hm(`${String(Math.floor(w!.open / 60)).padStart(2, "0")}:${String(w!.open % 60).padStart(2, "0")}`)}`
                : [lesson.professor_name, left != null ? `o registro fecha em ${Math.floor(left / 60)}h${String(left % 60).padStart(2, "0")}` : "registro aberto o dia todo"]
                    .filter(Boolean)
                    .join(" · ")
        }
        action={
          data.presenceDone ? (
            <span className={doneChip}>
              <Check className="h-4 w-4 text-primary" strokeWidth={2.4} />
              Registrada
            </span>
          ) : registering ? (
            <span className="flex h-11 items-center justify-center gap-2.5 rounded-lg bg-secondary text-sm text-[#3A4458]">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Verificando…
            </span>
          ) : (
            <button type="button" className={btnPrimary} onClick={onRegister} disabled={beforeOpen}>
              <MapPin className="h-4 w-4" />
              Registrar presença
            </button>
          )
        }
      />,
    );
  }

  const rl = data.readingLesson;
  if (rl) {
    if (data.readingConfirmed) doneN++;
    const d = dateOnly(rl.scheduled_date!);
    rows.push(
      <PendingRow
        key="leitura"
        n={rows.length + 1}
        label="Leitura obrigatória"
        title={`Confirme a leitura antes da aula de ${ddmm(d)}`}
        done={data.readingConfirmed}
        meta={data.readingConfirmed ? "Confirmada · conta no percentual depois da aula" : rl.required_reading}
        action={
          data.readingConfirmed ? (
            <span className={doneChip}>
              <Check className="h-4 w-4 text-primary" strokeWidth={2.4} />
              Confirmada
            </span>
          ) : (
            <button type="button" className={btnPrimary} onClick={onOpenReading}>
              Confirmar leitura
              <ArrowRight className="h-4 w-4" />
            </button>
          )
        }
      />,
    );
  }

  const q = data.openQuizzes;
  if (q.length === 0) doneN++;
  const nextUntil = q.find((x) => x.until)?.until;
  rows.push(
    <PendingRow
      key="quiz"
      n={rows.length + 1}
      label="Questionários"
      title={q.length === 0 ? "Questionários em dia" : q.length === 1 ? "1 questionário aguardando resposta" : `${q.length} questionários aguardando resposta`}
      done={q.length === 0}
      meta={
        q.length === 0
          ? "Nenhum questionário aberto sem resposta"
          : nextUntil
            ? `${q.length === 1 ? "O prazo" : "O próximo prazo"} encerra em ${ddmm(new Date(nextUntil))}, às ${clock(new Date(nextUntil))}`
            : q[0].title
      }
      action={
        q.length === 0 ? (
          <span className={doneChip}>
            <Check className="h-4 w-4 text-primary" strokeWidth={2.4} />
            Em dia
          </span>
        ) : (
          <button
            type="button"
            className={btnPrimary}
            onClick={() => navigate(q.length === 1 ? `/dashboard/questionarios?quiz=${q[0].id}` : "/dashboard/questionarios")}
          >
            Responder
            <ArrowRight className="h-4 w-4" />
          </button>
        )
      }
    />,
  );

  const total = rows.length;
  return (
    <div className={cn(card, "px-5 pb-1 pt-6 sm:px-8 sm:pb-3 sm:pt-7")}>
      <div className="flex items-end justify-between pb-4 sm:pb-5">
        <SectionTitle eyebrow="Agora" title="Pendências" />
        <span className="font-mono text-xs text-muted-foreground">
          {doneN} de {total} {doneN === 1 ? "concluída" : "concluídas"}
        </span>
      </div>
      {rows}
      {data.missedQuizzes.length > 0 && (
        <div className="mb-4 flex flex-col gap-1 rounded-lg bg-destructive-soft px-4 py-3 text-[13.5px] leading-normal text-destructive sm:mb-3">
          <span className="font-semibold">
            {data.missedQuizzes.length === 1
              ? "Um questionário fechou sem resposta sua"
              : `${data.missedQuizzes.length} questionários fecharam sem resposta sua`}
          </span>
          <span>
            {data.missedQuizzes.map((m) => `${m.title} (prazo ${ddmm(new Date(m.until))})`).join(", ")}. Se você acha que respondeu,
            fale com a coordenação.
          </span>
        </div>
      )}
    </div>
  );
}

/* ── Próxima aula ─────────────────────────────────────────────────── */

function NextLessonCard({ lesson, moduleN }: { lesson: Lesson | null; moduleN: number | null }) {
  if (!lesson) {
    return (
      <article className="flex flex-col gap-4 rounded-xl bg-primary px-6 py-7 text-[#E9E4D8] sm:px-8">
        <Eyebrow className="text-gold-light">Próxima aula</Eyebrow>
        <p className="m-0 text-[15px] leading-relaxed text-[#B9C0CE]">
          Não há outras aulas marcadas no período da turma. Quando a coordenação publicar novas datas, elas aparecem aqui.
        </p>
      </article>
    );
  }
  const d = dateOnly(lesson.scheduled_date!);
  // Numeração igual à do Percurso (posição entre os módulos da turma), não o order_index do banco.
  const moduleLabel = [moduleN ? `Módulo ${moduleN}` : null, lesson.modules?.title]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="flex flex-col gap-5 rounded-xl bg-primary px-6 py-7 text-[#E9E4D8] sm:px-8">
      <div className="flex items-center justify-between">
        <Eyebrow className="text-gold-light">{lesson.event_type === "aula_especial" ? "Próxima aula · especial" : "Próxima aula"}</Eyebrow>
        <span className="font-mono text-[11px] text-[#9FA8BC]">{relativeDays(d)}</span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[32px] font-light leading-none tracking-[-0.025em] text-white sm:text-[38px]">{shortDay(d)}</span>
        {lesson.start_time && <span className="font-mono text-sm text-[#C9CFDA]">{timeRange(lesson.start_time, lesson.end_time)}</span>}
      </div>
      <div className="h-px bg-[#33456D]" />
      <div className="flex flex-col gap-1.5">
        {moduleLabel && (
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#9FA8BC]">{moduleLabel}</span>
        )}
        <span className="text-xl font-semibold tracking-[-0.01em] text-white">{lesson.title}</span>
        {lesson.professor_name && <span className="text-sm text-[#B9C0CE]">{lesson.professor_name}</span>}
      </div>
      {lesson.required_reading && (
        <div className="flex flex-col gap-1 rounded-lg bg-[#192A4A] px-4 py-3.5">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-light">Leitura obrigatória</span>
          <span className="text-sm text-[#E9E4D8]">{lesson.required_reading}</span>
        </div>
      )}
      <div className="mt-auto flex gap-2.5">
        <Link
          to={`/dashboard/aulas?aula=${lesson.id}`}
          className="flex h-11 flex-grow items-center justify-center gap-2 rounded-lg bg-gold text-sm font-semibold text-accent-foreground transition-colors hover:bg-[#D6AA5A]"
        >
          Abrir aula
          <ArrowRight className="h-4 w-4" />
        </Link>
        <button
          type="button"
          onClick={() => {
            downloadIcs({
              uid: `lesson:${lesson.id}`,
              title: lesson.title,
              date: lesson.scheduled_date!,
              start: lesson.start_time,
              end: lesson.end_time,
              description: lesson.required_reading ? `Leitura obrigatória: ${lesson.required_reading}` : null,
            });
            toast("Arquivo de agenda baixado", { description: "Abra o arquivo para adicionar a aula ao seu calendário, com lembrete 2 h antes." });
          }}
          className="flex h-11 items-center gap-2 rounded-lg border border-[#3C4F78] px-4 text-sm text-[#E9E4D8] transition-colors hover:bg-[#25365E]"
        >
          <CalendarDays className="h-4 w-4" />
          <span className="hidden sm:inline">Minha agenda</span>
          <span className="sm:hidden">Agenda</span>
        </button>
      </div>
    </article>
  );
}

/* ── Desempenho ───────────────────────────────────────────────────── */

function MetricCell({ m, open, onToggle }: { m: Metric; open: boolean; onToggle: () => void }) {
  return (
    <div className="flex flex-col gap-3 bg-card px-5 pb-6 pt-5 md:gap-4 md:px-7 md:pb-7 md:pt-6">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13.5px] font-semibold text-ink-2 md:text-sm">{m.label}</span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label="Como este número é calculado"
          className="-my-1.5 -mr-2 flex h-8 w-8 items-center justify-center rounded-full text-[#7A8292] transition-colors hover:bg-secondary"
        >
          <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
      <div className="flex items-baseline gap-0.5">
        <span className="text-[38px] font-medium leading-none tracking-[-0.03em] tabular-nums md:text-[46px]">
          {m.perc == null ? "—" : m.perc}
        </span>
        {m.perc != null && <span className="text-lg font-medium text-muted-foreground md:text-xl">%</span>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-[3px] bg-[#ECE9E1]">
        <div
          className={cn("h-1.5 rounded-[3px] transition-[width] duration-700", m.tone === "navy" ? "bg-primary" : "bg-gold")}
          style={{ width: `${m.perc ?? 0}%` }}
        />
      </div>
      <span className="font-mono text-xs text-ink-4">{m.qty}</span>
      {open && <p className="m-0 rounded-lg bg-background px-3.5 py-3 text-[13px] leading-normal text-[#3A4458]">{m.help}</p>}
    </div>
  );
}

function Desempenho({ metrics }: { metrics: Metric[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <SectionTitle eyebrow="Desempenho no período" title="Como você está indo" />
        <span className="text-[13px] text-muted-foreground">Contam só aulas e prazos que já passaram</span>
      </div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        {metrics.map((m) => (
          <MetricCell key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} />
        ))}
      </div>
    </section>
  );
}

/* ── Percurso ─────────────────────────────────────────────────────── */

function Percurso({ data }: { data: PainelData }) {
  if (!data.modules.length) return null;
  const idx = data.modules.findIndex((m) => m.current);
  const cur = data.modules[idx];
  return (
    <section
      aria-label="Percurso"
      className={cn(card, "flex flex-col gap-4 px-5 py-[18px] md:flex-row md:items-center md:gap-7 md:px-6")}
    >
      <span className="flex shrink-0 flex-col gap-0.5">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-gold-ink">Percurso</span>
        <span className="whitespace-nowrap text-[14.5px] font-semibold">
          Módulo {idx + 1} de {data.modules.length} · {data.lessonsDone} de {data.lessonsTotal} aulas
        </span>
      </span>
      <div
        className="grid min-w-0 flex-grow gap-1.5"
        style={{ gridTemplateColumns: `repeat(${data.modules.length}, minmax(0, 1fr))` }}
      >
        {data.modules.map((m) => {
          const pct = m.total ? (m.done / m.total) * 100 : 0;
          return (
            <div key={m.id} title={`${m.name} · ${m.done}/${m.total} aulas`} className="flex min-w-0 flex-col gap-1.5">
              <div className="h-1 overflow-hidden rounded-sm bg-[#ECE9E1]">
                <div className={cn("h-1", pct >= 100 ? "bg-primary" : "bg-gold")} style={{ width: `${pct}%` }} />
              </div>
              <span className={cn("truncate text-xs", m.current ? "font-medium text-foreground" : "text-ink-3")}>
                <span className="md:hidden">{m.n}</span>
                <span className="hidden md:inline">
                  {m.n} · {m.name}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      {cur && (
        <span className="text-[13px] text-ink-3 md:hidden">
          Em andamento: <span className="font-medium text-foreground">{cur.name}</span> · {cur.done} de {cur.total} aulas
        </span>
      )}
      <Link to="/dashboard/aulas" className="shrink-0 text-sm font-medium text-primary no-underline hover:text-gold-dark">
        Ver aulas →
      </Link>
    </section>
  );
}

/* ── Agenda e TCC ─────────────────────────────────────────────────── */

function Agenda({ data }: { data: PainelData }) {
  return (
    <div className={cn(card, "px-5 pb-2 pt-6 sm:px-8 sm:pb-3 sm:pt-7")}>
      <div className="flex items-end justify-between pb-4">
        <SectionTitle eyebrow="Próximos 14 dias" title="Agenda" />
        <Link to="/dashboard/calendario" className="text-sm font-medium text-primary hover:text-gold-dark">
          Calendário completo
        </Link>
      </div>
      {data.agenda.length === 0 && (
        <p className="m-0 border-t border-line-soft py-5 text-sm text-ink-4">Nada marcado para as próximas duas semanas.</p>
      )}
      {data.agenda.slice(0, 6).map((ev) => {
        const d = dateOnly(ev.date);
        const inner = (
          <>
            <div className="flex w-[52px] shrink-0 flex-col items-center rounded-lg border border-border py-1.5">
              <span className="font-mono text-[10.5px] tracking-[0.08em] text-gold-ink">{monthTag(d)}</span>
              <span className="text-2xl font-medium leading-[1.1] tracking-[-0.02em]">{String(d.getDate()).padStart(2, "0")}</span>
            </div>
            <div className="flex min-w-0 flex-col gap-[3px]">
              <span className="truncate text-[15px] font-semibold">{ev.title}</span>
              <span className="text-[13px] text-ink-4">{[weekdayName(d), hm(ev.time), ev.kind].filter(Boolean).join(" · ")}</span>
            </div>
          </>
        );
        return ev.lessonId ? (
          <Link
            key={ev.key}
            to={`/dashboard/aulas?aula=${ev.lessonId}`}
            className="-mx-2 flex items-center gap-[18px] rounded-lg border-t border-line-soft px-2 py-4 text-foreground transition-colors hover:bg-subtle"
          >
            {inner}
          </Link>
        ) : (
          <div key={ev.key} className="flex items-center gap-[18px] border-t border-line-soft py-4">
            {inner}
          </div>
        );
      })}
    </div>
  );
}

const fmtDeadline = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)}, ${clock(d)}`;
};

function TccCard({ tcc }: { tcc: TccState }) {
  if (tcc.kind === "hidden") return null;
  const status: Record<Exclude<TccState["kind"], "hidden">, { title: string; text: ReactNode; dot: string; cta: string; primary?: boolean }> = {
    fechado: { title: "Envio ainda não abriu", text: "", dot: "", cta: "Ver modelo e orientações" },
    aberto: {
      title: "Ainda não entregue",
      text: "O período de envio está aberto. Depois de enviar, o status muda para “aguardando aprovação”.",
      dot: "border-2 border-gold-dark",
      cta: "Enviar TCC",
      primary: true,
    },
    encerrado: {
      title: "Prazo de envio encerrado",
      text: "O período de envio terminou sem um arquivo seu. Fale com a coordenação.",
      dot: "bg-destructive-mid",
      cta: "Ver TCC",
    },
    aguardando: {
      title: "Aguardando aprovação",
      text: "Seu trabalho foi enviado. Você recebe um aviso quando a coordenação revisar.",
      dot: "bg-gold",
      cta: "Ver envio",
    },
    ajustes: {
      title: "Ajustes pedidos",
      text: "A coordenação pediu ajustes no seu trabalho. Veja os comentários e envie uma nova versão.",
      dot: "bg-destructive-mid",
      cta: "Ver comentários",
      primary: true,
    },
    aprovado: { title: "TCC aprovado", text: "Seu trabalho foi aprovado. Esta etapa da formação está concluída.", dot: "bg-primary", cta: "Ver TCC" },
  };
  const s = status[tcc.kind];
  const days = tcc.kind === "fechado" ? Math.ceil((new Date(tcc.opensAt).getTime() - Date.now()) / 86400000) : 0;

  return (
    <div className={cn(card, "flex flex-col gap-3.5 px-6 py-6")}>
      <Eyebrow>Trabalho de conclusão</Eyebrow>
      <div className="flex items-center gap-2.5">
        {tcc.kind === "fechado" ? (
          <Lock className="h-4 w-4 text-muted-foreground" />
        ) : (
          <span className={cn("h-2.5 w-2.5 rounded-full", s.dot)} />
        )}
        <span className="text-[17px] font-semibold">{s.title}</span>
      </div>
      {tcc.kind === "fechado" && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border">
          <span className="flex flex-col gap-0.5 bg-[#FAF8F4] px-3 py-2.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Abre em</span>
            <span className="text-[14.5px] font-semibold">{ddmm(new Date(tcc.opensAt))}</span>
          </span>
          <span className="flex flex-col gap-0.5 bg-[#FAF8F4] px-3 py-2.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Prazo final</span>
            <span className="text-[14.5px] font-semibold">{tcc.deadline ? fmtDeadline(tcc.deadline) : "A definir"}</span>
          </span>
        </div>
      )}
      <p className="m-0 text-sm leading-normal text-ink-3">
        {tcc.kind === "fechado"
          ? `${days <= 1 ? "Abre amanhã" : `Faltam ${days} dias para abrir`}. Enquanto isso, você já pode baixar o modelo e ler as orientações.`
          : tcc.kind === "aberto" && tcc.deadline
            ? `O período de envio está aberto até ${fmtDeadline(tcc.deadline)}. Depois de enviar, o status muda para “aguardando aprovação”.`
            : s.text}
      </p>
      <Link
        to="/dashboard/tcc"
        className={cn(
          "flex h-11 items-center justify-center rounded-lg border text-sm font-medium transition-colors",
          s.primary ? "border-primary text-primary hover:bg-secondary" : "border-input bg-card text-ink-2 hover:bg-secondary",
        )}
      >
        {s.cta}
      </Link>
    </div>
  );
}

/* ── Esqueleto ────────────────────────────────────────────────────── */

function Skeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Carregando o painel">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className={cn(card, "h-[320px] animate-pulse")} />
        <div className="h-[320px] animate-pulse rounded-xl bg-primary/90" />
      </div>
      <div className={cn(card, "h-[190px] animate-pulse")} />
    </div>
  );
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function DashboardHome() {
  const { profile, user } = useAuth();
  const { selectedCohort } = useCohort();
  const { items, openInbox } = useInbox();
  const { data, error, reload, setData } = useStudentPainel();
  const { checkIn, busy } = usePresenceCheckIn();
  const [presenceAt, setPresenceAt] = useState<Date | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const [readingSaving, setReadingSaving] = useState(false);

  const now = new Date();
  const firstName = (profile?.full_name || "").split(" ")[0];
  const unreadAnn = items.filter((i) => !i.read);

  async function register() {
    if (!data?.todayLesson) return;
    const res = await checkIn(data.todayLesson);
    if (res.ok === true) {
      setPresenceAt(res.at);
      setData((d) => (d ? { ...d, presenceDone: true } : d));
      toast.success(`Presença registrada às ${clock(res.at)}`, { description: "Ela já conta no seu percentual de presença." });
      void reload();
    } else {
      toast.error("Não foi possível registrar a presença", { description: "message" in res ? res.message : "", duration: 8000 });
    }
  }

  async function setReading(confirm: boolean) {
    const lesson = data?.readingLesson;
    if (!lesson || !user) return;
    const attemptId = newAttemptId();
    const log = (outcome: string, err?: { code?: string; message: string }) =>
      logActivityAttempt({
        userId: user.id,
        kind: "reading",
        refId: lesson.id,
        cohortId: selectedCohort?.id,
        attemptId,
        outcome,
        errorMessage: err ? `${err.code ?? ""} ${err.message}` : null,
      });
    log("started");
    setReadingSaving(true);
    const { error: err } = confirm
      ? await supabase.from("reading_confirmations").insert({ lesson_id: lesson.id, user_id: user.id })
      : await supabase.from("reading_confirmations").delete().eq("lesson_id", lesson.id).eq("user_id", user.id);
    setReadingSaving(false);

    if (err && err.code !== "23505") {
      log(confirm ? "confirm_error" : "unconfirm_error", err);
      toast.error("Não foi possível salvar", { description: friendlyError(err) });
      return;
    }
    log(confirm ? (err ? "duplicate" : "confirm") : "unconfirm");
    setData((d) => (d ? { ...d, readingConfirmed: confirm } : d));
    setReadingOpen(false);
    if (confirm) {
      toast.success("Leitura confirmada", {
        description: `Ela entra no seu percentual depois da aula de ${ddmm(dateOnly(lesson.scheduled_date!))}.`,
        action: { label: "Desfazer", onClick: () => void setReading(false) },
      });
    }
  }

  const pendingCount = data
    ? (data.todayLesson && !data.presenceDone ? 1 : 0) +
      (data.readingLesson && !data.readingConfirmed ? 1 : 0) +
      (data.openQuizzes.length ? 1 : 0)
    : null;

  return (
    <PageBody className="lg:gap-10">
      <section className="order-1 flex flex-col gap-2.5 md:gap-3 lg:order-none">
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
          {longDay(now)}
          {selectedCohort && <span className="md:hidden"> · {selectedCohort.name}</span>}
        </span>
        <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">
          {greeting(now)}
          {firstName ? `, ${firstName}` : ""}.
        </h1>
        <p className="m-0 min-h-6 text-[15px] text-ink-3 md:text-base">
          {pendingCount == null
            ? ""
            : pendingCount === 0
              ? "Tudo em dia por aqui. Bom estudo."
              : pendingCount === 1
                ? "Você tem 1 pendência para resolver."
                : `Você tem ${pendingCount} pendências para resolver.`}
        </p>
      </section>

      {unreadAnn.length > 0 && (
        <button
          type="button"
          onClick={() => openInbox(unreadAnn[0].key)}
          className="order-3 flex min-h-[52px] w-full items-center gap-3.5 rounded-[10px] border border-gold-line bg-gold-tint px-5 py-2.5 text-left text-foreground transition-colors hover:bg-gold-soft lg:order-none lg:-mt-4"
        >
          <span className="hidden shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-gold-ink sm:inline">
            Novo aviso
          </span>
          <span className="min-w-0 flex-grow truncate text-[14.5px] font-medium">{unreadAnn[0].title}</span>
          {unreadAnn.length > 1 && (
            <span className="hidden shrink-0 text-[13px] text-muted-foreground sm:inline">+{unreadAnn.length - 1} não lidos</span>
          )}
          <span className="shrink-0 text-sm font-medium text-primary">Ler →</span>
        </button>
      )}

      {error && (
        <div className="order-2 flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive-soft px-5 py-4 text-sm text-destructive">
          {error}
          <button type="button" onClick={() => void reload()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </div>
      )}

      {!data && !error && (
        <div className="order-2 lg:order-none">
          <Skeleton />
        </div>
      )}

      {data && (
        <>
          {/* No celular a ordem é: pendências, aviso, próxima aula, percurso, desempenho, agenda. */}
          <section className="contents lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-6">
            <div className="order-2 lg:order-none">
              <Pendencias
                data={data}
                onRegister={() => void register()}
                registering={busy}
                presenceAt={presenceAt}
                onOpenReading={() => setReadingOpen(true)}
              />
            </div>
            <div className="order-4 lg:order-none">
              <NextLessonCard
                lesson={data.nextLesson}
                moduleN={data.nextLesson ? data.modules.findIndex((m) => m.id === data.nextLesson!.module_id) + 1 || null : null}
              />
            </div>
          </section>

          <div className="order-6 lg:order-none">
            <Desempenho metrics={data.metrics} />
          </div>
          <div className="order-5 lg:order-none">
            <Percurso data={data} />
          </div>

          <section
            className={cn(
              "order-7 grid items-stretch gap-6 lg:order-none",
              data.tcc.kind !== "hidden" && "lg:grid-cols-[minmax(0,1fr)_360px]",
            )}
          >
            <Agenda data={data} />
            <TccCard tcc={data.tcc} />
          </section>
        </>
      )}

      <ReadingDrawer
        lesson={data?.readingLesson ?? null}
        open={readingOpen}
        onOpenChange={setReadingOpen}
        onConfirm={() => void setReading(true)}
        saving={readingSaving}
      />
    </PageBody>
  );
}
