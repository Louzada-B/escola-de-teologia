-- Redesign, Fase 2, Lote B: rascunho de questionário e versões do TCC, com RLS.
-- Só soma; o portal atual continua funcionando.
-- ("Avisar da próxima turma" e comentário de quem não concluiu foram descartados em 03/12.)

-- 1. Rascunho do questionário: o aluno continua de onde parou, em qualquer aparelho.
--    Só o próprio aluno lê e grava; professor não precisa ver rascunho.
CREATE TABLE public.quiz_drafts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quiz_id)
);
ALTER TABLE public.quiz_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students manage own quiz drafts" ON public.quiz_drafts
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. Versões do TCC: o histórico passa a guardar o arquivo de cada versão e o
--    número dela, para "Versões anteriores" abrir o PDF antigo. (O reenvio
--    precisa gravar o arquivo novo em outro caminho; isso muda na tela do TCC.)
ALTER TABLE public.tcc_submission_history
  ADD COLUMN file_path text,
  ADD COLUMN version integer;

CREATE OR REPLACE FUNCTION public.log_tcc_submission_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_version integer;
BEGIN
  SELECT count(*) + 1 INTO v_version
  FROM public.tcc_submission_history
  WHERE submission_id = OLD.id AND event = 'resubmitted';

  IF NEW.file_path IS DISTINCT FROM OLD.file_path THEN
    INSERT INTO public.tcc_submission_history (submission_id, user_id, event, status_from, status_to, feedback, actor_id, reviewed_at, file_name, file_path, version)
    VALUES (OLD.id, OLD.user_id, 'resubmitted', OLD.status, NEW.status, OLD.feedback, OLD.reviewed_by, OLD.reviewed_at, OLD.file_name, OLD.file_path, v_version);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.tcc_submission_history (submission_id, user_id, event, status_from, status_to, feedback, actor_id, reviewed_at, file_name, file_path, version)
    VALUES (NEW.id, NEW.user_id, 'reviewed', OLD.status, NEW.status, NEW.feedback, NEW.reviewed_by, NEW.reviewed_at, NEW.file_name, NEW.file_path, v_version);
  END IF;
  RETURN NEW;
END;
$$;

CREATE POLICY "Students view own tcc history" ON public.tcc_submission_history
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
