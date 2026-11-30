-- Registro de TODA tentativa de presença (sucesso ou falha), para diagnosticar
-- casos de "marquei e não salvou". As falhas de validação no aparelho (fora do
-- horário, GPS negado, fora do raio) não chegam ao banco e antes ficavam
-- invisíveis. Esta tabela só guarda o resultado; não altera attendance_records.
CREATE TABLE public.attendance_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  lesson_id uuid,
  cohort_id uuid,
  outcome text NOT NULL,
  error_message text,
  distance_meters integer,
  accuracy_meters integer,
  client_time timestamptz,
  user_agent text
);

CREATE INDEX attendance_attempts_created_at_idx ON public.attendance_attempts (created_at DESC);
CREATE INDEX attendance_attempts_user_idx ON public.attendance_attempts (user_id, created_at DESC);

ALTER TABLE public.attendance_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can insert own attempts"
  ON public.attendance_attempts FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins and professors can view attempts"
  ON public.attendance_attempts FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'professor'))
  );
