-- Aluno pode excluir o próprio TCC enquanto ele ainda não foi aprovado
-- (pendente ou reprovado), para poder corrigir um envio errado.
CREATE POLICY "Users can delete own unapproved tcc"
  ON public.tcc_submissions FOR DELETE TO authenticated
  USING (auth.uid() = user_id AND status IN ('pending', 'rejected'));
