import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import type { Json } from "@/integrations/supabase/types";

/**
 * Lista de questionários do aluno. Perguntas e gabarito NÃO vêm daqui: o aluno
 * não lê quiz_questions (Lote E). O conteúdo de um questionário vem de
 * student_quiz(), que só traz gabarito depois do envio.
 */

export type QuizStatus = "open" | "answered" | "closed" | "pending";
export type QuestionType = "objetiva" | "verdadeiro_falso" | "ligar_colunas" | "dissertativa";

/** Resposta no formato gravado em quiz_responses.answers (a gestão lê esse formato). */
export type Answer = string | Record<string, string>;
export type Answers = Record<string, Answer>;

export type QuizItem = {
  id: string;
  title: string;
  lessonId: string | null;
  lessonTitle: string | null;
  lessonDate: string | null;
  moduleId: string | null;
  moduleName: string | null;
  moduleN: number | null;
  from: string | null;
  until: string | null;
  required: boolean;
  status: QuizStatus;
  submittedAt: string | null;
  total: number;
  types: Partial<Record<QuestionType, number>>;
  draft: Answers | null;
};

export type Question = {
  id: string;
  question: string;
  type: QuestionType;
  options: string[]; // objetiva: alternativas; V/F: frases
  lefts: string[]; // ligar colunas (coluna da esquerda)
  rights: string[]; // ligar colunas (coluna da direita, embaralhada)
  // Só depois do envio:
  correctOption: number | null;
  expected: string | null;
  pairs: { left: string; right: string }[];
  complement: string | null;
};

export type QuizContent = {
  answered: boolean;
  questions: Question[];
  answers: Answers;
  submittedAt: string | null;
};

type QuizRow = {
  id: string;
  title: string;
  lesson_id: string | null;
  available_from: string | null;
  available_until: string | null;
  counts_for_completion: boolean | null;
  created_at: string;
  lessons: { scheduled_date: string | null; title: string; module_id: string | null; modules: { title: string; order_index: number | null } | null } | null;
};

export const cleanQuizTitle = (t: string | null | undefined) =>
  String(t || "Questionário").replace(/^Questionário\s*[-–—:]\s*/i, "");

export function useQuestionarios() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [items, setItems] = useState<QuizItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    const now = new Date().toISOString();
    const [quizRes, respRes, draftRes, sumRes, lesRes] = await Promise.all([
      supabase
        .from("quizzes")
        .select(
          "id, title, lesson_id, available_from, available_until, counts_for_completion, created_at, lessons(scheduled_date, title, module_id, modules(title, order_index))",
        ),
      supabase.from("quiz_responses").select("quiz_id, submitted_at").eq("user_id", user.id),
      supabase.from("quiz_drafts").select("quiz_id, answers").eq("user_id", user.id),
      supabase.rpc("student_quiz_summaries"),
      supabase.from("lessons").select("module_id, scheduled_date, modules(order_index)"),
    ]);
    const err = [quizRes, respRes, draftRes, sumRes, lesRes].find((r) => r.error)?.error;
    if (err) {
      setError("Não foi possível carregar os questionários. Verifique a conexão e tente de novo.");
      return;
    }

    const c = selectedCohort;
    const inCohort = (d: string | null | undefined) => !c || (!!d && d >= c.start_date && d <= c.end_date);

    // Mesma numeração de módulos da tela Aulas: posição, por order_index, entre os módulos com aula no período da turma.
    const modIdx = new Map<string, number>();
    const modOfCohort = new Map<string, number>();
    for (const l of (lesRes.data || []) as unknown as { module_id: string | null; scheduled_date: string | null; modules: { order_index: number | null } | null }[]) {
      if (l.module_id && inCohort(l.scheduled_date)) modOfCohort.set(l.module_id, l.modules?.order_index ?? 999);
    }
    [...modOfCohort.entries()].sort((a, b) => a[1] - b[1]).forEach(([id], i) => modIdx.set(id, i + 1));

    const submitted = new Map((respRes.data || []).map((r) => [r.quiz_id, r.submitted_at as string | null]));
    const drafts = new Map((draftRes.data || []).map((d) => [d.quiz_id, (d.answers || {}) as Answers]));
    const sums = new Map((sumRes.data || []).map((s) => [s.quiz_id, s]));

    const rows = ((quizRes.data || []) as unknown as QuizRow[]).filter((q) => {
      const ld = q.lessons?.scheduled_date;
      if (ld) return inCohort(ld);
      const qd = (q.available_from || q.created_at || "").slice(0, 10);
      return inCohort(qd);
    });

    const list: QuizItem[] = rows.map((q) => {
      const sum = sums.get(q.id);
      const status: QuizStatus = submitted.has(q.id)
        ? "answered"
        : q.available_from && q.available_from > now
          ? "pending"
          : q.available_until && q.available_until < now
            ? "closed"
            : "open";
      return {
        id: q.id,
        title: cleanQuizTitle(q.title),
        lessonId: q.lesson_id,
        lessonTitle: q.lessons?.title ?? null,
        lessonDate: q.lessons?.scheduled_date ?? null,
        moduleId: q.lessons?.module_id ?? null,
        moduleName: q.lessons?.modules?.title ?? null,
        moduleN: q.lessons?.module_id ? (modIdx.get(q.lessons.module_id) ?? null) : null,
        from: q.available_from,
        until: q.available_until,
        required: q.counts_for_completion !== false,
        status,
        submittedAt: submitted.get(q.id) ?? null,
        total: sum?.total ?? 0,
        types: (sum?.types as Partial<Record<QuestionType, number>>) || {},
        draft: drafts.get(q.id) ?? null,
      };
    });

    // Por módulo; dentro dele, pela data da aula (ou de liberação).
    const key = (q: QuizItem) => q.lessonDate || (q.from || "").slice(0, 10) || "9999";
    list.sort((a, b) => (a.moduleN ?? 999) - (b.moduleN ?? 999) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    setItems(list);
  }, [user, selectedCohort]);

  useEffect(() => {
    void load();
  }, [load]);

  return { items, error, reload: load, setItems };
}

