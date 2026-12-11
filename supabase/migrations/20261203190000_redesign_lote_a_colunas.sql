-- Redesign, Fase 2, Lote A: colunas novas. Só soma; não renomeia nem apaga nada,
-- então o portal atual continua funcionando com este banco.

-- 1. Texto de leitura da aula: qual arquivo da aula é a leitura obrigatória.
ALTER TABLE public.lesson_files
  ADD COLUMN is_reading boolean NOT NULL DEFAULT false;

-- 2. Eventos com horário, local (endereço ou link) e turma. A formatura passa a
--    ser um evento com event_type = 'formatura' (a coluna é texto livre) ligado
--    à turma; sem turma = vale para todas, como hoje.
ALTER TABLE public.calendar_events
  ADD COLUMN start_time time,
  ADD COLUMN location text,
  ADD COLUMN cohort_id uuid REFERENCES public.cohorts(id) ON DELETE SET NULL;
CREATE INDEX idx_calendar_events_cohort ON public.calendar_events (cohort_id);

-- 3. Presença lançada pelo professor. Até hoje isso era deduzido de
--    latitude/longitude 0,0, o que deixou de funcionar com o GPS desligado.
--    O gatilho preenche sozinho: se quem grava não é o próprio aluno, guarda
--    quem gravou; se é o aluno, fica nulo (e ele não consegue forjar o campo).
ALTER TABLE public.attendance_records
  ADD COLUMN marked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.set_attendance_marked_by() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> NEW.user_id THEN
    NEW.marked_by := auth.uid();
  ELSIF auth.uid() IS NOT NULL AND auth.uid() = NEW.user_id THEN
    NEW.marked_by := NULL;
  END IF;
  -- auth.uid() nulo = service role (funções, importação): mantém o que veio.
  RETURN NEW;
END;
$$;

CREATE TRIGGER attendance_records_set_marked_by
  BEFORE INSERT ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.set_attendance_marked_by();

-- 4. Notificações por aparelho (Meu perfil): nome do aparelho e último uso.
ALTER TABLE public.push_subscriptions
  ADD COLUMN device_label text,
  ADD COLUMN last_used_at timestamptz;

-- 5. Aviso de questionário aberto: marca quando a notificação saiu, para não
--    repetir. Os questionários que já abriram ficam marcados agora; sem isso,
--    o primeiro disparo avisaria de todos os questionários antigos de uma vez.
ALTER TABLE public.quizzes
  ADD COLUMN open_notified_at timestamptz;
UPDATE public.quizzes
  SET open_notified_at = now()
  WHERE available_from IS NULL OR available_from <= now();

-- 6. Autorização de uso do comentário da avaliação na divulgação.
--    Respostas já existentes ficam 'none' (ninguém autorizou); as novas
--    começam em 'name' (sim, com o primeiro nome), como decidido.
ALTER TABLE public.course_evaluations
  ADD COLUMN publicity_consent text NOT NULL DEFAULT 'none'
  CHECK (publicity_consent IN ('name', 'anonymous', 'none'));
ALTER TABLE public.course_evaluations
  ALTER COLUMN publicity_consent SET DEFAULT 'name';
