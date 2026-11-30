-- Histórico do TCC: guarda cada avaliação e cada reenvio. Sem isso, o reenvio do
-- aluno zera status, feedback e avaliador, e o professor não sabe se já avaliou.
CREATE TABLE public.tcc_submission_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  submission_id uuid NOT NULL,
  user_id uuid NOT NULL,
  event text NOT NULL,
  status_from text,
  status_to text,
  feedback text,
  actor_id uuid,
  reviewed_at timestamptz,
  file_name text
);

CREATE INDEX tcc_submission_history_submission_idx ON public.tcc_submission_history (submission_id, created_at);

ALTER TABLE public.tcc_submission_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins and professors can view tcc history"
  ON public.tcc_submission_history FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'professor')));

CREATE OR REPLACE FUNCTION public.log_tcc_submission_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.file_path IS DISTINCT FROM OLD.file_path THEN
    INSERT INTO public.tcc_submission_history (submission_id, user_id, event, status_from, status_to, feedback, actor_id, reviewed_at, file_name)
    VALUES (OLD.id, OLD.user_id, 'resubmitted', OLD.status, NEW.status, OLD.feedback, OLD.reviewed_by, OLD.reviewed_at, OLD.file_name);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.tcc_submission_history (submission_id, user_id, event, status_from, status_to, feedback, actor_id, reviewed_at, file_name)
    VALUES (NEW.id, NEW.user_id, 'reviewed', OLD.status, NEW.status, NEW.feedback, NEW.reviewed_by, NEW.reviewed_at, NEW.file_name);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tcc_submission_history_trigger
  AFTER UPDATE ON public.tcc_submissions
  FOR EACH ROW EXECUTE FUNCTION public.log_tcc_submission_change();

-- Exclusão do envio (pelo aluno ou pelo professor) também entra no histórico,
-- para um "excluir e enviar de novo" não apagar o rastro de uma reprovação.
CREATE OR REPLACE FUNCTION public.log_tcc_submission_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.tcc_submission_history (submission_id, user_id, event, status_from, status_to, feedback, actor_id, reviewed_at, file_name)
  VALUES (OLD.id, OLD.user_id, 'deleted', OLD.status, NULL, OLD.feedback, OLD.reviewed_by, OLD.reviewed_at, OLD.file_name);
  RETURN OLD;
END;
$$;

CREATE TRIGGER tcc_submission_history_delete_trigger
  AFTER DELETE ON public.tcc_submissions
  FOR EACH ROW EXECUTE FUNCTION public.log_tcc_submission_delete();
