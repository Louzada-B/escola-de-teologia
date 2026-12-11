-- Redesign, Fase 2, Lote C: primeiro acesso, reenvio do e-mail de boas-vindas
-- e aviso de questionário liberado. Só soma.

-- 1. Primeiro acesso: o portal pergunta, logo depois do login, se o aluno ainda
--    está com a senha provisória. Responde só sim/não, para o próprio usuário;
--    nunca devolve a senha (a tabela `pass` continua fechada para o aluno).
CREATE OR REPLACE FUNCTION public.has_temp_password() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pass WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.has_temp_password() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_temp_password() TO authenticated;

-- 2. Reenvio do e-mail de boas-vindas pelo aluno: no máximo um a cada 5 minutos
--    (controlado pela função resend-welcome com este campo).
ALTER TABLE public.pass ADD COLUMN last_resent_at timestamptz;

-- 3. Aviso de questionário liberado: a cada 15 minutos.
SELECT cron.schedule(
  'notify-quiz-open',
  '*/15 * * * *',
  $$
    SELECT net.http_post(
      url := current_setting('app.supabase_url') || '/functions/v1/send-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || current_setting('app.service_role_key')
      ),
      body := '{"type":"quiz_open"}'
    );
  $$
);
