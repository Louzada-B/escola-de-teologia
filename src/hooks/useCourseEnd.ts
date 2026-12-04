import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { computeCompletion, latestClosedCohort, type CompletionCohort, type CompletionStats } from "@/lib/completion";

export type Graduation = {
  id: string;
  title: string;
  date: string;
  start: string | null;
  location: string | null;
  description: string | null;
};

export type CourseEnd = {
  cohort: CompletionCohort;
  stats: CompletionStats;
  modules: number;
  lessons: number;
  graduation: Graduation | null;
  certificateIssuedAt: string | null;
  evaluationSent: boolean;
  interested: boolean;
  exitFeedbackSent: boolean;
};

/** Dados das telas de fim de curso (Conclusão e Turma encerrada). */
export function useCourseEnd() {
  const { user } = useAuth();
  const [data, setData] = useState<CourseEnd | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    const cohort = await latestClosedCohort(user.id);
    if (!cohort) {
      setData(null);
      setLoading(false);
      return;
    }
    const [stats, lessonsRes, gradRes, certRes, evalRes, intRes, exitRes] = await Promise.all([
      computeCompletion(user.id, cohort),
      supabase
        .from("lessons")
        .select("module_id, event_type")
        .gte("scheduled_date", cohort.start_date)
        .lte("scheduled_date", cohort.end_date),
      supabase
        .from("calendar_events")
        .select("id, title, event_date, start_time, location, description")
        .eq("event_type", "formatura")
        .eq("cohort_id", cohort.id)
        .order("event_date")
        .limit(1)
        .maybeSingle(),
      supabase.from("issued_certificates").select("issued_at").eq("user_id", user.id).eq("cohort_id", cohort.id).maybeSingle(),
      supabase.from("course_evaluations").select("id").eq("user_id", user.id).eq("cohort_id", cohort.id).maybeSingle(),
      supabase.from("next_cohort_interest").select("user_id").eq("user_id", user.id).maybeSingle(),
      supabase.from("exit_feedback").select("id").eq("user_id", user.id).eq("cohort_id", cohort.id).limit(1),
    ]);
    const lessons = (lessonsRes.data || []).filter((l) => l.event_type !== "aula_especial");
    const g = gradRes.data;
    setData({
      cohort,
      stats,
      modules: new Set(lessons.map((l) => l.module_id).filter(Boolean)).size,
      lessons: lessons.filter((l) => l.event_type === "aula" || !l.event_type).length,
      graduation: g
        ? { id: g.id, title: g.title, date: g.event_date, start: g.start_time, location: g.location, description: g.description }
        : null,
      certificateIssuedAt: certRes.data?.issued_at ?? null,
      evaluationSent: !!evalRes.data,
      interested: !!intRes.data,
      exitFeedbackSent: (exitRes.data || []).length > 0,
    });
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, reload: load, setData };
}
