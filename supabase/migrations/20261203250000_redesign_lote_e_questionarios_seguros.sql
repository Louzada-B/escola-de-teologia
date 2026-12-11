-- Redesign · Lote E — Questionários seguros
--
-- Antes: qualquer usuário logado lia quiz_questions inteiro (com correct_option e
-- expected_text, ou seja, o gabarito), a nota era calculada no navegador e o
-- aluno inseria quiz_responses direto, inclusive depois do prazo.
--
-- Agora:
--   * aluno não lê quiz_questions; usa student_quiz() e student_quiz_summaries();
--   * student_quiz() só devolve gabarito para quem já respondeu;
--   * envio só por submit_quiz(), que confere prazo, calcula a nota e apaga o rascunho;
--   * gestão (admin/professor) continua com acesso total pelas políticas que já existiam.

-- 1. Perguntas: fim da leitura aberta. Admin e professor seguem com as políticas "manage" (ALL).
DROP POLICY IF EXISTS "Anyone can view quiz questions" ON public.quiz_questions;

-- 2. Respostas: aluno não insere mais direto.
DROP POLICY IF EXISTS "Users can submit responses" ON public.quiz_responses;

-- 3. Resumo para a lista (quantidade e tipos de pergunta), sem conteúdo.
CREATE OR REPLACE FUNCTION public.student_quiz_summaries()
RETURNS TABLE (quiz_id uuid, total integer, types jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT q.quiz_id,
         count(*)::int AS total,
         jsonb_object_agg(q.question_type, q.n) AS types
  FROM (
    SELECT quiz_id, coalesce(question_type, 'objetiva') AS question_type, count(*) AS n
    FROM quiz_questions
    GROUP BY 1, 2
  ) q
  JOIN quizzes z ON z.id = q.quiz_id
  WHERE auth.uid() IS NOT NULL
    AND (z.available_from IS NULL OR z.available_from <= now())
  GROUP BY q.quiz_id;
$$;

-- 4. Um questionário para o aluno.
--    Sem resposta: perguntas sem gabarito (ligar colunas vem com a coluna da direita embaralhada).
--    Com resposta: perguntas completas + respostas do aluno + nota.
CREATE OR REPLACE FUNCTION public.student_quiz(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz quizzes%ROWTYPE;
  v_resp quiz_responses%ROWTYPE;
  v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_quiz FROM quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'quiz_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_resp FROM quiz_responses WHERE quiz_id = p_quiz_id AND user_id = v_uid;

  IF v_resp.id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', id, 'question', question, 'question_type', coalesce(question_type, 'objetiva'),
             'options', options, 'correct_option', correct_option,
             'expected_text', expected_text, 'complement', complement
           ) ORDER BY order_index, id), '[]'::jsonb)
      INTO v_questions
      FROM quiz_questions WHERE quiz_id = p_quiz_id;

    RETURN jsonb_build_object(
      'answered', true,
      'questions', v_questions,
      'answers', v_resp.answers,
      'score', v_resp.score,
      'submitted_at', v_resp.submitted_at
    );
  END IF;

  -- Ainda não liberado: nada de conteúdo.
  IF v_quiz.available_from IS NOT NULL AND v_quiz.available_from > now() THEN
    RETURN jsonb_build_object('answered', false, 'questions', '[]'::jsonb);
  END IF;

  SELECT coalesce(jsonb_agg(
           CASE coalesce(qq.question_type, 'objetiva')
             WHEN 'ligar_colunas' THEN jsonb_build_object(
               'id', qq.id, 'question', qq.question, 'question_type', 'ligar_colunas',
               'lefts', (SELECT coalesce(jsonb_agg(p->>'left' ORDER BY ord), '[]'::jsonb)
                           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(qq.options) = 'array' THEN qq.options ELSE '[]'::jsonb END)
                                WITH ORDINALITY AS e(p, ord)),
               -- ordem estável por aluno, para a coluna não "pular" ao voltar no rascunho
               'rights', (SELECT coalesce(jsonb_agg(p->>'right' ORDER BY md5(v_uid::text || qq.id::text || (p->>'right'))), '[]'::jsonb)
                            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(qq.options) = 'array' THEN qq.options ELSE '[]'::jsonb END) AS e(p))
             )
             ELSE jsonb_build_object(
               'id', qq.id, 'question', qq.question, 'question_type', coalesce(qq.question_type, 'objetiva'),
               'options', qq.options
             )
           END
           ORDER BY qq.order_index, qq.id), '[]'::jsonb)
    INTO v_questions
    FROM quiz_questions qq WHERE qq.quiz_id = p_quiz_id;

  RETURN jsonb_build_object('answered', false, 'questions', v_questions);
END;
$$;

