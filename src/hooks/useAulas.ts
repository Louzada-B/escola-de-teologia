import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { getLocalToday, lessonHasPassed } from "@/lib/cohortDateUtils";

/**
 * Dados da tela Aulas: módulos da turma com as aulas do período, presença,
 * leitura e questionário de cada aula. "Falta" só existe em aula obrigatória
 * que já aconteceu sem registro, a mesma regra dos percentuais do Painel.
 */

export type AulaFile = {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  is_reading: boolean | null;
};

export type AulaKind = "past" | "today" | "future";

export type QuizInfo =
  | { state: "none" }
  | { state: "soon"; opensAt: string | null }
  | { state: "open"; id: string; until: string | null }
  | { state: "done"; id: string }
  | { state: "missed"; id: string };

export type ReadingInfo =
  | { state: "none" }
  | { state: "confirmed" }
  | { state: "open" } // próxima leitura, ainda dá para confirmar
  | { state: "later" } // aula futura, mas não é a próxima
  | { state: "closed" }; // aula começou sem confirmação

export type Aula = {
  id: string;
  title: string;
  description: string | null;
  date: string;
  start: string | null;
  end: string | null;
  professor: string | null;
  special: boolean;
  mandatory: boolean;
  videoUrl: string | null;
  readingTitle: string | null;
  files: AulaFile[];
  moduleId: string;
  moduleIdx: number; // 0-based entre os módulos da turma
  numberInModule: number | null; // só aulas regulares
  regularInModule: number;
  kind: AulaKind;
  passed: boolean;
  present: boolean;
  absent: boolean;
  quiz: QuizInfo;
  reading: ReadingInfo;
  readingConfirmedAt: string | null;
  readingIsNext: boolean; // é a próxima leitura (a única que dá para confirmar ou desmarcar)
};

export type AulaModule = { id: string; name: string; description: string | null; aulas: Aula[]; done: number; total: number };

type LessonRow = {
  id: string;
  title: string;
  description: string | null;
  scheduled_date: string | null;
  start_time: string | null;
  end_time: string | null;
  professor_name: string | null;
  event_type: string | null;
  mandatory_attendance: boolean | null;
  video_url: string | null;
  required_reading: string | null;
  module_id: string | null;
  lesson_files: AulaFile[];
};

type QuizRow = { id: string; lesson_id: string | null; available_from: string | null; available_until: string | null };

export function useAulas() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [modules, setModules] = useState<AulaModule[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    const today = getLocalToday();
    const now = new Date();
    const nowIso = now.toISOString();

    const [modRes, lesRes, attRes, readRes, quizRes, respRes] = await Promise.all([
      supabase.from("modules").select("id, title, description, order_index").order("order_index"),
      supabase
        .from("lessons")
        .select(
          "id, title, description, scheduled_date, start_time, end_time, professor_name, event_type, mandatory_attendance, video_url, required_reading, module_id, lesson_files(id, file_name, file_path, file_size, is_reading)",
        )
        .order("scheduled_date")
        .order("start_time"),
      supabase.from("attendance_records").select("lesson_id").eq("user_id", user.id),
      supabase.from("reading_confirmations").select("lesson_id, confirmed_at").eq("user_id", user.id),
      supabase.from("quizzes").select("id, lesson_id, available_from, available_until"),
      supabase.from("quiz_responses").select("quiz_id").eq("user_id", user.id),
    ]);
    const err = [modRes, lesRes, attRes, readRes, quizRes, respRes].find((r) => r.error)?.error;
    if (err) {
      setError("Não foi possível carregar as aulas. Verifique a conexão e tente de novo.");
      return;
    }

    const inCohort = (d: string | null) =>
      !!d && (!selectedCohort || (d >= selectedCohort.start_date && d <= selectedCohort.end_date));
    const lessons = ((lesRes.data || []) as unknown as LessonRow[]).filter((l) => l.module_id && inCohort(l.scheduled_date));
    const attended = new Set((attRes.data || []).map((r) => r.lesson_id));
    const confirmedAt = new Map((readRes.data || []).map((r) => [r.lesson_id, r.confirmed_at as string | null]));
    const confirmed = new Set(confirmedAt.keys());
    const answered = new Set((respRes.data || []).map((r) => r.quiz_id));
    const quizByLesson = new Map<string, QuizRow>();
    for (const q of (quizRes.data || []) as QuizRow[]) if (q.lesson_id && !quizByLesson.has(q.lesson_id)) quizByLesson.set(q.lesson_id, q);

    const startOf = (l: LessonRow) => new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`);
    const nextReadingId = lessons.find((l) => l.required_reading && startOf(l) > now)?.id;

    const mods = (modRes.data || [])
      .map((m) => ({ ...m, lessons: lessons.filter((l) => l.module_id === m.id) }))
      .filter((m) => m.lessons.length > 0);

    const result: AulaModule[] = mods.map((m, moduleIdx) => {
      const regular = m.lessons.filter((l) => l.event_type !== "aula_especial");
      let n = 0;
      const aulas: Aula[] = m.lessons.map((l) => {
        const special = l.event_type === "aula_especial";
        if (!special) n++;
        const date = l.scheduled_date!;
        const passed = lessonHasPassed(l);
        const kind: AulaKind = date < today ? "past" : date === today ? "today" : "future";
        const present = attended.has(l.id);
        const mandatory = !!l.mandatory_attendance;

        const q = quizByLesson.get(l.id);
        let quiz: QuizInfo = { state: "none" };
        if (q) {
          if (answered.has(q.id)) quiz = { state: "done", id: q.id };
          else if (q.available_from && q.available_from > nowIso) quiz = { state: "soon", opensAt: q.available_from };
          else if (q.available_until && q.available_until < nowIso) quiz = { state: "missed", id: q.id };
          else quiz = { state: "open", id: q.id, until: q.available_until };
        }

        let reading: ReadingInfo = { state: "none" };
        if (l.required_reading) {
          if (confirmed.has(l.id)) reading = { state: "confirmed" };
          else if (startOf(l) <= now) reading = { state: "closed" };
          else reading = { state: l.id === nextReadingId ? "open" : "later" };
        }

        return {
          id: l.id,
          title: l.title,
          description: l.description,
          date,
          start: l.start_time,
          end: l.end_time,
          professor: l.professor_name,
          special,
          mandatory,
          videoUrl: l.video_url,
          readingTitle: l.required_reading,
          // Texto da leitura primeiro; o resto em ordem alfabética, como na tela antiga.
          files: [...(l.lesson_files || [])].sort(
            (a, b) => Number(!!b.is_reading) - Number(!!a.is_reading) || a.file_name.localeCompare(b.file_name),
          ),
          moduleId: m.id,
          moduleIdx,
          numberInModule: special ? null : n,
          regularInModule: regular.length,
          kind,
          passed,
          present,
          absent: passed && mandatory && !present,
          quiz,
          reading,
          readingConfirmedAt: confirmedAt.get(l.id) ?? null,
          readingIsNext: l.id === nextReadingId,
        };
      });
      return {
        id: m.id,
        name: m.title,
        description: m.description,
        aulas,
        done: aulas.filter((a) => !a.special && a.passed).length,
        total: regular.length,
      };
    });

    setModules(result);
  }, [user, selectedCohort]);

  useEffect(() => {
    void load();
  }, [load]);

  return { modules, error, reload: load, setModules };
}
