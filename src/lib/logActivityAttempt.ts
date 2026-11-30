import { supabase } from "@/integrations/supabase/client";

/**
 * Registra o resultado de uma ação do aluno (leitura/questionário) para
 * diagnóstico. Fire-and-forget: nunca bloqueia nem quebra o fluxo da tela.
 */
export function logActivityAttempt(params: {
  userId: string | undefined;
  kind: "reading" | "quiz";
  refId?: string | null;
  cohortId?: string | null;
  outcome: string;
  errorMessage?: string | null;
}) {
  if (!params.userId) return;
  try {
    void supabase
      .from("activity_attempts")
      .insert({
        user_id: params.userId,
        kind: params.kind,
        ref_id: params.refId ?? null,
        cohort_id: params.cohortId ?? null,
        outcome: params.outcome,
        error_message: params.errorMessage ? params.errorMessage.slice(0, 300) : null,
        client_time: new Date().toISOString(),
        user_agent: navigator.userAgent.slice(0, 300),
      })
      .then(() => undefined, () => undefined);
  } catch {
    /* ignora */
  }
}