/* ── Conteúdo de um questionário ─────────────────────────────────── */

type RawQuestion = {
  id: string;
  question: string;
  question_type: QuestionType;
  options?: Json;
  lefts?: string[];
  rights?: string[];
  correct_option?: number | null;
  expected_text?: string | null;
  complement?: string | null;
};

function normalize(q: RawQuestion): Question {
  const opts = Array.isArray(q.options) ? (q.options as unknown[]) : [];
  const pairs =
    q.question_type === "ligar_colunas"
      ? (opts as { left: string; right: string }[]).filter((p) => p && typeof p === "object")
      : [];
  return {
    id: q.id,
    question: q.question,
    type: q.question_type,
    options: q.question_type === "ligar_colunas" ? [] : (opts as string[]),
    lefts: q.lefts ?? pairs.map((p) => p.left),
    rights: q.rights ?? pairs.map((p) => p.right),
    correctOption: q.correct_option ?? null,
    expected: q.expected_text ?? null,
    pairs,
    complement: q.complement ?? null,
  };
}

export async function fetchQuizContent(quizId: string): Promise<QuizContent> {
  const { data, error } = await supabase.rpc("student_quiz", { p_quiz_id: quizId });
  if (error) throw error;
  const d = (data || {}) as { answered?: boolean; questions?: RawQuestion[]; answers?: Answers; submitted_at?: string };
  return {
    answered: !!d.answered,
    questions: (d.questions || []).map(normalize),
    answers: d.answers || {},
    submittedAt: d.submitted_at ?? null,
  };
}

/** Pergunta em branco? Mesmas regras do envio antigo. */
export function isBlank(q: Question, a: Answer | undefined): boolean {
  if (q.type === "dissertativa") return typeof a !== "string" || !a.trim();
  if (q.type === "objetiva") return typeof a !== "string" || a === "";
  const n = q.type === "verdadeiro_falso" ? q.options.length : q.lefts.length;
  const obj = a && typeof a === "object" ? a : {};
  return n === 0 || !Array.from({ length: n }).every((_, i) => !!obj[String(i)]);
}

/** Correção para exibir o gabarito (a nota oficial é a do banco). null = dissertativa. */
export function grade(q: Question, a: Answer | undefined): boolean | null {
  if (q.type === "dissertativa") return null;
  if (q.type === "objetiva") return q.correctOption != null && a === String(q.correctOption);
  const obj = a && typeof a === "object" ? a : {};
  if (q.type === "verdadeiro_falso") {
    let key: Record<string, string> = {};
    try {
      key = q.expected ? JSON.parse(q.expected) : {};
    } catch {
      /* gabarito malformado: conta como errado */
    }
    return q.options.length > 0 && q.options.every((_, i) => (obj[String(i)] || "") === (key[String(i)] || ""));
  }
  return q.pairs.length > 0 && q.pairs.every((p, i) => obj[String(i)] === p.right);
}
