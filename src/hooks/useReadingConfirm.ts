import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { friendlyError, logActivityAttempt, newAttemptId } from "@/lib/attemptLog";

/** Confirma (ou desfaz) a leitura obrigatória de uma aula, com o mesmo registro de tentativas da tela Leitura. */
export function useReadingConfirm() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [saving, setSaving] = useState(false);

  async function save(lessonId: string, confirm: boolean): Promise<boolean> {
    if (!user) return false;
    const attemptId = newAttemptId();
    const log = (outcome: string, err?: { code?: string; message: string }) =>
      logActivityAttempt({
        userId: user.id,
        kind: "reading",
        refId: lessonId,
        cohortId: selectedCohort?.id,
        attemptId,
        outcome,
        errorMessage: err ? `${err.code ?? ""} ${err.message}` : null,
      });
    log("started");
    setSaving(true);
    const { error } = confirm
      ? await supabase.from("reading_confirmations").insert({ lesson_id: lessonId, user_id: user.id })
      : await supabase.from("reading_confirmations").delete().eq("lesson_id", lessonId).eq("user_id", user.id);
    setSaving(false);
    if (error && error.code !== "23505") {
      log(confirm ? "confirm_error" : "unconfirm_error", error);
      toast.error("Não foi possível salvar", { description: friendlyError(error) });
      return false;
    }
    log(confirm ? (error ? "duplicate" : "confirm") : "unconfirm");
    return true;
  }

  return { save, saving };
}
