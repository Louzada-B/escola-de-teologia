-- Redesign, Fase 2, Lote B2: tela "Turma encerrada" (quem terminou sem cumprir os critérios).
-- Decidido em 03/12 (revisto no mesmo dia). Só soma.

-- Quem é professor ou admin (usado nas regras abaixo).
CREATE OR REPLACE FUNCTION public.is_staff() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('professor', 'admin')
  );
$$;

-- 1. "Quero ser avisado da próxima turma": o aluno cria e apaga o próprio pedido;
--    professor e admin veem a lista e marcam quando avisaram.
CREATE TABLE public.next_cohort_interest (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  from_cohort_id uuid REFERENCES public.cohorts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz
);
ALTER TABLE public.next_cohort_interest ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students view own next cohort interest" ON public.next_cohort_interest
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Students create own next cohort interest" ON public.next_cohort_interest
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND notified_at IS NULL);
CREATE POLICY "Students delete own next cohort interest" ON public.next_cohort_interest
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Staff view next cohort interest" ON public.next_cohort_interest
  FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Staff mark next cohort interest as notified" ON public.next_cohort_interest
  FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

-- 2. Comentário de quem não concluiu: o aluno escreve e vê o próprio; professor e
--    admin leem todos; comentário vazio não entra.
CREATE TABLE public.exit_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cohort_id uuid REFERENCES public.cohorts(id) ON DELETE SET NULL,
  liked text,
  improve text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exit_feedback_not_empty
    CHECK (coalesce(trim(liked), '') <> '' OR coalesce(trim(improve), '') <> '')
);
CREATE INDEX idx_exit_feedback_cohort ON public.exit_feedback (cohort_id);
ALTER TABLE public.exit_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students insert own exit feedback" ON public.exit_feedback
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Students view own exit feedback" ON public.exit_feedback
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Staff view exit feedback" ON public.exit_feedback
  FOR SELECT TO authenticated USING (public.is_staff());
