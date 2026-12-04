-- Redesign, Lote F: marca o texto da leitura das aulas que já existem.
-- A tela nova de Leitura só oferece para download o arquivo com is_reading = true,
-- e o portal antigo nunca marcou isso. Padrão dos arquivos (conferido na produção
-- em 04/12): cada aula tem o slide ("02. Bibliologia.pdf", "06.Angelologia.pdf")
-- e o texto ("Cap. 01 - ...", "Leitura 01 _ ...").
--
-- Regra: em cada aula com leitura cadastrada e nenhum arquivo marcado, marca o
-- arquivo cujo nome começa com "Cap" ou "Leitura", desde que seja só um. Aulas
-- que não se encaixam ficam como estão e aparecem em "Com pendências" na gestão.
-- Pode rodar mais de uma vez: só mexe em aula sem nada marcado.

WITH candidatos AS (
  SELECT f.lesson_id,
         (array_agg(f.id))[1] AS file_id,
         count(*)             AS n
  FROM public.lesson_files AS f
  JOIN public.lessons      AS l ON l.id = f.lesson_id
  WHERE coalesce(trim(l.required_reading), '') <> ''
    AND f.file_name ~* '^\s*(cap(\.|ítulo|itulo)?\s|cap\.|leitura\s)'
    AND NOT EXISTS (
      SELECT 1 FROM public.lesson_files AS m
      WHERE m.lesson_id = f.lesson_id AND m.is_reading
    )
  GROUP BY f.lesson_id
)
UPDATE public.lesson_files AS f
SET is_reading = true
FROM candidatos AS c
WHERE c.n = 1
  AND f.id = c.file_id;
