-- Seed do STAGING (escola-de-teologia-staging, jtbmuminqakbfdigndhe).
-- NUNCA rodar na produção. Cria usuários fictícios e uma turma de teste completa.
-- Rodar só com o banco recém-recriado a partir das migrations do main.
--
-- Acessos (todos @example.com, domínio reservado, ninguém recebe e-mail):
--   professor.teste@example.com  professor
--   admin.teste@example.com      admin + super admin
--   aluno.teste@example.com      aluno (turma ativa)
--   aluno1..aluno7@example.com   alunos fictícios (aluno7 nunca entrou no portal)
--   primeiro.acesso@example.com  aluno com senha provisória de 6 números (tabela pass)
--   concluinte@example.com       turma encerrada, cumpriu os critérios
--   nao.concluinte@example.com   turma encerrada, não cumpriu
--
-- As senhas NÃO ficam no repositório. Antes de rodar, troque __SENHA_TESTE__
-- e __PIN_PROVISORIO__ (6 números) pelos valores guardados fora daqui.
--
-- Datas pensadas para dez/2026: turma ativa de 05/10/2026 a 26/02/2027, aulas às
-- segundas 19h30-21h30. Em 03/12 há 5 aulas passadas, um questionário aberto e
-- uma leitura pendente.

DO $seed$
DECLARE
  v_prof uuid; v_admin uuid; v_aluno uuid; v_first uuid; v_conc uuid; v_nconc uuid;
  v_alunos uuid[] := ARRAY[]::uuid[];
  v_c_ativa uuid; v_c_enc uuid;
  v_m0 uuid; v_m1 uuid; v_m2 uuid; v_m3 uuid;
  v_l uuid; v_q uuid; v_uid uuid;
  r record; i int;
  v_names text[] := ARRAY['Ana Beatriz Souza','Carlos Eduardo Lima','Débora Martins','Felipe Rocha','Juliana Prates','Marcos Vinícius Alves','Patrícia Nunes'];
