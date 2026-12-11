import { supabase } from "@/integrations/supabase/client";

/**
 * Critérios de conclusão de uma turma encerrada. Mesma conta do Painel e da
 * gestão: só entra no denominador o que já passou do prazo, e só o que é da
 * turma (pela data da aula, ou da abertura do questionário sem aula).
 */
export type CompletionCohort = { id: string; name: string; start_date: string; end_date: string };

export type CompletionStats = {
  attendance: number;
  /** Presença nas aulas especiais obrigatórias (mínimo de 20%, regra da emissão de certificados). */
  special: number;
  specialTotal: number;
  quizzes: number;
  readings: number;
  tccApprovedAt: string | null;
  eligible: boolean;
};

export const MIN_PCT = 75;
export const MIN_SPECIAL = 20;

export async function computeCompletion(userId: string, cohort: CompletionCohort): Promise<CompletionStats> {
  const todayStr = new Date().toLocaleDateString("en-CA");
  const nowIso = new Date().toISOString();

  const [lessonsRes, attRes, quizRes, respRes, readLessonsRes, tccRes] = await Promise.all([
    supabase
      .from("lessons")
      .select("id, event_type, scheduled_date")
      .gte("scheduled_date", cohort.start_date)
      .lte("scheduled_date", cohort.end_date)
      .eq("mandatory_attendance", true),
    supabase.from("attendance_records").select("lesson_id").eq("user_id", userId),
    supabase
      .from("quizzes")
      .select("id, counts_for_completion, available_from, lessons(scheduled_date)")
      .lt("available_until", nowIso)
      .not("available_until", "is", null),
    supabase.from("quiz_responses").select("quiz_id").eq("user_id", userId),
    supabase
      .from("lessons")
      .select("id, scheduled_date, start_time")
      .gte("scheduled_date", cohort.start_date)
      .lte("scheduled_date", cohort.end_date)
      .not("required_reading", "is", null),
    supabase
      .from("tcc_submissions")
      .select("status, reviewed_at")
      .eq("user_id", userId)
      .eq("cohort_id", cohort.id)
      .eq("status", "approved")
      .maybeSingle(),
  ]);

  // Presença: aulas regulares obrigatórias já realizadas.
  const regular = (lessonsRes.data || []).filter((l) => l.event_type === "aula" && (l.scheduled_date || "") <= todayStr);
  const attIds = new Set((attRes.data || []).map((a) => a.lesson_id));
  const attendance = regular.length ? (regular.filter((l) => attIds.has(l.id)).length / regular.length) * 100 : 100;
  const specialPast = (lessonsRes.data || []).filter((l) => l.event_type === "aula_especial" && (l.scheduled_date || "") <= todayStr);
  const special = specialPast.length ? (specialPast.filter((l) => attIds.has(l.id)).length / specialPast.length) * 100 : 100;

  // Questionários vencidos da turma que contam para a conclusão.
  type Q = { id: string; counts_for_completion: boolean | null; available_from: string | null; lessons: { scheduled_date: string | null } | null };
  const inCohort = (q: Q) => {
    const d = q.lessons?.scheduled_date ?? (q.available_from ? String(q.available_from).slice(0, 10) : null);
    return !!d && d >= cohort.start_date && d <= cohort.end_date;
  };
  const counting = ((quizRes.data || []) as unknown as Q[]).filter((q) => q.counts_for_completion !== false && inCohort(q));
  const countingIds = new Set(counting.map((q) => q.id));
  const answered = new Set((respRes.data || []).map((r) => r.quiz_id).filter((id) => countingIds.has(id)));
  const quizzes = counting.length ? (answered.size / counting.length) * 100 : 100;

  // Leituras obrigatórias cujo prazo (início da aula) já passou.
  const now = new Date();
  const pastReading = (readLessonsRes.data || []).filter(
    (l) => !!l.scheduled_date && new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`) <= now,
  );
  let readings = 100;
  if (pastReading.length) {
    const { data: confs } = await supabase
      .from("reading_confirmations")
      .select("lesson_id")
      .eq("user_id", userId)
      .in("lesson_id", pastReading.map((l) => l.id));
    readings = ((confs || []).length / pastReading.length) * 100;
  }

  const tccApprovedAt = tccRes.data ? tccRes.data.reviewed_at || cohort.end_date : null;
  return {
    attendance,
    special,
    specialTotal: specialPast.length,
    quizzes,
    readings,
    tccApprovedAt,
    eligible: attendance >= MIN_PCT && special >= MIN_SPECIAL && quizzes >= MIN_PCT && readings >= MIN_PCT && !!tccApprovedAt,
  };
}

/** Turma encerrada mais recente do aluno (a de data final mais nova). */
export async function latestClosedCohort(userId: string): Promise<CompletionCohort | null> {
  const { data } = await supabase
    .from("cohort_students")
    .select("cohorts!inner(id, name, start_date, end_date, is_active)")
    .eq("user_id", userId)
    .eq("cohorts.is_active", false);
  const list = ((data || []) as unknown as { cohorts: CompletionCohort }[]).map((r) => r.cohorts);
  list.sort((a, b) => (a.end_date < b.end_date ? 1 : -1));
  return list[0] ?? null;
}
