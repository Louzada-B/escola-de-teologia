import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Check, Loader2, MessageCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import SidePanel from "@/components/layout/SidePanel";
import { useGestaoPainel, type Painel, type PLesson, type PStudent } from "@/hooks/useGestaoPainel";
import { isPresenceOpen, presenceWindow } from "@/hooks/usePresenceCheckIn";
import { MIN_PCT } from "@/lib/completion";
import { clock, dateOnly, ddmm, greeting, hm, longDay, timeRange } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

const MON = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const tag = (d: string) => `${d.slice(8, 10)} ${MON[Number(d.slice(5, 7)) - 1]}`;
const br = (d: string) => d.split("-").reverse().join("/");
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
const minsToHm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
const daysAgo = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 86400000));
const pctTxt = (v: number) => `${Math.round(v)}%`;

/** wa.me: número brasileiro sem DDI ganha o 55. */
function waLink(phone: string | null, text: string) {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(text)}`;
}

type Task = { id: string; n: number; title: string; meta: string; cta: string; to: string; urgent?: boolean };

/* ── Pendências ──────────────────────────────────────────────────── */

function buildTasks(p: Painel, active: boolean): Task[] {
  const t: Task[] = [];
  if (active) {
    const pending = p.tcc.filter((s) => s.status === "pending");
    if (pending.length) {
      const oldest = Math.max(...pending.map((s) => daysAgo(s.updated_at || s.created_at)));
      t.push({
        id: "tcc",
        n: pending.length,
        title: pending.length === 1 ? "TCC aguardando sua avaliação" : "TCCs aguardando sua avaliação",
        meta: oldest === 0 ? "Enviado hoje" : `O mais antigo foi enviado há ${oldest} ${oldest === 1 ? "dia" : "dias"}`,
        cta: "Avaliar",
        to: "/gestao/tcc",
        urgent: oldest >= 7,
      });
    }
    const in14 = new Date(Date.now() + 14 * 86400000).toLocaleDateString("en-CA");
    const soon = p.lessons.filter((l) => l.event_type === "aula" && l.scheduled_date >= p.today && l.scheduled_date <= in14);
    const withQuiz = new Set(p.quizzes.map((q) => q.lesson_id));
    const noQuiz = soon.filter((l) => !withQuiz.has(l.id));
    if (noQuiz.length) {
      const l = noQuiz[0];
      t.push({
        id: "quiz",
        n: noQuiz.length,
        title: noQuiz.length === 1 ? `Aula de ${ddmm(dateOnly(l.scheduled_date))} ainda sem questionário` : `${noQuiz.length} aulas dos próximos 14 dias sem questionário`,
        meta: noQuiz.length === 1 ? `${l.title} · o questionário abre depois da aula` : noQuiz.map((x) => ddmm(dateOnly(x.scheduled_date))).join(", "),
        cta: "Criar",
        to: noQuiz.length === 1 ? `/gestao/questionarios?novo=1&aula=${l.id}` : "/gestao/questionarios",
      });
    }
    const noText = soon.filter((l) => l.required_reading && !p.readingFiles.has(l.id));
    if (noText.length) {
      const l = noText[0];
      t.push({
        id: "leitura",
        n: noText.length,
        title: noText.length === 1 ? "Leitura sem o texto marcado" : "Leituras sem o texto marcado",
        meta: noText.length === 1 ? `${l.title} · os alunos ainda não conseguem baixar o texto` : noText.map((x) => ddmm(dateOnly(x.scheduled_date))).join(", "),
        cta: "Resolver",
        to: `/gestao/aulas?aula=${l.id}`,
      });
    }
    const risk = p.students.filter((s) => s.pres < MIN_PCT);
    if (risk.length) {
      const lastTwo = p.lessons.filter((l) => l.event_type === "aula" && l.mandatory_attendance && l.scheduled_date <= p.today).slice(-2);
      const both = lastTwo.length === 2 ? risk.filter((s) => lastTwo.every((l) => s.missed.includes(l.scheduled_date))).length : 0;
      t.push({
        id: "risco",
        n: risk.length,
        title: risk.length === 1 ? "Aluno com presença abaixo de 75%" : "Alunos com presença abaixo de 75%",
        meta: both ? `${both === 1 ? "Um deles faltou" : `${both} deles faltaram`} às duas últimas aulas` : "Um contato agora costuma evitar a desistência",
        cta: "Ver alunos",
        to: "#risco",
        urgent: true,
      });
    }
  } else {
    const failed = p.certificates.filter((c) => c.email_sent === false);
    if (failed.length) {
      const names = failed.map((c) => p.students.find((s) => s.id === c.user_id)?.name).filter(Boolean);
      t.push({
        id: "cert-mail",
        n: failed.length,
        title: failed.length === 1 ? "Certificado com e-mail não entregue" : "Certificados com e-mail não entregue",
        meta: `${names.slice(0, 2).join(", ")}${names.length > 2 ? "…" : ""} · confira o endereço e reenvie`,
        cta: "Ver",
        to: "/gestao/certificados",
      });
    }
    const issued = new Set(p.certificates.map((c) => c.user_id));
    const missing = p.students.filter((s) => s.eligible && !issued.has(s.id));
    if (missing.length) {
      t.push({
        id: "cert",
        n: missing.length,
        title: missing.length === 1 ? "Formando sem certificado emitido" : "Formandos sem certificado emitido",
        meta: "Concluíram o curso e ainda não têm certificado no portal",
        cta: "Emitir",
        to: "/gestao/certificados",
        urgent: true,
      });
    }
  }
  return t;
}

function TasksCard({ tasks, active }: { tasks: Task[]; active: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card px-5 pb-2.5 pt-6 sm:px-[30px] sm:pt-[26px]">
      <div className="flex flex-col gap-1.5 pb-3.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">{active ? "Precisa da sua atenção" : "Fechamento da turma"}</span>
        <h2 className="m-0 text-[21px] font-semibold">
          {tasks.length === 0 ? "Nenhuma pendência" : `${tasks.length} ${tasks.length === 1 ? "pendência" : "pendências"}`}
        </h2>
      </div>
      {tasks.map((k, i) => {
        const cls =
          "flex h-10 w-[136px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-input bg-card px-4 text-[13.5px] font-medium text-primary transition-colors hover:bg-secondary";
        return (
          <div key={k.id} className={cn("flex flex-wrap items-center gap-x-[18px] gap-y-3 py-[18px] sm:flex-nowrap", i > 0 && "border-t border-line-soft")}>
            <span
              className={cn(
                "flex h-[34px] min-w-[34px] items-center justify-center rounded-full px-2 font-mono text-sm font-medium",
                k.urgent ? "bg-[#F6E5DD] text-[#8A3517]" : "bg-[#F7EEDC] text-[#6B4E17]",
              )}
            >
              {k.n}
            </span>
            <span className="flex min-w-0 flex-1 basis-[calc(100%-52px)] flex-col gap-[3px] sm:basis-auto">
              <span className="text-[15.5px] font-semibold">{k.title}</span>
              <span className="text-[13.5px] text-muted-foreground">{k.meta}</span>
            </span>
            {k.to.startsWith("#") ? (
              <a href={k.to} className={cn(cls, "ml-[52px] sm:ml-0")}>
                {k.cta}
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            ) : (
              <Link to={k.to} className={cn(cls, "ml-[52px] sm:ml-0")}>
                {k.cta}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        );
      })}
      {tasks.length === 0 && <p className="m-0 py-5 text-[15px] text-primary">Nada pendente. Bom trabalho.</p>}
      {!active && (
        <p className="m-0 border-t border-line-soft pb-[18px] pt-3.5 text-[13.5px] leading-normal text-muted-foreground">
          Turma encerrada: presença, leituras, questionários e TCC não recebem mais registros.
        </p>
      )}
    </div>
  );
}

/* ── Aula de hoje / próxima aula ─────────────────────────────────── */

function lessonQuizLine(p: Painel, l: PLesson) {
  const q = p.quizzes.find((x) => x.lesson_id === l.id);
  if (!q) return "sem questionário";
  const now = new Date();
  if (q.available_from && new Date(q.available_from) > now) {
    const d = new Date(q.available_from);
    return d.toLocaleDateString("en-CA") === p.today ? `abre às ${clock(d)}` : `abre em ${ddmm(d)}, ${clock(d)}`;
  }
  const n = p.quizResponses.filter((r) => r.quiz_id === q.id).length;
  return `${n} de ${p.students.length} responderam`;
}

function TodayCard({ p, lesson, onList }: { p: Painel; lesson: PLesson; onList: () => void }) {
  const isToday = lesson.scheduled_date === p.today;
  const total = p.students.length;
  const ids = new Set(p.students.map((s) => s.id));
  const present = p.attendance.filter((a) => a.lesson_id === lesson.id && ids.has(a.user_id)).length;
  const w = presenceWindow(lesson);
  const open = isToday && isPresenceOpen(lesson);
  const reads = p.readConfirms.filter((r) => r.lesson_id === lesson.id).length;
  const hasText = p.readingFiles.has(lesson.id);

  return (
    <article className="flex flex-col gap-[18px] rounded-xl bg-[#1F3051] px-6 py-[26px] text-[#E9E4D8] sm:px-7">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#D9B26A]">
          <span className={cn("h-2 w-2 rounded-full bg-gold", open && "animate-pulse")} />
          {isToday ? (open ? "Aula de hoje · ao vivo" : "Aula de hoje") : `Próxima aula · ${longDay(dateOnly(lesson.scheduled_date)).toLowerCase()}`}
        </span>
        <span className="shrink-0 font-mono text-xs text-[#C9CFDA]">{timeRange(lesson.start_time, lesson.end_time).replace(" – ", "–")}</span>
      </div>
      <span className="text-[24px] font-medium leading-[1.15] tracking-[-0.02em] text-white sm:text-[28px]">{lesson.title}</span>
      {isToday ? (
        <>
          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-[#B9C0CE]">Presença registrada</span>
              <span className="text-[30px] font-medium tabular-nums text-white">
                {present}
                <span className="text-base text-[#9FA8BC]"> de {total}</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-[3px] bg-[#33456D]">
              <div className="h-1.5 bg-gold transition-[width] duration-500" style={{ width: `${total ? (present / total) * 100 : 0}%` }} />
            </div>
            <span className="text-[13px] text-[#9FA8BC]">
              {total - present} ainda não {total - present === 1 ? "registrou" : "registraram"}
              {w ? (open ? ` · registro aberto até ${minsToHm(w.close)}` : ` · registro pelo celular das ${minsToHm(w.open)} às ${minsToHm(w.close)}`) : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={onList}
            className="h-11 rounded-lg bg-gold text-sm font-semibold text-sidebar transition-colors hover:bg-[#D3A757]"
          >
            Ver lista de presença
          </button>
        </>
      ) : null}
      <div className="flex flex-col gap-1 border-t border-[#33456D] pt-3 text-[13px] text-[#B9C0CE]">
        {lesson.required_reading && (
          <span>
            Leitura:{" "}
            <span className="text-white">
              {!hasText ? "falta marcar o texto" : `${reads} de ${total} confirmaram`}
            </span>
          </span>
        )}
        <span>
          Questionário da aula: <span className="text-white">{lessonQuizLine(p, lesson)}</span>
        </span>
        {lesson.professor_name && (
          <span>
            Professor: <span className="text-white">{lesson.professor_name}</span>
          </span>
        )}
      </div>
    </article>
  );
}

/* ── Lista de presença (gaveta) ──────────────────────────────────── */

function PresenceDrawer({ p, lesson, open, onOpenChange, onMarked }: { p: Painel; lesson: PLesson; open: boolean; onOpenChange: (v: boolean) => void; onMarked: (userId: string) => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const byUser = new Map(p.attendance.filter((a) => a.lesson_id === lesson.id).map((a) => [a.user_id, a]));
  const missing = p.students.filter((s) => !byUser.has(s.id));
  const done = p.students.filter((s) => byUser.has(s.id));
  const total = p.students.length;
  const w = presenceWindow(lesson);

  async function mark(s: PStudent) {
    setBusy(s.id);
    const { error } = await supabase.from("attendance_records").insert({ user_id: s.id, lesson_id: lesson.id, latitude: 0, longitude: 0 });
    setBusy(null);
    if (error && error.code !== "23505") {
      toast.error("Não foi possível registrar", { description: error.message });
      return;
    }
    onMarked(s.id);
    toast.success("Presença registrada", { description: `${s.name.split(" ")[0]} está presente na aula de hoje.` });
  }

  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      width={520}
      label={`Presença · ${longDay(dateOnly(lesson.scheduled_date)).split(",")[0].toLowerCase()}, ${ddmm(dateOnly(lesson.scheduled_date))}${lesson.start_time ? ` · ${hm(lesson.start_time)}` : ""}`}
      footer={
        <div className="flex items-center justify-between gap-3">
          <Link to="/gestao/presenca" className="text-sm font-medium text-primary hover:underline">
            Abrir presença de todas as aulas →
          </Link>
          <button type="button" onClick={() => onOpenChange(false)} className="h-10 rounded-lg border border-input bg-card px-4 text-[13.5px] text-ink-2 hover:bg-secondary">
            Fechar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5 border-b border-border px-5 pb-5 sm:px-8">
        <h2 className="m-0 text-[26px] font-medium leading-[1.15] tracking-[-0.02em]">{lesson.title}</h2>
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-ink-3">Registraram</span>
          <span className="text-2xl font-medium tabular-nums">
            {done.length}
            <span className="text-sm text-muted-foreground"> de {total}</span>
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-[3px] bg-border">
          <div className="h-1.5 bg-gold transition-[width] duration-500" style={{ width: `${total ? (done.length / total) * 100 : 0}%` }} />
        </div>
        {w && <span className="text-[12.5px] text-muted-foreground">Registro pelo celular aberto até {minsToHm(w.close)}. Depois disso, só a gestão consegue registrar.</span>}
      </div>
      <div className="px-5 pb-6 sm:px-8">
        {missing.length > 0 && (
          <>
            <span className="block pb-1.5 pt-4 font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8A3517]">Ainda não registraram · {missing.length}</span>
            {missing.map((s) => (
              <div key={s.id} className="flex h-[52px] items-center justify-between gap-3 border-t border-border">
                <span className="flex min-w-0 flex-col gap-px">
                  <span className="truncate text-sm font-medium">{s.name}</span>
                  {s.pres < MIN_PCT && <span className="text-xs text-muted-foreground">presença {pctTxt(s.pres)}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => void mark(s)}
                  disabled={busy === s.id || !user}
                  className="flex h-[34px] w-[104px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-input bg-card text-[12.5px] font-medium text-primary hover:bg-secondary disabled:opacity-60"
                >
                  {busy === s.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Registrar
                </button>
              </div>
            ))}
          </>
        )}
        <span className="block pb-1.5 pt-5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-primary">Registraram · {done.length}</span>
        {done.map((s) => {
          const a = byUser.get(s.id)!;
          const byStaff = !!a.marked_by && a.marked_by !== s.id;
          return (
            <div key={s.id} className="flex h-[46px] items-center justify-between gap-3 border-t border-border">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-primary text-white">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
                <span className="truncate text-sm">{s.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 font-mono text-[11.5px] text-muted-foreground">
                {byStaff && <span title="Registrada pela gestão" className="h-[7px] w-[7px] rounded-full bg-gold" />}
                {byStaff ? (a.marked_by === user?.id ? "por você" : "pela gestão") : "pelo celular"} · {clock(new Date(a.checked_in_at))}
              </span>
            </div>
          );
        })}
        <p className="mb-0 mt-[18px] text-[12.5px] leading-normal text-muted-foreground">
          O ponto dourado marca presença registrada pela gestão. Só a gestão vê essa marca; para o aluno, é uma presença normal.
        </p>
      </div>
    </SidePanel>
  );
}

/* ── Agenda ──────────────────────────────────────────────────────── */

type Row = { key: string; date: string; title: string; meta: string; warn?: boolean };

function agenda(p: Painel, from: string, to: string, skipLessonId?: string): Row[] {
  const rows: Row[] = [];
  const withQuiz = new Set(p.quizzes.map((q) => q.lesson_id));
  p.lessons
    .filter((l) => l.scheduled_date >= from && l.scheduled_date <= to && l.id !== skipLessonId)
    .forEach((l) => {
      const falta = [l.event_type === "aula" && !withQuiz.has(l.id) && "questionário", l.required_reading && !p.readingFiles.has(l.id) && "texto da leitura"].filter(Boolean);
      const special = l.event_type === "aula_especial";
      rows.push({
        key: `l-${l.id}`,
        date: l.scheduled_date,
        title: special ? `Aula especial: ${l.title}` : l.title,
        meta: falta.length ? `falta ${falta.join(" e ")}` : [hm(l.start_time), l.professor_name].filter(Boolean).join(" · "),
        warn: falta.length > 0,
      });
    });
  p.quizzes
    .filter((q) => {
      const d = q.available_until ? new Date(q.available_until).toLocaleDateString("en-CA") : null;
      return !!d && d >= from && d <= to;
    })
    .forEach((q) => {
      const d = new Date(q.available_until!).toLocaleDateString("en-CA");
      const l = p.lessons.find((x) => x.id === q.lesson_id);
      const n = p.quizResponses.filter((r) => r.quiz_id === q.id).length;
      rows.push({
        key: `q-${q.id}`,
        date: d,
        title: `Prazo · Questionário${l ? ` da aula ${ddmm(dateOnly(l.scheduled_date))}` : `: ${q.title}`}`,
        meta: `${n} de ${p.students.length} responderam`,
        warn: n < p.students.length,
      });
    });
  p.events
    .filter((e) => e.event_date >= from && e.event_date <= to)
    .forEach((e) =>
      rows.push({
        key: `e-${e.id}`,
        date: e.event_date,
        title: e.title,
        meta: [e.event_type === "formatura" ? "Formatura" : "Evento", e.start_time && hm(e.start_time), e.location && !/^https?:/i.test(e.location) && e.location]
          .filter(Boolean)
          .join(" · "),
      }),
    );
  return rows.sort((a, b) => (a.date === b.date ? a.key.localeCompare(b.key) : a.date < b.date ? -1 : 1));
}

function AgendaCard({ title, rows, empty }: { title: string; rows: Row[]; empty: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-5 pb-2.5 pt-6 sm:px-[26px]">
      <div className="flex items-baseline justify-between pb-2.5">
        <h2 className="m-0 text-[19px] font-semibold">{title}</h2>
        <Link to="/gestao/aulas" className="text-[13px] font-medium text-primary hover:underline">
          Módulos e aulas →
        </Link>
      </div>
      {rows.length === 0 && <p className="m-0 border-t border-line-soft py-4 text-sm text-muted-foreground">{empty}</p>}
      {rows.slice(0, 8).map((r) => (
        <div key={r.key} className="flex gap-3 border-t border-line-soft py-3">
          <span className="w-11 shrink-0 pt-0.5 font-mono text-[11px] text-muted-foreground">{tag(r.date)}</span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">{r.title}</span>
            {r.meta && <span className={cn("text-[12.5px]", r.warn ? "text-gold-ink" : "text-muted-foreground")}>{r.meta}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── Página ──────────────────────────────────────────────────────── */

export default function GestaoHome() {
  const { profile } = useAuth();
  const { selectedCohort } = useCohort();
  const { data: p, loading, setData } = useGestaoPainel();
  const [listOpen, setListOpen] = useState(false);
  const first = (profile?.full_name || "").trim().split(/\s+/)[0];
  const active = selectedCohort?.is_active !== false;

  const derived = useMemo(() => {
    if (!p || !selectedCohort) return null;
    const regular = p.lessons.filter((l) => l.event_type === "aula");
    const nowHm = new Date().toTimeString().slice(0, 5);
    const doneLessons = regular.filter((l) => l.scheduled_date < p.today || (l.scheduled_date === p.today && !!l.end_time && l.end_time.slice(0, 5) <= nowHm));
    const modules = [...new Set(p.lessons.map((l) => l.module_id).filter(Boolean))];
    const nextLesson = p.lessons.find((l) => l.scheduled_date >= p.today && l.event_type !== "evento");
    const curModule = nextLesson?.module_id ? modules.indexOf(nextLesson.module_id) + 1 : modules.length;
    const avg = (f: (s: PStudent) => number) => (p.students.length ? p.students.reduce((a, s) => a + f(s), 0) / p.students.length : 0);
    return {
      tasks: buildTasks(p, active),
      regular,
      doneLessons,
      modules,
      nextLesson,
      curModule,
      pres: avg((s) => s.pres),
      read: avg((s) => s.read),
      below: p.students.filter((s) => s.pres < MIN_PCT).length,
      tccSent: p.tcc.filter((t) => t.status !== "rejected").length,
      tccApproved: p.tcc.filter((t) => t.status === "approved").length,
      tccChanges: p.tcc.filter((t) => t.status === "changes_requested").length,
      graduation: p.events.find((e) => e.event_type === "formatura"),
    };
  }, [p, selectedCohort, active]);

  const actions = active ? (
    <>
      <Link to="/gestao/avisos" className="hidden h-10 items-center sm:flex rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
        Novo aviso
      </Link>
      <Link to="/gestao/aulas" className="hidden h-10 items-center sm:flex rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
        Nova aula
      </Link>
      <Link to="/gestao/questionarios" className="flex h-10 items-center rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440]">
        Novo questionário
      </Link>
    </>
  ) : (
    <span className="font-mono text-xs text-muted-foreground">Turma encerrada · somente consulta</span>
  );

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title={first ? `${greeting()}, ${first}.` : "Painel da turma"} description="Escolha uma turma no menu para ver o painel." />
      </PageBody>
    );
  }
  if (loading || !p || !derived) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const d = derived;
  const todayLesson = p.lessons.find((l) => l.scheduled_date === p.today && l.event_type !== "evento");
  const cardLesson = todayLesson ?? d.nextLesson;
  const in14 = new Date(Date.now() + 14 * 86400000).toLocaleDateString("en-CA");
  const issued = p.certificates.length;
  const formandos = p.students.filter((s) => s.eligible).length;
  const risk = active ? p.students.filter((s) => s.pres < MIN_PCT) : p.students.filter((s) => !s.eligible);
  const ctxLine = active
    ? [
        `${p.students.length} alunos`,
        d.modules.length ? `Módulo ${d.curModule} de ${d.modules.length}` : null,
        `${d.doneLessons.length} de ${d.regular.length} aulas realizadas`,
      ]
        .filter(Boolean)
        .join(" · ")
    : [
        `Turma encerrada em ${br(selectedCohort.end_date)}`,
        d.graduation ? `formatura em ${br(d.graduation.event_date)}` : null,
        `${p.students.length} alunos`,
        `${d.regular.length} aulas realizadas`,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <PageBody>
      <PageHeader
        eyebrow={`${longDay(new Date())} · ${selectedCohort.name}`}
        title={first ? `${greeting()}, ${first}.` : `${greeting()}.`}
        description={ctxLine}
        actions={actions}
      />

      <section className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
        <TasksCard tasks={d.tasks} active={active} />
        <div className="flex min-w-0 flex-col gap-6">
          {active ? (
            <>
              {cardLesson && <TodayCard p={p} lesson={cardLesson} onList={() => setListOpen(true)} />}
              <AgendaCard title="Próximos 14 dias" rows={agenda(p, p.today, in14, todayLesson?.id)} empty="Nada marcado nos próximos 14 dias." />
            </>
          ) : (
            <>
              <article className="flex flex-col gap-[18px] rounded-xl bg-[#1F3051] px-6 py-[26px] text-[#E9E4D8] sm:px-7">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#D9B26A]">
                    <span className="h-2 w-2 rounded-full bg-gold" />
                    Turma encerrada
                  </span>
                  <span className="font-mono text-xs text-[#C9CFDA]">
                    {br(selectedCohort.start_date)} a {br(selectedCohort.end_date)}
                  </span>
                </div>
                <span className="text-[24px] font-medium leading-[1.15] tracking-[-0.02em] text-white sm:text-[28px]">
                  Curso concluído · {formandos} {formandos === 1 ? "formando" : "formandos"}
                </span>
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-[#B9C0CE]">Certificados emitidos</span>
                    <span className="text-[30px] font-medium tabular-nums text-white">
                      {issued}
                      <span className="text-base text-[#9FA8BC]"> de {p.students.length}</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-[3px] bg-[#33456D]">
                    <div className="h-1.5 bg-gold" style={{ width: `${p.students.length ? (issued / p.students.length) * 100 : 0}%` }} />
                  </div>
                  <span className="text-[13px] text-[#9FA8BC]">
                    {p.students.length - formandos} não {p.students.length - formandos === 1 ? "concluiu" : "concluíram"}
                  </span>
                </div>
                <Link
                  to="/gestao/certificados"
                  className="flex h-11 items-center justify-center rounded-lg bg-gold text-sm font-semibold text-sidebar transition-colors hover:bg-[#D3A757]"
                >
                  Abrir certificados
                </Link>
                <div className="flex flex-col gap-1 border-t border-[#33456D] pt-3 text-[13px] text-[#B9C0CE]">
                  <span>
                    Aulas realizadas:{" "}
                    <span className="text-white">
                      {d.regular.length} · {d.modules.length} {d.modules.length === 1 ? "módulo" : "módulos"}
                    </span>
                  </span>
                  {p.evaluations && p.evaluations.count > 0 && (
                    <span>
                      Avaliação do curso:{" "}
                      <span className="text-white">
                        {p.evaluations.count} de {p.students.length} responderam
                        {p.evaluations.avg ? ` · nota ${p.evaluations.avg.toFixed(1).replace(".", ",")}` : ""}
                      </span>
                    </span>
                  )}
                </div>
              </article>
              <AgendaCard
                title="Fim do curso"
                rows={agenda(p, new Date(dateOnly(selectedCohort.end_date).getTime() - 21 * 86400000).toLocaleDateString("en-CA"), "9999-12-31").filter((r) => r.key.startsWith("e-"))}
                empty="Nenhum evento de encerramento cadastrado."
              />
            </>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3.5">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Turma em números</span>
            <h2 className="m-0 text-[21px] font-semibold">{active ? "Média da turma no período" : "Resultado final da turma"}</h2>
          </div>
          {profile?.role === "admin" && (
            <Link to="/gestao/analises" className="shrink-0 text-sm font-medium text-primary hover:underline">
              Abrir análises →
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
          <div className="flex flex-col gap-2.5 bg-card px-6 py-[22px]">
            <span className="text-[13.5px] font-semibold text-ink-2">Presença</span>
            <span className="text-[38px] font-medium leading-none tracking-[-0.03em]">
              {Math.round(d.pres)}
              <span className="text-lg text-muted-foreground">%</span>
            </span>
            <span className={cn("font-mono text-[11.5px]", active && d.below ? "text-[#8A3517]" : "text-muted-foreground")}>
              {active ? (d.below ? `${d.below} ${d.below === 1 ? "aluno abaixo" : "alunos abaixo"} de 75%` : "todos acima de 75%") : `média final nas ${d.regular.length} aulas`}
            </span>
          </div>
          <div className="flex flex-col gap-2.5 bg-card px-6 py-[22px]">
            <span className="text-[13.5px] font-semibold text-ink-2">Leituras</span>
            <span className="text-[38px] font-medium leading-none tracking-[-0.03em]">
              {Math.round(d.read)}
              <span className="text-lg text-muted-foreground">%</span>
            </span>
            <span className="font-mono text-[11.5px] text-muted-foreground">{active ? "confirmadas nas aulas já realizadas" : "confirmadas em todas as aulas"}</span>
          </div>
          <div className="flex flex-col gap-2.5 bg-card px-6 py-[22px]">
            <span className="text-[13.5px] font-semibold text-ink-2">TCC</span>
            <span className="text-[38px] font-medium leading-none tracking-[-0.03em]">
              {active ? d.tccSent : d.tccApproved}
              <span className="text-lg text-muted-foreground"> de {p.students.length}</span>
            </span>
            <span className="font-mono text-[11.5px] text-muted-foreground">
              {active
                ? [`enviados`, `${d.tccApproved} aprovados`, d.tccChanges && `${d.tccChanges} com ajustes`, p.tccDeadline && `prazo ${ddmm(new Date(p.tccDeadline))}`].filter(Boolean).join(" · ")
                : [`aprovados`, `${p.students.length - d.tccApproved} sem aprovação`].join(" · ")}
            </span>
          </div>
        </div>
      </section>

      <section id="risco" className="scroll-mt-24 rounded-xl border border-border bg-card px-5 pb-2.5 pt-6 sm:px-7">
        <div className="flex flex-col gap-1.5 pb-3.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">{active ? "Acompanhar de perto" : "Não concluíram"}</span>
          <h2 className="m-0 text-[19px] font-semibold">
            {active
              ? risk.length
                ? "Alunos abaixo de 75% de presença"
                : "Ninguém abaixo de 75% de presença"
              : `${risk.length} ${risk.length === 1 ? "aluno" : "alunos"} sem certificado`}
          </h2>
          <span className="text-[13px] text-muted-foreground">
            {active
              ? "Um contato agora costuma evitar a desistência."
              : "Valores finais da turma. Mínimo para o certificado: 75% em presença, questionários e leituras, 20% nas aulas especiais e TCC aprovado."}
          </span>
        </div>
        {risk.length > 0 && (
          <div className="hidden grid-cols-[minmax(0,1fr)_96px_96px_96px_130px] gap-3 border-b border-border py-2 font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground md:grid">
            <span>Aluno</span>
            <span>Presença</span>
            <span>Quest.</span>
            <span>Leituras</span>
            <span className="text-right">{active ? "" : "TCC"}</span>
          </div>
        )}
        {risk.map((s, i) => {
          const low = (v: number) => (v < MIN_PCT ? "font-semibold text-[#8A3517]" : "");
          const missedTxt = s.missed.length ? `faltou ${s.missed.slice(0, 2).reverse().map((x) => ddmm(dateOnly(x))).join(" e ")}` : "";
          const tccTxt = { none: "Não enviado", pending: "Aguardando", changes_requested: "Com ajustes", approved: "Aprovado", rejected: "Reprovado" }[s.tcc];
          const note = active
            ? missedTxt
            : [s.pres < MIN_PCT && `presença ${pctTxt(s.pres)}`, s.spec < 20 && `aulas especiais ${pctTxt(s.spec)}`, s.quiz < MIN_PCT && `questionários ${pctTxt(s.quiz)}`, s.read < MIN_PCT && `leituras ${pctTxt(s.read)}`, s.tcc !== "approved" && `TCC ${tccTxt.toLowerCase()}`]
                .filter(Boolean)
                .join(" · ");
          const wa = active
            ? waLink(
                s.phone,
                `Oi, ${s.name.split(" ")[0]}! Aqui é ${first ? `${first}, ` : ""}da Formação Teológica. Sentimos sua falta nas últimas aulas. Está tudo bem? Se precisar de algo, conte com a gente.`,
              )
            : null;
          return (
            <div
              key={s.id}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_96px_96px_96px_130px]",
                i > 0 && "border-t border-line-soft",
              )}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1EEE7] text-[11.5px] font-semibold text-ink-2">{initials(s.name)}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{s.name}</span>
                  {note && <span className="truncate text-[12.5px] text-muted-foreground">{note}</span>}
                </span>
              </span>
              <span className={cn("hidden text-sm tabular-nums md:block", low(s.pres))}>{pctTxt(s.pres)}</span>
              <span className={cn("hidden text-sm tabular-nums md:block", low(s.quiz))}>{pctTxt(s.quiz)}</span>
              <span className={cn("hidden text-sm tabular-nums md:block", low(s.read))}>{pctTxt(s.read)}</span>
              <span className="flex justify-end">
                {active ? (
                  wa ? (
                    <a
                      href={wa}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Abre o WhatsApp com ${s.name.split(" ")[0]} e uma mensagem pronta para editar`}
                      className="flex h-9 w-[116px] items-center justify-center gap-1.5 rounded-lg border border-input bg-card text-[12.5px] text-ink-2 hover:bg-secondary"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  ) : (
                    <span title="Telefone não cadastrado no perfil do aluno" className="flex h-9 w-[116px] items-center justify-center rounded-lg border border-dashed border-[#D2CCBE] text-[12.5px] text-muted-foreground">
                      Sem telefone
                    </span>
                  )
                ) : (
                  <span className={cn("text-sm", s.tcc !== "approved" && "font-semibold text-[#8A3517]")}>{tccTxt}</span>
                )}
              </span>
              <span className="col-span-2 flex gap-4 pl-[42px] font-mono text-[11.5px] text-muted-foreground md:hidden">
                <span className={low(s.pres)}>Pres. {pctTxt(s.pres)}</span>
                <span className={low(s.quiz)}>Quest. {pctTxt(s.quiz)}</span>
                <span className={low(s.read)}>Leit. {pctTxt(s.read)}</span>
              </span>
            </div>
          );
        })}
      </section>

      {todayLesson && (
        <PresenceDrawer
          p={p}
          lesson={todayLesson}
          open={listOpen}
          onOpenChange={setListOpen}
          onMarked={(userId) =>
            setData({
              ...p,
              attendance: [...p.attendance, { user_id: userId, lesson_id: todayLesson.id, checked_in_at: new Date().toISOString(), marked_by: profile?.id ?? null }],
            })
          }
        />
      )}
    </PageBody>
  );
}