BEGIN
  -- Usuários -----------------------------------------------------------------
  CREATE TEMP TABLE _u(email text, full_name text, role text, pw text, signed boolean) ON COMMIT DROP;
  INSERT INTO _u VALUES
    ('professor.teste@example.com','Professor Teste','professor','__SENHA_TESTE__',true),
    ('admin.teste@example.com','Admin Teste','admin','__SENHA_TESTE__',true),
    ('aluno.teste@example.com','Aluno Teste','aluno','__SENHA_TESTE__',true),
    ('primeiro.acesso@example.com','Rafael Primeiro Acesso','aluno','__PIN_PROVISORIO__',false),
    ('concluinte@example.com','Lúcia Concluinte','aluno','__SENHA_TESTE__',true),
    ('nao.concluinte@example.com','Pedro Não Concluinte','aluno','__SENHA_TESTE__',true);
  FOR i IN 1..7 LOOP
    INSERT INTO _u VALUES ('aluno'||i||'@example.com', v_names[i], 'aluno', '__SENHA_TESTE__', i <> 7);
  END LOOP;

  FOR r IN SELECT * FROM _u LOOP
    v_uid := gen_random_uuid();
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, last_sign_in_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    VALUES ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', r.email,
      extensions.crypt(r.pw, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', r.full_name, 'role', r.role),
      now() - interval '60 days', now(), CASE WHEN r.signed THEN now() - interval '2 days' END,
      '', '', '', '', '', '', '', '');
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    VALUES (gen_random_uuid(), v_uid, v_uid::text,
      jsonb_build_object('sub', v_uid::text, 'email', r.email, 'email_verified', true),
      'email', now(), now(), CASE WHEN r.signed THEN now() - interval '2 days' END);
  END LOOP;

  SELECT id INTO v_prof  FROM auth.users WHERE email = 'professor.teste@example.com';
  SELECT id INTO v_admin FROM auth.users WHERE email = 'admin.teste@example.com';
  SELECT id INTO v_aluno FROM auth.users WHERE email = 'aluno.teste@example.com';
  SELECT id INTO v_first FROM auth.users WHERE email = 'primeiro.acesso@example.com';
  SELECT id INTO v_conc  FROM auth.users WHERE email = 'concluinte@example.com';
  SELECT id INTO v_nconc FROM auth.users WHERE email = 'nao.concluinte@example.com';
  SELECT array_agg(id ORDER BY email) INTO v_alunos FROM auth.users WHERE email LIKE 'aluno_@example.com';

  UPDATE public.profiles SET is_super_admin = true WHERE id = v_admin;
  UPDATE public.profiles SET phone = '51999990000' WHERE id = v_aluno;
  INSERT INTO public.pass (user_id, pass_temp) VALUES (v_first, '__PIN_PROVISORIO__');

  -- Turmas ---------------------------------------------------------------------
  INSERT INTO public.cohorts (name, year, semester, start_date, end_date, is_active, gps_obrigatorio)
  VALUES ('Turma Teste 2026/2', 2026, 2, DATE '2026-10-05', DATE '2027-02-26', true, false) RETURNING id INTO v_c_ativa;
  INSERT INTO public.cohorts (name, year, semester, start_date, end_date, is_active, gps_obrigatorio)
  VALUES ('Turma Teste 2026/1', 2026, 1, DATE '2026-03-02', DATE '2026-07-31', false, false) RETURNING id INTO v_c_enc;

  INSERT INTO public.cohort_students (cohort_id, user_id)
  SELECT v_c_ativa, u FROM unnest(v_alunos || v_aluno || v_first) u;
  INSERT INTO public.cohort_students (cohort_id, user_id) VALUES (v_c_enc, v_conc), (v_c_enc, v_nconc);

  INSERT INTO public.attendance_settings (latitude, longitude, radius_meters, updated_by)
  VALUES (-30.0346, -51.2177, 200, v_prof);

  -- Módulos e aulas ------------------------------------------------------------
  INSERT INTO public.modules (title, description, order_index, created_by) VALUES
    ('Introdução à Teologia', 'Módulo da turma encerrada', 0, v_prof) RETURNING id INTO v_m0;
  INSERT INTO public.modules (title, description, order_index, created_by) VALUES
    ('Bibliologia', 'Inspiração, cânon e interpretação das Escrituras', 1, v_prof) RETURNING id INTO v_m1;
  INSERT INTO public.modules (title, description, order_index, created_by) VALUES
    ('Teologia Própria', 'Os atributos de Deus e a Trindade', 2, v_prof) RETURNING id INTO v_m2;
  INSERT INTO public.modules (title, description, order_index, created_by) VALUES
    ('Cristologia', 'A pessoa e a obra de Cristo', 3, v_prof) RETURNING id INTO v_m3;

  CREATE TEMP TABLE _l(n int, module uuid, ord int, title text, d date, kind text, reading text, prof text) ON COMMIT DROP;
  INSERT INTO _l VALUES
    (1, v_m0, 0, 'O que é teologia',              DATE '2026-03-09', 'aula', 'Capítulo 1 - O estudo de Deus', 'Pr. André'),
    (2, v_m0, 1, 'Fontes da teologia',            DATE '2026-04-06', 'aula', 'Capítulo 2 - Escritura e tradição', 'Pr. André'),
    (3, v_m0, 2, 'Teologia e vida',               DATE '2026-05-04', 'aula', 'Capítulo 3 - Doutrina e devoção', 'Pr. André'),
    (4, v_m0, 3, 'Panorama da história da igreja',DATE '2026-06-01', 'aula', 'Capítulo 4 - Os pais da igreja', 'Pr. André'),
    (11, v_m1, 0, 'A revelação de Deus',          DATE '2026-10-05', 'aula', 'Capítulo 1 - Revelação geral e especial', 'Pr. André'),
    (12, v_m1, 1, 'Inspiração das Escrituras',    DATE '2026-10-19', 'aula', 'Capítulo 2 - Inspiração e inerrância', 'Pr. André'),
    (13, v_m1, 2, 'O cânon bíblico',              DATE '2026-11-02', 'aula', 'Capítulo 3 - A formação do cânon', 'Pra. Helena'),
    (14, v_m1, 3, 'Princípios de interpretação',  DATE '2026-11-16', 'aula', 'Capítulo 4 - Hermenêutica', 'Pra. Helena'),
    (15, v_m1, 4, 'Encontro de sábado: Bíblia e arqueologia', DATE '2026-11-21', 'aula_especial', NULL, 'Convidado: Dr. Marcos'),
    (21, v_m2, 0, 'Os atributos de Deus',         DATE '2026-11-30', 'aula', 'Capítulo 5 - Atributos comunicáveis', 'Pr. André'),
    (22, v_m2, 1, 'A Trindade',                   DATE '2026-12-07', 'aula', 'Capítulo 6 - Um só Deus em três pessoas', 'Pr. André'),
    (23, v_m2, 2, 'Criação e providência',        DATE '2026-12-14', 'aula', 'Capítulo 7 - Deus que cria e sustenta', 'Pra. Helena'),
    (31, v_m3, 0, 'A encarnação',                 DATE '2027-01-11', 'aula', 'Capítulo 8 - O Verbo se fez carne', 'Pr. André'),
    (32, v_m3, 1, 'A obra da cruz',               DATE '2027-01-25', 'aula', 'Capítulo 9 - Expiação', 'Pr. André'),
    (33, v_m3, 2, 'Ressurreição e ascensão',      DATE '2027-02-08', 'aula', 'Capítulo 10 - O Cristo exaltado', 'Pra. Helena');

  CREATE TEMP TABLE _lid(n int, id uuid, d date, kind text) ON COMMIT DROP;
  FOR r IN SELECT * FROM _l ORDER BY n LOOP
    INSERT INTO public.lessons (module_id, title, description, order_index, scheduled_date, professor_name,
      event_type, mandatory_attendance, start_time, end_time, required_reading)
    VALUES (r.module, r.title, 'Aula presencial da Formação Teológica.', r.ord, r.d, r.prof,
      r.kind, true,  -- aula especial também é obrigatória (critério de 20% no certificado)
      CASE WHEN r.kind = 'aula' THEN TIME '19:30' ELSE TIME '09:00' END,
      CASE WHEN r.kind = 'aula' THEN TIME '21:30' ELSE TIME '12:00' END,
      r.reading)
    RETURNING id INTO v_l;
    INSERT INTO _lid VALUES (r.n, v_l, r.d, r.kind);
    INSERT INTO public.calendar_events (title, description, event_date, event_type, created_by, lesson_id)
    VALUES (r.title, NULL, r.d, r.kind, v_prof, v_l);
  END LOOP;
  UPDATE public.lessons SET video_url = 'https://www.example.com/video-complementar'
  WHERE id = (SELECT id FROM _lid WHERE n = 12);

  INSERT INTO public.calendar_events (title, description, event_date, event_type, created_by) VALUES
    ('Retiro da turma', 'Sábado de comunhão e estudo no sítio da igreja.', DATE '2027-01-30', 'evento', v_prof),
    ('Formatura da turma', 'Culto de formatura no templo principal.', DATE '2027-02-27', 'evento', v_prof);

  -- Questionários: um por aula regular, aberto do fim da aula até o domingo seguinte
  CREATE TEMP TABLE _qid(n int, id uuid) ON COMMIT DROP;
  FOR r IN SELECT l.*, x.id AS lid FROM _l l JOIN _lid x USING (n) WHERE l.kind = 'aula' ORDER BY l.n LOOP
    INSERT INTO public.quizzes (lesson_id, title, created_by, available_from, available_until, counts_for_completion)
    VALUES (r.lid, 'Questionário: ' || r.title, v_prof,
      (r.d + TIME '21:30') AT TIME ZONE 'America/Sao_Paulo',
      (r.d + 6 + TIME '23:59') AT TIME ZONE 'America/Sao_Paulo', true)
    RETURNING id INTO v_q;
    INSERT INTO _qid VALUES (r.n, v_q);
    INSERT INTO public.quiz_questions (quiz_id, question, options, correct_option, order_index, question_type, expected_text) VALUES
      (v_q, 'Qual das alternativas resume melhor o tema da aula "' || r.title || '"?',
        '["A alternativa correta","Uma alternativa parcialmente correta","Uma alternativa incorreta","Nenhuma das anteriores"]'::jsonb, 0, 0, 'objetiva', NULL),
      (v_q, 'Segundo a leitura indicada, qual afirmação está correta?',
        '["Afirmação falsa","Afirmação verdadeira","Afirmação sem relação com o tema"]'::jsonb, 1, 1, 'objetiva', NULL),
      (v_q, 'Em poucas linhas, como esse tema se aplica à sua vida cristã?',
        '[]'::jsonb, NULL, 2, 'dissertativa', 'Resposta pessoal que relacione o conteúdo da aula com a prática.');
  END LOOP;

  -- Registros dos alunos da turma ativa (aulas que já aconteceram) --------------
  -- Aluno Teste: faltou à aula 14, não confirmou a leitura da 21, não respondeu o questionário da 14.
  INSERT INTO public.attendance_records (user_id, lesson_id, checked_in_at, latitude, longitude)
  SELECT v_aluno, x.id, (x.d + TIME '19:45') AT TIME ZONE 'America/Sao_Paulo', 0, 0
  FROM _lid x WHERE x.n IN (11,12,13,15,21);
  INSERT INTO public.reading_confirmations (lesson_id, user_id, confirmed_at)
  SELECT x.id, v_aluno, (x.d - 1 + TIME '20:00') AT TIME ZONE 'America/Sao_Paulo'
  FROM _lid x WHERE x.n IN (11,12,13,14);
  INSERT INTO public.quiz_responses (quiz_id, user_id, answers, score, submitted_at)
  SELECT q.id, v_aluno, '{}'::jsonb, 2, (x.d + 2 + TIME '20:00') AT TIME ZONE 'America/Sao_Paulo'
  FROM _qid q JOIN _lid x USING (n) WHERE q.n IN (11,12,13);

  -- Alunos fictícios: padrão variado e determinístico (aluno7 nunca entrou no portal)
  FOR i IN 1..6 LOOP
    INSERT INTO public.attendance_records (user_id, lesson_id, checked_in_at, latitude, longitude)
    SELECT v_alunos[i], x.id, (x.d + TIME '19:40') AT TIME ZONE 'America/Sao_Paulo', 0, 0
    FROM _lid x WHERE x.n IN (11,12,13,14,15,21) AND (x.n + i) % 5 <> 0;
    INSERT INTO public.reading_confirmations (lesson_id, user_id, confirmed_at)
    SELECT x.id, v_alunos[i], (x.d - 2 + TIME '21:00') AT TIME ZONE 'America/Sao_Paulo'
    FROM _lid x WHERE x.n IN (11,12,13,14,21) AND (x.n * i) % 4 <> 1;
    INSERT INTO public.quiz_responses (quiz_id, user_id, answers, score, submitted_at)
    SELECT q.id, v_alunos[i], '{}'::jsonb, (q.n + i) % 3, (x.d + 3 + TIME '19:00') AT TIME ZONE 'America/Sao_Paulo'
    FROM _qid q JOIN _lid x USING (n) WHERE q.n IN (11,12,13,14,21) AND (q.n + 2*i) % 6 <> 0;
  END LOOP;

  -- Turma encerrada: concluinte cumpre tudo; não concluinte foi a 1 aula -------
  INSERT INTO public.attendance_records (user_id, lesson_id, checked_in_at, latitude, longitude)
  SELECT v_conc, x.id, (x.d + TIME '19:45') AT TIME ZONE 'America/Sao_Paulo', 0, 0 FROM _lid x WHERE x.n BETWEEN 1 AND 4;
  INSERT INTO public.attendance_records (user_id, lesson_id, checked_in_at, latitude, longitude)
  SELECT v_nconc, x.id, (x.d + TIME '19:45') AT TIME ZONE 'America/Sao_Paulo', 0, 0 FROM _lid x WHERE x.n = 1;
  INSERT INTO public.reading_confirmations (lesson_id, user_id, confirmed_at)
  SELECT x.id, v_conc, (x.d - 1 + TIME '20:00') AT TIME ZONE 'America/Sao_Paulo' FROM _lid x WHERE x.n BETWEEN 1 AND 4;
  INSERT INTO public.quiz_responses (quiz_id, user_id, answers, score, submitted_at)
  SELECT q.id, v_conc, '{}'::jsonb, 3, (x.d + 2 + TIME '20:00') AT TIME ZONE 'America/Sao_Paulo'
  FROM _qid q JOIN _lid x USING (n) WHERE q.n BETWEEN 1 AND 4;
  INSERT INTO public.tcc_submissions (user_id, cohort_id, file_path, file_name, status, feedback, reviewed_by, reviewed_at)
  VALUES (v_conc, v_c_enc, 'tcc/' || v_conc || '/tcc-seed.pdf', 'TCC Lúcia Concluinte.pdf', 'approved',
    'Trabalho bem fundamentado. Parabéns!', v_prof, TIMESTAMPTZ '2026-07-20 18:00-03');

  -- Avisos, materiais extras e TCC ---------------------------------------------
  INSERT INTO public.announcements (title, content, created_by, cohort_id, scheduled_at, push_sent) VALUES
    ('Bem-vindos à Turma Teste 2026/2', 'Estamos felizes em começar essa caminhada com vocês. As aulas acontecem às segundas, das 19h30 às 21h30.', v_prof, v_c_ativa, TIMESTAMPTZ '2026-10-01 10:00-03', true),
    ('Encontro de sábado', 'No dia 21/11 teremos um encontro especial sobre Bíblia e arqueologia, das 9h às 12h.', v_prof, v_c_ativa, TIMESTAMPTZ '2026-11-14 10:00-03', true),
    ('Recesso de fim de ano', 'Não teremos aulas entre 21/12 e 10/01. Voltamos no dia 11/01 com Cristologia.', v_prof, v_c_ativa, TIMESTAMPTZ '2026-12-15 10:00-03', false);

  INSERT INTO public.extra_materials (title, description, material_type, external_url, category, created_by, created_at, order_index) VALUES
    ('Plano de leitura bíblica anual', 'Sugestão para acompanhar o curso.', 'link', 'https://www.example.com/plano-de-leitura', 'leitura', v_prof, now() - interval '40 days', 1),
    ('Palestra: como estudar a Bíblia', 'Vídeo complementar ao módulo de Bibliologia.', 'video', 'https://www.example.com/video-complementar', 'video', v_prof, now() - interval '20 days', 2),
    ('Glossário de termos teológicos', 'Material novo para consulta durante o curso.', 'link', 'https://www.example.com/glossario', 'referencia', v_prof, now() - interval '2 days', 3);

  INSERT INTO public.tcc_settings (cohort_id, accept_from, deadline, instructions, updated_by)
  VALUES (v_c_ativa, TIMESTAMPTZ '2027-01-04 00:00-03', TIMESTAMPTZ '2027-02-08 23:59-03',
    'Envie o TCC em PDF, de 8 a 15 páginas, seguindo o modelo da Escola.', v_prof);
END
$seed$;
