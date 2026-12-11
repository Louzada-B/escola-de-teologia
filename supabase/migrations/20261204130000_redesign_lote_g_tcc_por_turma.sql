-- Redesign · Lote G — configuração do TCC por turma (pedido em 04/12)
--
-- Antes, tcc_settings tinha uma linha só, valendo para todas as turmas: mudar o prazo
-- de uma turma mudava o de todas, e uma turma encerrada não guardava as próprias datas.
-- Agora cada turma tem a sua linha (datas, modelo e orientações).
--
-- A linha que já existe passa para a turma ativa (se houver mais de uma ativa, cada uma
-- recebe uma cópia; sem turma ativa, fica com a turma de início mais recente).
-- O portal antigo lê "a primeira linha" e não quebra, mas a gestão antiga não consegue
-- mais criar configuração (falta a turma). Aplicar junto com a gestão nova.

ALTER TABLE public.tcc_settings
  ADD COLUMN cohort_id uuid REFERENCES public.cohorts(id) ON DELETE CASCADE;

DO $$
DECLARE
  v_row public.tcc_settings%ROWTYPE;
  v_targets uuid[];
BEGIN
  SELECT * INTO v_row FROM public.tcc_settings WHERE cohort_id IS NULL ORDER BY updated_at DESC LIMIT 1;
  IF v_row.id IS NULL THEN
    RETURN;
  END IF;

  SELECT array_agg(id) INTO v_targets FROM public.cohorts WHERE is_active;
  IF v_targets IS NULL THEN
    SELECT ARRAY[id] INTO v_targets FROM public.cohorts ORDER BY start_date DESC LIMIT 1;
  END IF;
  IF v_targets IS NULL THEN
    RETURN;
  END IF;

  -- A primeira turma fica com a própria linha; as outras, com cópias.
  UPDATE public.tcc_settings SET cohort_id = v_targets[1] WHERE id = v_row.id;
  INSERT INTO public.tcc_settings (cohort_id, accept_from, deadline, template_path, template_name, instructions, updated_by, updated_at)
  SELECT t, v_row.accept_from, v_row.deadline, v_row.template_path, v_row.template_name, v_row.instructions, v_row.updated_by, v_row.updated_at
  FROM unnest(v_targets[2:]) AS t;

  -- Linhas antigas que sobraram sem turma não valem mais para ninguém.
  DELETE FROM public.tcc_settings WHERE cohort_id IS NULL;
END
$$;

ALTER TABLE public.tcc_settings ALTER COLUMN cohort_id SET NOT NULL;
CREATE UNIQUE INDEX tcc_settings_cohort_id_key ON public.tcc_settings (cohort_id);
