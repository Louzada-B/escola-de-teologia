import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { getLocalToday, isDateWithinCohortPeriod, lessonHasPassed } from "@/lib/cohortDateUtils";
import { isPresenceOpen, presenceWindow } from "@/hooks/usePresenceCheckIn";

/**
 * Dados do Painel do aluno. As regras de cálculo dos percentuais são as mesmas
 * do Painel antigo (só mudou a apresentação):
 * - Presença: aulas obrigatórias do tipo, já realizadas no período da turma; a de
 *   hoje só entra quando o aluno registra. Sem aula resolvida ainda = 100%.
 * - Questionários: só os que contam para a conclusão e cujo prazo já venceu.
 * - Leituras: só aulas cujo início já passou.
 */

export type Lesson = {
  id: string;
  title: string;
  scheduled_date: string | null;
  start_time: string | null;
  end_time: string | null;
  event_type: string | null;
  mandatory_attendance: boolean | null;
  required_reading: string | null;
  professor_name: string | null;
  module_id: string | null;
  modules: { title: string; order_index: number | null } | null;
};

export type Metric = {
  id: "aula" | "especial" | "quiz" | "leitura";
  label: string;
  perc: number | null; // null = ainda sem nada para contar
  qty: string;
  help: string;
  tone: "navy" | "gold";
};

export type ModuleProgress = { id: string; n: string; name: string; done: number; total: number; current: boolean };

export type AgendaItem = {
  key: string;
  date: string;
  title: string;
  time: string | null;
  kind: "Aula" | "Aula especial" | "Evento";
  lessonId?: string;
};

export type TccState =
  | { kind: "hidden" }
  | { kind: "fechado"; opensAt: string; deadline: string | null }
  | { kind: "aberto"; deadline: string | null }
  | { kind: "encerrado" }
  | { kind: "aguardando" }
  | { kind: "ajustes"; feedback: string | null }
  | { kind: "aprovado" };

export type PainelData = {
  todayLesson: Lesson | null; // aula de hoje com registro de presença ainda possível ou já feito
  presenceDone: boolean;
  presenceOpenNow: boolean;
  readingLesson: Lesson | null; // próxima aula com leitura obrigatória (ainda não começou)
  readingConfirmed: boolean;
  openQuizzes: { id: string; title: string; until: string | null }[];
  /** Questionários abertos agora (dentro do prazo) que o aluno já respondeu. */
  openAnsweredCount: number;
  missedQuizzes: { id: string; title: string; until: string }[];
  nextLesson: Lesson | null;
  metrics: Metric[];
  modules: ModuleProgress[];
  lessonsDone: number;
  lessonsTotal: number;
  agenda: AgendaItem[];
  tcc: TccState;
};

type QuizRow = {
  id: string;
  title: string | null;
  available_from: string | null;
  available_until: string | null;
  counts_for_completion: boolean | null;
  lessons: { scheduled_date: string | null } | null;
};
type EventRow = { id: string; title: string; event_date: string; start_time: string | null; cohort_id: string | null; lesson_id: string | null };

