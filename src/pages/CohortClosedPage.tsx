import { useState } from "react";
import { toast } from "sonner";
import { Bell, Check, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { supabase } from "@/integrations/supabase/client";
import EndShell from "@/components/layout/EndShell";
import { maskEmail } from "@/pages/acesso/AccessLayout";
import { useCourseEnd, type CourseEnd } from "@/hooks/useCourseEnd";

const br = (d: string) => d.split("-").reverse().join("/");

/** Quem terminou a turma sem cumprir os critérios de conclusão. */
export default function CohortClosedPage() {
  const { data, loading, setData } = useCourseEnd();
  return (
    <EndShell>
      {loading || !data ? (
        <div className="flex flex-grow items-center justify-center text-sm text-muted-foreground">
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Não encontramos a sua turma. Fale com a coordenação."}
        </div>
      ) : (
        <Closed data={data} update={(p) => setData({ ...data, ...p })} />
      )}
    </EndShell>
  );
}

function Closed({ data, update }: { data: CourseEnd; update: (p: Partial<CourseEnd>) => void }) {
  const { user, profile } = useAuth();
  const { isImpersonating } = useImpersonation();
  const { cohort } = data;
  const first = (profile?.full_name || "").trim().split(/\s+/)[0];
  const [busy, setBusy] = useState(false);
  const [liked, setLiked] = useState("");
  const [improve, setImprove] = useState("");
  const [sending, setSending] = useState(false);

  async function toggleInterest(on: boolean) {
    if (!user || isImpersonating) return;
    setBusy(true);
    const { error } = on
      ? await supabase.from("next_cohort_interest").insert({ user_id: user.id, from_cohort_id: cohort.id })
      : await supabase.from("next_cohort_interest").delete().eq("user_id", user.id);
    setBusy(false);
    if (error && error.code !== "23505") {
      toast.error("Não foi possível salvar", { description: "Tente de novo em instantes." });
      return;
    }
    update({ interested: on });
  }

  async function sendFeedback() {
    if (!user || isImpersonating || !(liked.trim() || improve.trim())) return;
    setSending(true);
    const { error } = await supabase
      .from("exit_feedback")
      .insert({ user_id: user.id, cohort_id: cohort.id, liked: liked.trim() || null, improve: improve.trim() || null });
    setSending(false);
    if (error) {
      toast.error("Não foi possível enviar", { description: "Tente de novo em instantes." });
      return;
    }
    update({ exitFeedbackSent: true });
  }

  const area =
    "w-full resize-y rounded-[10px] border border-input bg-card px-3.5 py-3 text-[15px] font-normal leading-[1.55] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";

  return (
    <div className="flex flex-grow justify-center px-5 pb-20 pt-12 sm:px-8 sm:pt-[72px]">
      <div className="flex w-[760px] max-w-full flex-col gap-9">
        <section className="flex flex-col gap-3.5">
          <span className="font-mono text-xs uppercase tracking-[0.1em] text-gold-ink">
            {cohort.name} · {br(cohort.start_date)} a {br(cohort.end_date)}
          </span>
          <h1 className="m-0 text-[40px] font-light leading-[1.02] tracking-[-0.03em] sm:text-[60px]">A {cohort.name} chegou ao fim.</h1>
          <p className="m-0 max-w-[620px] text-[17px] leading-[1.55] text-ink-2 sm:text-[19px]">
            Obrigado por ter caminhado com a gente nesta formação{first ? `, ${first}` : ""}. O que você estudou aqui continua com você, e a porta
            segue aberta.
          </p>
        </section>

        <section className="flex flex-col gap-4 rounded-[14px] bg-[#1F3051] px-6 py-7 text-[#E9E4D8] sm:px-[34px] sm:py-[30px]">
          <span className="font-mono text-[11.5px] uppercase tracking-[0.1em] text-[#D9B26A]">Próxima turma</span>
          <span className="text-2xl font-medium leading-[1.2] tracking-[-0.02em] text-white sm:text-[30px]">
            Você pode fazer a formação de novo, desde o início.
          </span>
          <p className="m-0 max-w-[600px] text-[15.5px] leading-relaxed text-[#C9CFDA]">
            As inscrições são divulgadas nos avisos da igreja. Se quiser, avisamos você por e-mail assim que elas abrirem.
          </p>
          {data.interested ? (
            <div className="flex animate-in zoom-in-95 flex-wrap items-center gap-3.5 rounded-[10px] bg-[#192A4A] px-4 py-3.5">
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-gold text-sidebar">
                <Check className="h-4 w-4" strokeWidth={3} />
              </span>
              <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                <span className="text-[15px] font-semibold text-white">Combinado. Vamos te avisar.</span>
                <span className="break-words text-[13.5px] text-[#B9C0CE]">
                  O aviso chega em {profile?.email ? maskEmail(profile.email) : "seu e-mail"} quando as inscrições abrirem.
                </span>
              </span>
              <button
                type="button"
                onClick={() => void toggleInterest(false)}
                disabled={busy || isImpersonating}
                className="h-[34px] shrink-0 px-2.5 text-[13px] text-[#B9C0CE] underline underline-offset-2 hover:text-white"
              >
                Não quero mais
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void toggleInterest(true)}
              disabled={busy || isImpersonating}
              className="flex h-[50px] items-center gap-2.5 self-start rounded-[10px] bg-gold px-[22px] text-[15.5px] font-semibold text-sidebar transition-colors hover:bg-[#D3A757] disabled:opacity-70"
            >
              {busy ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : <Bell className="h-[17px] w-[17px]" />}
              Quero ser avisado da próxima turma
            </button>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-[14px] border border-border bg-card px-5 py-6 sm:px-8 sm:py-7">
          {data.exitFeedbackSent ? (
            <div className="flex animate-in zoom-in-95 flex-col gap-1.5">
              <span className="text-[19px] font-semibold">Obrigado por contar.</span>
              <span className="text-[14.5px] leading-[1.55] text-ink-3">A coordenação lê cada resposta.</span>
            </div>
          ) : (
            <>
              <span className="flex flex-col gap-1.5">
                <span className="text-[19px] font-semibold">
                  Conte como foi <span className="text-[15px] font-normal text-muted-foreground">(opcional)</span>
                </span>
                <span className="text-[14.5px] leading-[1.55] text-ink-3">A sua opinião ajuda a coordenação a preparar a próxima turma.</span>
              </span>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                O que você mais aproveitou?
                <textarea rows={3} value={liked} onChange={(e) => setLiked(e.target.value)} className={area} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                O que poderíamos fazer melhor?
                <textarea rows={3} value={improve} onChange={(e) => setImprove(e.target.value)} placeholder="Horários, ritmo, formato, o portal…" className={area} />
              </label>
              <button
                type="button"
                onClick={() => void sendFeedback()}
                disabled={sending || isImpersonating || !(liked.trim() || improve.trim())}
                className="flex h-[46px] items-center gap-2 self-start rounded-[10px] bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:bg-[#ECE9E1] disabled:text-ink-4"
              >
                {sending && <Loader2 className="h-4 w-4 animate-spin" />}
                Enviar
              </button>
            </>
          )}
        </section>

        <figure className="m-0 flex flex-col gap-2 pt-2">
          <blockquote className="m-0 text-xl font-light leading-[1.45] tracking-[-0.01em] sm:text-2xl">
            “Tudo tem o seu tempo determinado, e há tempo para todo propósito debaixo do céu.”
          </blockquote>
          <figcaption className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">Eclesiastes 3.1</figcaption>
        </figure>

        <p className="m-0 border-t border-border pt-[18px] text-sm leading-[1.55] text-ink-3">
          Se tiver alguma dúvida sobre o seu percurso, fale com a coordenação.
        </p>
      </div>
    </div>
  );
}
