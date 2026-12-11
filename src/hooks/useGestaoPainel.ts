import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCohort } from "@/contexts/CohortContext";
import { MIN_PCT, MIN_SPECIAL } from "@/lib/completion";
import { fetchAll } from "@/lib/fetchAll";

/**
 * Dados do Painel da turma (gestão). Mesmas regras de conclusão do aluno
 * (src/lib/completion), calculadas de uma vez para a turma inteira.
 */

export type PLesson = {
  id: string;
  title: string;
  scheduled_date: string;
  start_time: string | null;
  end_time: string | null;
  event_type: string;
  mandatory_attendance: boolean;
  required_reading: string | null;
  module_id: string | null;
  professor_name: string | null;
};
export type PQuiz = { id: string; title: string; lesson_id: string | null; available_from: string | null; available_until: string | null; counts_for_completion: boolean };
export type PStudent = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  pres: number;
  /** Presença nas aulas especiais obrigatórias (mínimo de 20%). */
  spec: number;
  quiz: number;
  read: number;
  missed: string[]; // datas (aaaa-mm-dd) das aulas regulares que faltou, mais recentes primeiro
  tcc: "none" | "pending" | "changes_requested" | "approved" | "rejected";
  eligible: boolean;
};
export type PAttendance = { user_id: string; lesson_id: string; checked_in_at: string; marked_by: string | null };
export type PEvent = { id: string; title: string; event_date: string; start_time: string | null; event_type: string; location: string | null };

export type Painel = {
  today: string;
  students: PStudent[];
  lessons: PLesson[];
  quizzes: PQuiz[];
  readingFiles: Set<string>; // aulas com o texto da leitura marcado
  attendance: PAttendance[];
  readConfirms: { user_id: string; lesson_id: string; confirmed_by_professor?: boolean }[];
  quizResponses: { user_id: string; quiz_id: string; score: number | null }[];
  questionCount: Map<string, number>;
  tcc: { user_id: string; status: string; created_at: string; updated_at: string }[];
  tccDeadline: string | null;
  events: PEvent[];
  /** A turma tem formatura cadastrada (em qualquer data). */
  hasFormatura: boolean;
  evaluations: { count: number; avg: number | null } | null;
};

const localToday = () => new Date().toLocaleDateString("en-CA");

export function lessonInCohortQuiz(q: PQuiz, lessonDate: Map<string, string>, start: string, end: string) {
  const d = (q.lesson_id && lessonDate.get(q.lesson_id)) || (q.available_from ? q.available_from.slice(0, 10) : null);
  return !!d && d >= start && d <= end;
}

