-- Virada · VOLTAR PARA O PORTAL ANTIGO (só se a virada der errado)
--
-- Rodar na produção DEPOIS de voltar o front na Vercel para o deploy antigo.
-- Desfaz só o que impede o portal antigo de funcionar; o resto das migrações
-- (colunas e tabelas novas, Vault, agendamentos) pode ficar, porque o portal
-- antigo simplesmente não usa.
--
-- 1. Lote E: o portal antigo lê as perguntas direto e grava a resposta direto.
-- 2. Lote D: o portal antigo não conhece "changes_requested" e usa "rejected"
--    para "pode reenviar"; também tinha o botão de excluir o próprio envio.
--
-- Atenção: se alguém respondeu questionário no portal novo, a resposta fica
-- (o formato é o mesmo). TCCs avaliados como "rejected" (definitivo) no portal
-- novo voltam a permitir reenvio no antigo: confira a lista no fim.

BEGIN;

-- 1. Questionários (Lote E)
DROP POLICY IF EXISTS "Anyone can view quiz questions" ON public.quiz_questions;
CREATE POLICY "Anyone can view quiz questions"
  ON public.quiz_questions FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Users can submit responses" ON public.quiz_responses;
CREATE POLICY "Users can submit responses"
  ON public.quiz_responses FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- 2. TCC (Lote D)
DROP TRIGGER IF EXISTS tcc_submission_student_rules ON public.tcc_submissions;
ALTER TABLE public.tcc_submissions DROP CONSTRAINT IF EXISTS tcc_submissions_status_check;

ALTER TABLE public.tcc_submissions DISABLE TRIGGER tcc_submission_history_trigger;
UPDATE public.tcc_submissions SET status = 'rejected' WHERE status = 'changes_requested';
ALTER TABLE public.tcc_submissions ENABLE TRIGGER tcc_submission_history_trigger;

DROP POLICY IF EXISTS "Users can update own tcc" ON public.tcc_submissions;
CREATE POLICY "Users can update own tcc"
  ON public.tcc_submissions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id AND status IN ('pending', 'rejected'));

DROP POLICY IF EXISTS "Users can delete own unapproved tcc" ON public.tcc_submissions;
CREATE POLICY "Users can delete own unapproved tcc"
  ON public.tcc_submissions FOR DELETE TO authenticated
  USING (auth.uid() = user_id AND status IN ('pending', 'rejected'));

COMMIT;

-- Conferência: TCCs reprovados agora reabertos para reenvio no portal antigo.
SELECT
  p.full_name     AS aluno,
  t.reviewed_at   AS avaliado_em,
  t.feedback      AS comentario
FROM tcc_submissions t
JOIN profiles        p ON p.id = t.user_id
WHERE 1 = 1
  AND t.status = 'rejected'
ORDER BY t.reviewed_at DESC;
