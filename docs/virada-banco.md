# Virada do banco — o que já está no staging

Complemento de `mudancas-no-banco.md`: aqui fica só o que **já foi aplicado no staging** (branch `redesign`) e o que precisa ser feito na produção no dia da virada (meta: 19/02/2027). Atualizado em 04/12/2026.

O passo a passo do dia, com conferências e como voltar atrás, está no doc [Roteiro da virada](https://claude.ai/artifact/RYjXXCfyEF732xbnAgL8bF). O SQL para voltar ao portal antigo está em `supabase/rollback/virada_voltar_portal_antigo.sql`.

## Migrações aplicadas no staging (rodar na produção nesta ordem)

| Arquivo | O que faz |
|---|---|
| `20261203190000_redesign_lote_a_colunas.sql` | Colunas novas: `lesson_files.is_reading`, `calendar_events.start_time/location/cohort_id`, `attendance_records.marked_by` (preenchida por gatilho), `push_subscriptions.device_label/last_used_at`, `quizzes.open_notified_at` (os já abertos ficam marcados), `course_evaluations.publicity_consent` |
| `20261203200000_redesign_lote_b_tabelas.sql` | Tabela `quiz_drafts`; `tcc_submission_history` ganha `file_path` e `version` (substitui a tabela `tcc_reviews` que estava planejada) |
| `20261203210000_redesign_lote_b2_turma_encerrada.sql` | `is_staff()`, regras de acesso de `next_cohort_interest` e `exit_feedback` |
| `20261203220000_redesign_lote_c_acesso_lembretes.sql` | `has_temp_password()`, `pass.last_resent_at`, agendamento `notify-quiz-open` |
| `20261203230000_redesign_lote_c2_permissoes_funcoes.sql` | Tira permissão de execução das funções de gatilho |
| `20261203240000_redesign_lote_c3_agendamentos_vault.sql` | `invoke_send_reminders()` lê a URL e a chave do Vault; os 5 agendamentos passam a usá-la |
| `20261203250000_redesign_lote_e_questionarios_seguros.sql` | Questionários seguros (ver abaixo) |
| `20261204120000_redesign_lote_f_texto_da_leitura.sql` | Marca o texto da leitura das aulas existentes (ver abaixo). No staging não mudou nada (já estava marcado) |
| `20261204130000_redesign_lote_g_tcc_por_turma.sql` | Configuração do TCC por turma (ver abaixo) |
| `20261204140000_redesign_lote_d_tcc_status_prazo.sql` | **Ainda não aplicado no staging** — só na virada, depois do Lote G. TCC: status novos e prazo conferido no banco (ver abaixo) |
| `20261204150000_redesign_lote_h_leitura_dos_avisos.sql` | Admin e professor podem ler `notification_reads` (só leitura), para a tela de Avisos mostrar quem abriu cada aviso |

O registro de tentativas de leitura e questionário pedido no diagnóstico já existe em produção (`activity_attempts`); não há migração para isso.

## Lote E — questionários seguros (decidido em 03/12)

Falha encontrada no código atual, que também vale para a produção: qualquer usuário logado lia `quiz_questions` inteiro, com `correct_option` e `expected_text` (o gabarito); a nota era calculada no navegador; e o banco aceitava resposta depois do prazo.

Depois da migração:
- O aluno não lê mais `quiz_questions`. Admin e professor continuam lendo e editando pelas regras que já existiam.
- `student_quiz(quiz_id)`: perguntas sem gabarito (em "ligar colunas", a coluna da direita vem embaralhada). Depois do envio, devolve as perguntas completas, as respostas do aluno e a data do envio.
- `student_quiz_summaries()`: quantidade e tipos de pergunta de cada questionário já liberado, para a lista.
- `submit_quiz(quiz_id, respostas)`: confere se o questionário está aberto (2 minutos de tolerância depois do prazo, para quem enviou no último instante), calcula a nota no servidor, grava em `quiz_responses` e apaga o rascunho. Resposta repetida continua barrada pela chave única.
- O aluno não insere mais direto em `quiz_responses`.
- O formato de `quiz_responses.answers` não mudou: as telas da gestão continuam lendo igual.

Testado no staging como aluno: leitura de `quiz_questions` = 0 linhas; questionário aberto sem gabarito; nota certa nos quatro tipos de pergunta; reenvio, questionário encerrado e questionário ainda não liberado bloqueados; professor continua lendo as 42 perguntas.

## Lote D — TCC (escrito em 04/12, aplicar só na virada)

Fica para a virada porque a gestão atual ainda usa "reprovar" para "pode reenviar"; a gestão nova do TCC entra junto.

- Os `rejected` atuais viram `changes_requested` (sem gravar no histórico). Daí em diante, `rejected` é definitivo.
- Status só pode ser `pending`, `changes_requested`, `approved` ou `rejected`.
- O aluno só altera o envio em `pending` ou `changes_requested`. A regra de excluir o próprio envio sai (a tela nova não tem esse botão).
- **Prazo conferido no banco** (pedido em 04/12): o aluno só cria ou substitui o envio entre `accept_from` e `deadline` de `tcc_settings`, com 2 minutos de tolerância. Sem datas definidas, o envio fica fechado. Antes, só a tela conferia a data.
- Todo envio do aluno volta para `pending`, sem comentário e sem avaliador, mesmo que alguém tente mandar outro status.
- Admin e professor não passam por essas checagens.

Testado no staging numa transação desfeita no fim (nada ficou gravado): envio antes da abertura e depois do prazo bloqueados; status forjado pelo aluno volta para `pending`; reenvio depois de ajustes funciona; depois de reprovado, nada muda; histórico registrado.

## Lote G — TCC por turma (pedido em 04/12)

Antes, `tcc_settings` tinha uma linha só para todas as turmas: mudar o prazo de uma mudava o de todas, e a turma encerrada não guardava as próprias datas. Agora `tcc_settings.cohort_id` é obrigatório e único: cada turma tem as suas datas, modelo e orientações. A linha existente passa para a turma ativa (mais de uma ativa: cada uma recebe uma cópia; nenhuma ativa: a de início mais recente).

- Telas do aluno (TCC, painel e agenda), painel da gestão e a gestão do TCC leem a configuração da turma.
- Turma sem configuração: a gestão abre com o modelo e as orientações da turma configurada por último, datas em branco; até salvar, o envio fica fechado para o aluno. O arquivo do modelo só é apagado quando nenhuma turma o usa mais.
- O lembrete de 4 horas antes do prazo (`send-reminders`) passou a ser por turma, e só conta envio da própria turma (antes, um envio de turma antiga contava como entregue).
- O Lote D foi renomeado para rodar depois do G e confere o prazo da turma do envio. Testado de novo no staging numa transação desfeita (nada gravado): envio antes da abertura barrado, status forjado volta para `pending`, troca de arquivo depois do prazo barrada.
- A gestão antiga do TCC não cria mais configuração (falta a turma); ela foi removida da branch `redesign`.

## Push com conteúdo (04/12)

Falha que também vale para a produção: a `send-reminders` mandava o push vazio, então todo aluno via só "Você tem uma nova notificação." e o toque abria a página padrão. A versão da branch `redesign` criptografa título, texto e link (aes128gcm, RFC 8291), com links diretos para o questionário e a leitura, e apaga do banco os aparelhos que o serviço de push dá como inexistentes (404/410). Conferido com o decodificador independente usado pela biblioteca `web-push`.

O staging usa um par de chaves VAPID próprio (`VAPID_PRIVATE_KEY` e `VAPID_PUBLIC_KEY` nos segredos, `VITE_VAPID_PUBLIC_KEY` no Preview da Vercel), porque o painel do Supabase não mostra o valor da chave da produção. Na produção não muda nada: sem essas variáveis, vale a chave pública que já estava no código. O push leva só o caminho do link, então o clique abre o mesmo endereço em que o aparelho foi ativado. Testado de ponta a ponta em 04/12: texto certo e clique abrindo o questionário no preview.

## Lote F — texto da leitura (04/12)

A tela nova de Leitura só oferece para download o arquivo marcado como texto da leitura (`lesson_files.is_reading`), e o portal antigo nunca marcou. Na produção (consulta de 04/12): 17 aulas com leitura, 16 com dois arquivos (o slide, "02. Bibliologia.pdf", e o texto, "Cap. 01 - ..." ou "Leitura 01 _ ..."), 1 sem arquivo.

A migração marca, em cada aula com leitura e nada marcado, o único arquivo cujo nome começa com "Cap" ou "Leitura". Conferido contra os 34 nomes da produção: marca os 16 textos e nenhum slide. Depois da virada, conferir em Módulos e aulas › "Com pendências": deve sobrar só a aula sem arquivo. A gestão nova usa a mesma regra ao enviar arquivo novo.

## Passos na produção, no dia da virada

1. Criar no Vault da produção os segredos `project_url` e `service_role_key` (a chave entra pelo painel do Supabase, não por conversa nem por arquivo).
2. Rodar as migrações acima, na ordem (o Lote D depois do Lote G).
3. Conferir os agendamentos: `reminder-attendance` e `reminder-reading-pending` hoje falham na produção; depois do Lote C3 os cinco usam o Vault. Tirar dos comandos antigos a chave que está escrita no próprio agendamento.
4. Publicar as funções `invite-student`, `resend-welcome` e `send-reminders` da branch `redesign`. A `send-reminders` de hoje aceita chamada sem login; a nova só aceita o agendador e a gestão. Publicar com os arquivos de verdade (`index.ts`, `webpush.ts` e `../_shared/*`), não com o atalho de importar do GitHub usado no staging. Conferir que `VAPID_PRIVATE_KEY` existe nos segredos. A nova também avisa o aluno quando o TCC é avaliado (lembrete `tcc_review`, chamado pela tela de TCC da gestão; o título vem do status gravado e só o dono do envio recebe).
5. Sem certificado digital (decidido em 04/12: o certificado é impresso e entregue na formatura). A função `send-certificate` saiu da branch `redesign`: não publicar e, se quiser, excluir a da produção. As tabelas `issued_certificates` e `certificate_templates` ficam como estão (histórico), sem migração.
6. Cadastrar a formatura da turma atual na tela de Turmas. A produção não tem nenhuma formatura cadastrada (consulta de 04/12), e sem ela o aluno não vê a data na conclusão, no perfil e no calendário.
7. Avisar a turma de que quem ainda usa a senha provisória vai ter que criar uma senha no próximo login.
