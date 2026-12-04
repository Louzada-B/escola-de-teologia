-- Redesign · Lote H — gestão vê quem abriu cada aviso (04/12)
--
-- A tela de Avisos mostra "lido por X de Y" e notifica só quem não abriu. Até aqui,
-- notification_reads só era visível para o próprio aluno. Agora admin e professor
-- podem LER (só ler) as marcações. Só soma: o portal atual continua igual.

CREATE POLICY "Staff can view notification reads"
  ON public.notification_reads FOR SELECT TO authenticated
  USING (public.is_staff());