const cleanQuizTitle = (t: string | null) => String(t || "Questionário").replace(/^Questionário\s*[-–—:]\s*/i, "");
const startOf = (l: Pick<Lesson, "scheduled_date" | "start_time">) => new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`);

export function useStudentPainel() {
  const { user, profile } = useAuth();
  const { selectedCohort, effectiveCutoffDate } = useCohort();
  const [data, setData] = useState<PainelData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    const today = getLocalToday();
    const now = new Date();
    const nowIso = now.toISOString();
    const cStart = selectedCohort?.start_date;
    const cEnd = selectedCohort?.end_date;
    const inCohort = (d: string | null | undefined) => !!d && (!cStart || d >= cStart) && (!cEnd || d <= cEnd);
    const in14 = new Date(now.getTime() + 14 * 86400000).toLocaleDateString("en-CA");

    const [lessonsRes, attRes, quizRes, respRes, readRes, eventsRes, tccSetRes, tccSubRes] = await Promise.all([
      supabase
        .from("lessons")
        .select("id, title, scheduled_date, start_time, end_time, event_type, mandatory_attendance, required_reading, professor_name, module_id, modules(title, order_index)")
        .order("scheduled_date")
        .order("start_time"),
      supabase.from("attendance_records").select("lesson_id").eq("user_id", user.id),
      supabase.from("quizzes").select("id, title, available_from, available_until, counts_for_completion, lessons(scheduled_date)"),
      supabase.from("quiz_responses").select("quiz_id").eq("user_id", user.id),
      supabase.from("reading_confirmations").select("lesson_id").eq("user_id", user.id),
      supabase
        .from("calendar_events")
        .select("id, title, event_date, event_type, start_time, cohort_id, lesson_id")
        .gte("event_date", today)
        .lte("event_date", in14),
      selectedCohort
        ? supabase.from("tcc_settings").select("accept_from, deadline").eq("cohort_id", selectedCohort.id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      selectedCohort
        ? supabase.from("tcc_submissions").select("status, feedback").eq("user_id", user.id).eq("cohort_id", selectedCohort.id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const firstError = [lessonsRes, attRes, quizRes, respRes, readRes].find((r) => r.error)?.error;
    if (firstError) {
      setError("Não foi possível carregar o painel. Verifique a conexão e tente de novo.");
      return;
    }

    const lessons = ((lessonsRes.data || []) as unknown as Lesson[]).filter((l) => inCohort(l.scheduled_date));
    const checked = new Set((attRes.data || []).map((r) => r.lesson_id));
    const confirmed = new Set((readRes.data || []).map((r) => r.lesson_id));
    const answered = new Set((respRes.data || []).map((r) => r.quiz_id));

    // ── Presença de hoje
    const todays = lessons.filter((l) => l.scheduled_date === today);
    // Prioridade: uma aula de hoje ainda sem registro e com a janela não encerrada;
    // senão, a aula de hoje já registrada (para mostrar "Registrada").
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const todayLesson =
      todays.find((l) => {
        if (checked.has(l.id)) return false;
        const w = presenceWindow(l);
        return !w || nowMins <= w.close;
      }) ||
      todays.find((l) => checked.has(l.id)) ||
      null;

    // ── Indicadores de presença
    const presenceMetric = (type: string, label: string, noun: [string, string]): Metric => {
      const relevant = lessons.filter(
        (l) => l.event_type === type && l.mandatory_attendance && isDateWithinCohortPeriod(l.scheduled_date, cStart, effectiveCutoffDate),
      );
      // Mesma regra da gestão: a aula de hoje conta quando o aluno registra ou quando
      // termina o horário dela (aí, sem registro, vira falta).
      const nowHm = now.toTimeString().slice(0, 5);
      const endedToday = (l: Lesson) => (l.end_time || "23:59").slice(0, 5) <= nowHm;
      const resolved = relevant.filter((l) => l.scheduled_date !== today || checked.has(l.id) || endedToday(l));
      const present = resolved.filter((l) => checked.has(l.id)).length;
      return {
        id: type === "aula" ? "aula" : "especial",
        label,
        // Sem nenhuma aula contada ainda, não há percentual (antes mostrava 100% de 0).
        perc: resolved.length ? Math.round((present / resolved.length) * 100) : null,
        qty: resolved.length === 0 ? `Nenhuma ${noun[0]} realizada ainda` : `${present} de ${resolved.length} ${resolved.length === 1 ? noun[0] : noun[1]}`,
        help:
          type === "aula"
            ? "Aulas obrigatórias em que você registrou presença, sobre o total de aulas já realizadas no período. A aula de hoje entra na conta assim que você registra a presença ou quando termina o horário dela. Para o certificado, o mínimo é 75%."
            : "Aulas especiais obrigatórias com presença registrada, sobre as aulas especiais já realizadas no período. Para o certificado, o mínimo é 20%.",
        tone: "navy",
      };
    };

    // ── Questionários
    const quizzes = ((quizRes.data || []) as unknown as QuizRow[]).filter((q) => {
      if (!cStart || !cEnd) return true;
      const lessonDate = q.lessons?.scheduled_date;
      if (lessonDate) return lessonDate >= cStart && lessonDate <= cEnd;
      const qDate = q.available_from ? q.available_from.split("T")[0] : null;
      return !qDate || (qDate >= cStart && qDate <= cEnd);
    });
    const opened = quizzes.filter((q) => (!q.available_from || q.available_from <= nowIso) && q.counts_for_completion !== false);
    const due = opened.filter((q) => q.available_until && q.available_until < nowIso);
    const dueAnswered = due.filter((q) => answered.has(q.id)).length;
    const openQuizzes = opened
      .filter((q) => !answered.has(q.id) && !(q.available_until && q.available_until < nowIso))
      .sort((a, b) => ((a.available_until || "9") < (b.available_until || "9") ? -1 : 1))
      .map((q) => ({ id: q.id, title: cleanQuizTitle(q.title), until: q.available_until }));
    const openAnsweredCount = opened.filter((q) => answered.has(q.id) && !(q.available_until && q.available_until < nowIso)).length;
    const missedSince = new Date(now.getTime() - 14 * 86400000).toISOString();
    const missedQuizzes = due
      .filter((q) => !answered.has(q.id) && q.available_until! >= missedSince)
      .sort((a, b) => (a.available_until < b.available_until ? 1 : -1))
      .map((q) => ({ id: q.id, title: cleanQuizTitle(q.title), until: q.available_until! }));

    // ── Leituras
    const readingLessons = lessons.filter((l) => l.required_reading && l.scheduled_date);
    const readingPast = readingLessons.filter((l) => startOf(l) <= now);
    const readingDone = readingPast.filter((l) => confirmed.has(l.id)).length;
    const readingLesson = readingLessons.find((l) => startOf(l) > now) || null;

    const metrics: Metric[] = [
      presenceMetric("aula", "Presença nas aulas", ["aula obrigatória", "aulas obrigatórias"]),
      presenceMetric("aula_especial", "Aulas especiais", ["aula especial", "aulas especiais"]),
      {
        id: "quiz",
        label: "Questionários",
        perc: due.length ? Math.round((dueAnswered / due.length) * 100) : null,
        qty: due.length ? `${dueAnswered} de ${due.length} com prazo vencido` : "Nenhum prazo vencido ainda",
        help: "Questionários respondidos sobre os que já venceram o prazo. Os que ainda estão abertos só entram na conta depois que o prazo passar.",
        tone: "gold",
      },
      {
        id: "leitura",
        label: "Leituras",
        perc: readingPast.length ? Math.round((readingDone / readingPast.length) * 100) : null,
        qty: readingPast.length ? `${readingDone} de ${readingPast.length} confirmadas` : "Nenhuma leitura com prazo vencido",
        help: "Leituras confirmadas sobre as aulas que já começaram. Confirmar adiantado só conta depois que a aula acontecer.",
        tone: "gold",
      },
    ];

    // ── Próxima aula (depois de hoje)
    const nextLesson = lessons.find((l) => l.scheduled_date! > today && l.event_type !== "evento") || null;

    // ── Percurso por módulo (aulas regulares do período da turma)
    const regular = lessons.filter((l) => l.module_id && l.event_type !== "aula_especial");
    const byModule = new Map<string, { name: string; order: number; done: number; total: number }>();
    for (const l of regular) {
      const m = byModule.get(l.module_id!) || { name: l.modules?.title || "Módulo", order: l.modules?.order_index ?? 999, done: 0, total: 0 };
      m.total += 1;
      if (lessonHasPassed(l)) m.done += 1;
      byModule.set(l.module_id!, m);
    }
    const ordered = [...byModule.entries()].sort((a, b) => a[1].order - b[1].order);
    const currentId = (todays[0]?.module_id && byModule.has(todays[0].module_id) ? todays[0].module_id : null) ||
      regular.find((l) => !lessonHasPassed(l))?.module_id ||
      ordered[ordered.length - 1]?.[0];
    const modules: ModuleProgress[] = ordered.map(([id, m], i) => ({
      id,
      n: `M${i + 1}`,
      name: m.name,
      done: m.done,
      total: m.total,
      current: id === currentId,
    }));

    // ── Agenda dos próximos 14 dias: aulas + eventos avulsos
    const agenda: AgendaItem[] = [
      ...lessons
        .filter((l) => l.scheduled_date! >= today && l.scheduled_date! <= in14)
        .map((l) => ({
          key: `l:${l.id}`,
          date: l.scheduled_date!,
          title: l.title,
          time: l.start_time,
          kind: (l.event_type === "aula_especial" ? "Aula especial" : "Aula") as AgendaItem["kind"],
          lessonId: l.id,
        })),
      ...((eventsRes.data || []) as EventRow[])
        .filter((e) => !e.lesson_id && (!e.cohort_id || e.cohort_id === selectedCohort?.id) && inCohort(e.event_date))
        .map((e) => ({ key: `e:${e.id}`, date: e.event_date, title: e.title, time: e.start_time, kind: "Evento" as const })),
    ].sort((a, b) => (a.date + (a.time || "") < b.date + (b.time || "") ? -1 : 1));

    // ── TCC
    let tcc: TccState = { kind: "hidden" };
    const set = tccSetRes.data as { accept_from: string | null; deadline: string | null } | null;
    if (profile?.role === "aluno" && selectedCohort && set?.accept_from) {
      const sub = tccSubRes.data as { status: string; feedback: string | null } | null;
      if (sub?.status === "approved") tcc = { kind: "aprovado" };
      else if (sub?.status === "rejected" || sub?.status === "changes_requested") tcc = { kind: "ajustes", feedback: sub.feedback };
      else if (sub) tcc = { kind: "aguardando" };
      else if (new Date(set.accept_from) > now) tcc = { kind: "fechado", opensAt: set.accept_from, deadline: set.deadline };
      else if (set.deadline && new Date(set.deadline) < now) tcc = { kind: "encerrado" };
      else tcc = { kind: "aberto", deadline: set.deadline };
    }

    setData({
      todayLesson,
      presenceDone: !!todayLesson && checked.has(todayLesson.id),
      presenceOpenNow: !!todayLesson && isPresenceOpen(todayLesson, now),
      readingLesson,
      readingConfirmed: !!readingLesson && confirmed.has(readingLesson.id),
      openQuizzes,
      openAnsweredCount,
      missedQuizzes,
      nextLesson,
      metrics,
      modules,
      lessonsDone: modules.reduce((s, m) => s + m.done, 0),
      lessonsTotal: modules.reduce((s, m) => s + m.total, 0),
      agenda,
      tcc,
    });
  }, [user, profile?.role, selectedCohort, effectiveCutoffDate]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, reload: load, setData };
}
