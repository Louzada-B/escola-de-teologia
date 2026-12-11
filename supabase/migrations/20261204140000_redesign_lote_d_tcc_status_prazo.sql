-- Redesign · Lote D — TCC: status novos e prazo conferido no banco
-- Aplicar SÓ NA VIRADA (junto com a gestão nova do TCC). Não aplicado no staging.
--
-- 1. Status: separa "pedir ajustes" (changes_requested, o aluno reenvia) de
--    "reprovar" (rejected, definitivo). Os rejected atuais significam "pode
--    reenviar" e viram changes_requested.
-- 2. O aluno só altera o próprio envio quando está pending ou changes_requested.
-- 3. Prazo conferido no banco: aluno só cria ou substitui o envio dentro da janela
--    de tcc_settings da turma (accept_from até deadline, com 2 minutos de tolerância).
--    Depende do Lote G (tcc_settings.cohort_id): rodar depois dele.
--    Antes, só a tela conferia a data.
-- 4. O aluno não escolhe o status nem apaga a avaliação: todo envio do aluno
--    volta para pending, sem comentário e sem avaliador.
-- Admin e professor não passam por essas checagens.

-- 1. Migração dos status atuais (sem gravar no histórico: não é uma decisão de ninguém).
ALTER TABLE public.tcc_submissions DISABLE TRIGGER tcc_submission_history_trigger;
UPDATE public.tcc_submissions SET status = 'changes_requested' WHERE status = 'rejected';
ALTER TABLE public.tcc_submissions ENABLE TRIGGER tcc_submission_history_trigger;

ALTER TABLE public.tcc_submissions
  ADD CONSTRAINT tcc_submissions_status_check
  CHECK (status IN ('pending', 'changes_requested', 'approved', 'rejected'));

-- 2. Regras de acesso do aluno.
DROP POLICY IF EXISTS "Users can update own tcc" ON public.tcc_submissions;
CREATE POLICY "Users can update own tcc"
  ON public.tcc_submissions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id AND status IN ('pending', 'changes_requested'))
  WITH CHECK (auth.uid() = user_id);

-- A tela nova não tem "excluir envio" (o arquivo pode ser substituído).
DROP POLICY IF EXISTS "Users can delete own unapproved tcc" ON public.tcc_submissions;

-- 3 e 4. Prazo e campos que o aluno não controla.
CREATE OR REPLACE FUNCTION public.enforce_student_tcc_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from timestamptz;
  v_until timestamptz;
  c_grace constant interval := interval '2 minutes';
BEGIN
  -- Gestão e chamadas internas (sem usuário) passam direto.
  IF auth.uid() IS NULL OR public.is_staff() THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'tcc_not_owner' USING ERRCODE = '42501';
  END IF;

  -- Janela da turma do envio (Lote G: uma configuração por turma). Na troca de
  -- arquivo vale a turma original, que o aluno não pode mudar.
  SELECT accept_from, deadline INTO v_from, v_until
  FROM tcc_settings
  WHERE cohort_id = CASE WHEN TG_OP = 'UPDATE' THEN OLD.cohort_id ELSE NEW.cohort_id END;
  IF v_from IS NULL OR v_until IS NULL THEN
    RAISE EXCEPTION 'tcc_dates_not_set' USING ERRCODE = 'P0001', HINT = 'As datas de envio do TCC ainda não foram definidas.';
  END IF;
  IF now() < v_from THEN
    RAISE EXCEPTION 'tcc_not_open' USING ERRCODE = 'P0001', HINT = 'O envio do TCC ainda não abriu.';
  END IF;
  IF now() > v_until + c_grace THEN
    RAISE EXCEPTION 'tcc_closed' USING ERRCODE = 'P0001', HINT = 'O prazo de envio do TCC encerrou.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status NOT IN ('pending', 'changes_requested') THEN
      RAISE EXCEPTION 'tcc_locked' USING ERRCODE = 'P0001', HINT = 'O TCC já foi avaliado e não pode mais ser alterado.';
    END IF;
    NEW.cohort_id := OLD.cohort_id;
    NEW.created_at := OLD.created_at;
  END IF;

  NEW.status := 'pending';
  NEW.feedback := NULL;
  NEW.reviewed_by := NULL;
  NEW.reviewed_at := NULL;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_student_tcc_submission() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tcc_submission_student_rules ON public.tcc_submissions;
CREATE TRIGGER tcc_submission_student_rules
  BEFORE INSERT OR UPDATE ON public.tcc_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_student_tcc_submission();
