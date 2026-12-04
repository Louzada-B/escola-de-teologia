# Virada do banco — o que já está no staging

Complemento de `mudancas-no-banco.md`: aqui fica só o que **já foi aplicado no staging** (branch `redesign`) e o que precisa ser feito na produção no dia da virada (meta: 19/02/2027). Atualizado em 03/12/2026.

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

## Ainda não aplicado

- Lote D: status `changes_requested` no TCC e migração dos `rejected` atuais. Fica para a virada, junto com a tela do TCC.

## Passos na produção, no dia da virada

1. Criar no Vault da produção os segredos `project_url` e `service_role_key` (a chave entra pelo painel do Supabase, não por conversa nem por arquivo).
2. Rodar as migrações acima, na ordem.
3. Conferir os agendamentos: `reminder-attendance` e `reminder-reading-pending` hoje falham na produção; depois do Lote C3 os cinco usam o Vault. Tirar dos comandos antigos a chave que está escrita no próprio agendamento.
4. Publicar as funções `invite-student`, `resend-welcome` e `send-reminders` da branch `redesign`. A `send-reminders` de hoje aceita chamada sem login; a nova só aceita o agendador e a gestão.
5. Avisar a turma de que quem ainda usa a senha provisória vai ter que criar uma senha no próximo login.
