-- Liga o "início" ao "resultado" de uma tentativa (attempt_id) e guarda a versão
-- do site que o aluno estava rodando (app_version).
ALTER TABLE public.attendance_attempts ADD COLUMN attempt_id uuid, ADD COLUMN app_version text;
ALTER TABLE public.activity_attempts ADD COLUMN attempt_id uuid, ADD COLUMN app_version text;