export function useGestaoPainel() {
  const { selectedCohort, selectedCohortStudentIds } = useCohort();
  const [data, setData] = useState<Painel | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!selectedCohort) {
      setLoading(false);
      return;
    }
    const c = selectedCohort;
    const ids = selectedCohortStudentIds;
    const today = localToday();
    const in14 = new Date(Date.now() + 14 * 86400000).toLocaleDateString("en-CA");

    const [profRes, lesRes, quizRes, tccRes, setRes, evRes, evalRes, gradRes] = await Promise.all([
      ids.length ? supabase.from("profiles").select("id, full_name, email, phone, role").in("id", ids) : Promise.resolve({ data: [] }),
      supabase
        .from("lessons")
        .select("id, title, scheduled_date, start_time, end_time, event_type, mandatory_attendance, required_reading, module_id, professor_name")
        .gte("scheduled_date", c.start_date)
        .lte("scheduled_date", c.end_date)
        .order("scheduled_date"),
      supabase.from("quizzes").select("id, title, lesson_id, available_from, available_until, counts_for_completion"),
      supabase.from("tcc_submissions").select("user_id, status, created_at, updated_at").eq("cohort_id", c.id),
      supabase.from("tcc_settings").select("deadline").eq("cohort_id", c.id).maybeSingle(),
      supabase
        .from("calendar_events")
        .select("id, title, event_date, start_time, event_type, location, cohort_id, lesson_id")
        .is("lesson_id", null)
        .or(`cohort_id.eq.${c.id},cohort_id.is.null`)
        .gte("event_date", c.is_active ? today : c.start_date)
        .lte("event_date", c.is_active ? in14 : "9999-12-31")
        .order("event_date"),
      supabase.from("course_evaluations").select("overall_rating").eq("cohort_id", c.id),
      supabase.from("calendar_events").select("id", { count: "exact", head: true }).eq("cohort_id", c.id).eq("event_type", "formatura"),
    ]);

    const lessons = (lesRes.data || []) as PLesson[];
    const lessonDate = new Map(lessons.map((l) => [l.id, l.scheduled_date]));
    const quizzes = ((quizRes.data || []) as PQuiz[]).filter((q) => lessonInCohortQuiz(q, lessonDate, c.start_date, c.end_date));
    const lessonIds = lessons.map((l) => l.id);
    const readingIds = lessons.filter((l) => l.required_reading).map((l) => l.id);

    const [attRes, readRes, respRes, filesRes, qqRes] = await Promise.all([
      lessonIds.length && ids.length
        ? fetchAll(() => supabase.from("attendance_records").select("user_id, lesson_id, checked_in_at, marked_by").in("lesson_id", lessonIds).in("user_id", ids).order("id"))
        : Promise.resolve({ data: [] }),
      readingIds.length && ids.length
        ? fetchAll(() => supabase.from("reading_confirmations").select("user_id, lesson_id, confirmed_by_professor").in("lesson_id", readingIds).in("user_id", ids).order("id"))
        : Promise.resolve({ data: [] }),
      quizzes.length && ids.length
        ? fetchAll(() => supabase.from("quiz_responses").select("user_id, quiz_id, score").in("quiz_id", quizzes.map((q) => q.id)).in("user_id", ids).order("id"))
        : Promise.resolve({ data: [] }),
      readingIds.length ? supabase.from("lesson_files").select("lesson_id").eq("is_reading", true).in("lesson_id", readingIds) : Promise.resolve({ data: [] }),
      // Só a gestão lê as perguntas; serve para o acerto médio de cada questionário.
      quizzes.length ? fetchAll(() => supabase.from("quiz_questions").select("quiz_id").in("quiz_id", quizzes.map((q) => q.id)).order("id")) : Promise.resolve({ data: [] }),
    ]);

    const attendance = (attRes.data || []) as PAttendance[];
    const readConfirms = (readRes.data || []) as { user_id: string; lesson_id: string; confirmed_by_professor?: boolean }[];
    const quizResponses = (respRes.data || []) as { user_id: string; quiz_id: string; score: number | null }[];
    const questionCount = new Map<string, number>();
    ((qqRes.data || []) as { quiz_id: string }[]).forEach((r) => questionCount.set(r.quiz_id, (questionCount.get(r.quiz_id) ?? 0) + 1));
    const tcc = (tccRes.data || []) as Painel["tcc"];

    // Denominadores: só o que já passou (igual ao aluno).
    const now = new Date();
    const nowIso = now.toISOString();
    // A aula de hoje só conta depois que termina (antes disso ninguém "faltou").
    const nowHm = now.toTimeString().slice(0, 5);
    const ended = (l: PLesson) => l.scheduled_date < today || (l.scheduled_date === today && (l.end_time || "23:59").slice(0, 5) <= nowHm);
    const regularPast = lessons.filter((l) => l.event_type === "aula" && l.mandatory_attendance && ended(l));
    const specialPast = lessons.filter((l) => l.event_type === "aula_especial" && l.mandatory_attendance && ended(l));
    const quizPast = quizzes.filter((q) => q.counts_for_completion !== false && q.available_until && q.available_until < nowIso);
    const readPast = lessons.filter((l) => l.required_reading && new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`) <= now);

    const attBy = new Map<string, Set<string>>();
    attendance.forEach((a) => (attBy.get(a.user_id) ?? attBy.set(a.user_id, new Set()).get(a.user_id)!).add(a.lesson_id));
    const readBy = new Map<string, Set<string>>();
    readConfirms.forEach((r) => (readBy.get(r.user_id) ?? readBy.set(r.user_id, new Set()).get(r.user_id)!).add(r.lesson_id));
    const respBy = new Map<string, Set<string>>();
    quizResponses.forEach((r) => (respBy.get(r.user_id) ?? respBy.set(r.user_id, new Set()).get(r.user_id)!).add(r.quiz_id));
    const tccBy = new Map(tcc.map((t) => [t.user_id, t.status]));
    const pct = (n: number, d: number) => (d ? (n / d) * 100 : 100);

    const students: PStudent[] = ((profRes.data || []) as { id: string; full_name: string | null; email: string | null; phone: string | null; role: string }[])
      .filter((p) => p.role === "aluno")
      .map((p) => {
        const att = attBy.get(p.id) ?? new Set<string>();
        const rd = readBy.get(p.id) ?? new Set<string>();
        const rs = respBy.get(p.id) ?? new Set<string>();
        const pres = pct(regularPast.filter((l) => att.has(l.id)).length, regularPast.length);
        const spec = pct(specialPast.filter((l) => att.has(l.id)).length, specialPast.length);
        const quiz = pct(quizPast.filter((q) => rs.has(q.id)).length, quizPast.length);
        const read = pct(readPast.filter((l) => rd.has(l.id)).length, readPast.length);
        const tccStatus = (tccBy.get(p.id) as PStudent["tcc"]) || "none";
        return {
          id: p.id,
          name: p.full_name || "Sem nome",
          email: p.email,
          phone: p.phone,
          pres,
          spec,
          quiz,
          read,
          missed: regularPast.filter((l) => !att.has(l.id)).map((l) => l.scheduled_date).reverse(),
          tcc: tccStatus,
          eligible: pres >= MIN_PCT && spec >= MIN_SPECIAL && quiz >= MIN_PCT && read >= MIN_PCT && tccStatus === "approved",
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

    const ratings = ((evalRes.data || []) as { overall_rating: number }[]).map((r) => r.overall_rating);
    setData({
      today,
      students,
      lessons,
      quizzes,
      readingFiles: new Set(((filesRes.data || []) as { lesson_id: string }[]).map((f) => f.lesson_id)),
      attendance,
      readConfirms,
      quizResponses,
      questionCount,
      tcc,
      tccDeadline: (setRes.data as { deadline: string | null } | null)?.deadline ?? null,
      events: ((evRes.data || []) as (PEvent & { cohort_id: string | null })[]).filter((e) => !e.cohort_id || e.cohort_id === c.id),
      hasFormatura: (gradRes.count ?? 0) > 0,
      evaluations: evalRes.error ? null : { count: ratings.length, avg: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null },
    });
    setLoading(false);
  }, [selectedCohort, selectedCohortStudentIds]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  return { data, loading, reload: load, setData };
}