-- 5. Envio. Confere janela, corrige do mesmo jeito que o portal corrigia e grava.
--    Formato das respostas igual ao de sempre (a gestão lê quiz_responses.answers):
--      objetiva: "índice"; verdadeiro_falso: {"0":"verdadeiro"|"falso"}; ligar_colunas: {"0":"texto da direita"};
--      dissertativa: "texto".
CREATE OR REPLACE FUNCTION public.submit_quiz(p_quiz_id uuid, p_answers jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz quizzes%ROWTYPE;
  v_q record;
  v_ans jsonb;
  v_clean jsonb := '{}'::jsonb;
  v_score int := 0;
  v_ok boolean;
  v_key jsonb;
  v_n int;
  v_row quiz_responses%ROWTYPE;
  -- Tolerância para quem apertou "Enviar" segundos antes do fim e a rede demorou.
  c_grace constant interval := interval '2 minutes';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'invalid_answers' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_quiz FROM quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'quiz_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_quiz.available_from IS NOT NULL AND v_quiz.available_from > now() THEN
    RAISE EXCEPTION 'quiz_not_open' USING ERRCODE = 'P0001', HINT = 'O questionário ainda não foi liberado.';
  END IF;
  IF v_quiz.available_until IS NOT NULL AND v_quiz.available_until + c_grace < now() THEN
    RAISE EXCEPTION 'quiz_closed' USING ERRCODE = 'P0001', HINT = 'O prazo deste questionário já encerrou.';
  END IF;

  FOR v_q IN
    SELECT id, coalesce(question_type, 'objetiva') AS t, options, correct_option, expected_text
    FROM quiz_questions WHERE quiz_id = p_quiz_id ORDER BY order_index, id
  LOOP
    v_ans := p_answers -> v_q.id::text;
    v_ok := false;

    IF v_q.t = 'dissertativa' THEN
      v_clean := v_clean || jsonb_build_object(v_q.id::text, left(coalesce(v_ans #>> '{}', ''), 20000));

    ELSIF v_q.t = 'objetiva' THEN
      v_clean := v_clean || jsonb_build_object(v_q.id::text, coalesce(v_ans #>> '{}', ''));
      v_ok := v_q.correct_option IS NOT NULL AND (v_ans #>> '{}') = v_q.correct_option::text;

    ELSIF v_q.t = 'verdadeiro_falso' THEN
      IF v_ans IS NULL OR jsonb_typeof(v_ans) <> 'object' THEN v_ans := '{}'::jsonb; END IF;
      v_clean := v_clean || jsonb_build_object(v_q.id::text, v_ans);
      BEGIN
        v_key := coalesce(nullif(v_q.expected_text, '')::jsonb, '{}'::jsonb);
      EXCEPTION WHEN others THEN
        v_key := '{}'::jsonb;
      END;
      v_n := CASE WHEN jsonb_typeof(v_q.options) = 'array' THEN jsonb_array_length(v_q.options) ELSE 0 END;
      v_ok := v_n > 0 AND NOT EXISTS (
        SELECT 1 FROM generate_series(0, v_n - 1) i
        WHERE coalesce(v_ans ->> i::text, '') IS DISTINCT FROM coalesce(v_key ->> i::text, '')
      );

    ELSIF v_q.t = 'ligar_colunas' THEN
      IF v_ans IS NULL OR jsonb_typeof(v_ans) <> 'object' THEN v_ans := '{}'::jsonb; END IF;
      v_clean := v_clean || jsonb_build_object(v_q.id::text, v_ans);
      v_n := CASE WHEN jsonb_typeof(v_q.options) = 'array' THEN jsonb_array_length(v_q.options) ELSE 0 END;
      v_ok := v_n > 0 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_q.options) WITH ORDINALITY AS e(p, ord)
        WHERE (v_ans ->> (ord - 1)::text) IS DISTINCT FROM (p ->> 'right')
      );
    END IF;

    IF v_ok THEN v_score := v_score + 1; END IF;
  END LOOP;

  INSERT INTO quiz_responses (quiz_id, user_id, answers, score)
  VALUES (p_quiz_id, v_uid, v_clean, v_score)
  RETURNING * INTO v_row;  -- resposta repetida cai no UNIQUE (quiz_id, user_id): erro 23505

  DELETE FROM quiz_drafts WHERE user_id = v_uid AND quiz_id = p_quiz_id;

  RETURN jsonb_build_object('score', v_row.score, 'submitted_at', v_row.submitted_at);
END;
$$;

REVOKE ALL ON FUNCTION public.student_quiz_summaries() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.student_quiz(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_quiz(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_quiz_summaries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.student_quiz(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_quiz(uuid, jsonb) TO authenticated;
