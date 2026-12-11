-- Redesign, Fase 2, Lote C2: fecha o acesso pela API às funções internas.
-- Apontado pelo verificador de segurança do Supabase em 03/12.

-- Funções de gatilho: só o próprio banco as executa (o gatilho dispara sem
-- precisar dessa permissão). Ninguém precisa chamá-las pela API.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_attendance_marked_by() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_tcc_submission_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_tcc_submission_delete() FROM PUBLIC, anon, authenticated;

-- is_staff(): usada dentro das regras de acesso, então quem está logado
-- precisa poder executá-la; visitante sem login não.
REVOKE EXECUTE ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;
