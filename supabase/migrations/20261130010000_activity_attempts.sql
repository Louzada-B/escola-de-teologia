-- Registro de tentativas de leitura e questionário (sucesso, erro do servidor,
-- desmarcação, saída sem salvar). Complementa attendance_attempts.
CREATE TABLE public.activity_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  kind text NOT NULL,
  ref_id uuid,
  cohort_id uuid,
  outcome text NOT NULL,
  error_message text,
  client_time timestamptz,
  user_agent text
);

CREATE INDEX activity_attempts_created_at_idx ON public.activity_attempts (created_at DESC);
CREATE INDEX activity_attempts_user_idx ON public.activity_attempts (user_id, created_at DESC);

ALTER TABLE public.activity_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can insert own activity attempts"
  ON public.activity_attempts FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins and professors can view activity attempts"
  ON public.activity_attempts FOR SELECT
  TO authenticated USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'professor'))
  );
