-- Redesign, Fase 2, Lote C3: agendamentos lendo endereço e chave do cofre (Vault).
--
-- Diagnóstico da produção em 03/12: os agendamentos de presença e leitura usam
-- current_setting('app.supabase_url'/'app.service_role_key'), que nunca foram
-- configurados, e falham sempre (presença: a cada minuto). Os de questionário e
-- TCC funcionam porque têm o endereço e uma chave escritos no próprio comando.
--
-- Agora todos chamam public.invoke_send_reminders(), que busca os dois valores
-- no Vault. Cada projeto precisa de dois segredos no Vault, criados uma vez:
--   project_url       -> https://<ref>.supabase.co
--   service_role_key  -> a chave de serviço do projeto
-- Sem eles, a função só registra um aviso no log e não chama nada.

CREATE OR REPLACE FUNCTION public.invoke_send_reminders(payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url';
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'service_role_key';
  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE WARNING 'invoke_send_reminders: faltam os segredos project_url e/ou service_role_key no Vault';
    RETURN NULL;
  END IF;
  RETURN net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := payload,
    timeout_milliseconds := 30000
  );
END;
$$;

-- Só o banco (agendador) chama; nunca pela API.
REVOKE EXECUTE ON FUNCTION public.invoke_send_reminders(jsonb) FROM PUBLIC, anon, authenticated;

-- Os mesmos agendamentos, com os mesmos nomes e horários; só o comando muda.
SELECT cron.schedule('reminder-quiz-closing',    '0 12 * * *',   $$SELECT public.invoke_send_reminders('{"type":"quiz"}'::jsonb)$$);
SELECT cron.schedule('reminder-reading-pending', '0 12 * * *',   $$SELECT public.invoke_send_reminders('{"type":"reading"}'::jsonb)$$);
SELECT cron.schedule('reminder-attendance',      '* * * * *',    $$SELECT public.invoke_send_reminders('{"type":"attendance"}'::jsonb)$$);
SELECT cron.schedule('reminder-tcc',             '*/30 * * * *', $$SELECT public.invoke_send_reminders('{"type":"tcc"}'::jsonb)$$);
SELECT cron.schedule('notify-quiz-open',         '*/15 * * * *', $$SELECT public.invoke_send_reminders('{"type":"quiz_open"}'::jsonb)$$);
