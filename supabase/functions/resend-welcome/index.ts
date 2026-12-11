import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { notifyAdmin, notifyEmailWrap } from "../_shared/notify.ts";
import { sendWelcomeEmail } from "../_shared/welcome.ts";

// "Não encontrou o e-mail? Reenviar o e-mail de boas-vindas" (tela de login).
// Pública (sem login): o aluno ainda não consegue entrar.
//
// Regras:
// - Só reenvia para quem ainda tem senha provisória (linha em `pass`), e com a
//   MESMA senha. Não gera senha nova e não mexe na conta.
// - A resposta é sempre a mesma, exista ou não o e-mail, para ninguém descobrir
//   quais e-mails estão cadastrados testando endereços.
// - No máximo um reenvio a cada 5 minutos por aluno. A trava é feita no próprio
//   UPDATE (atômica), então dois cliques ao mesmo tempo não mandam dois e-mails.

const WAIT_MINUTES = 5;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Mesma resposta em todos os casos de sucesso aparente.
const SAME_ANSWER = { ok: true };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? "").trim().toLowerCase();
    // E-mail com formato inválido: mesma resposta, sem consultar nada.
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(SAME_ANSWER);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: profile } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .eq("email", email)
      .maybeSingle();
    if (!profile) return json(SAME_ANSWER);

    const cutoff = new Date(Date.now() - WAIT_MINUTES * 60_000).toISOString();
    const { data: claimed } = await admin
      .from("pass")
      .update({ last_resent_at: new Date().toISOString() })
      .eq("user_id", profile.id)
      .or(`last_resent_at.is.null,last_resent_at.lt.${cutoff}`)
      .select("pass_temp")
      .maybeSingle();

    // Sem senha provisória (já criou a própria) ou reenviado há menos de 5 minutos.
    if (!claimed) return json(SAME_ANSWER);

    try {
      await sendWelcomeEmail(profile.email, profile.full_name ?? "", claimed.pass_temp);
    } catch (mailErr) {
      console.error("[resend-welcome] falha no envio:", mailErr);
      // Libera a trava para o aluno poder tentar de novo logo.
      await admin.from("pass").update({ last_resent_at: null }).eq("user_id", profile.id);
      return json(SAME_ANSWER);
    }

    const now = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
    await notifyAdmin(
      "E-mail de boas-vindas reenviado pelo aluno - Formacao Teologica",
      notifyEmailWrap(`
        <p style="margin:0 0 12px;color:#1a2e52;"><strong>Reenvio pedido pelo aluno na tela de login</strong></p>
        <p style="margin:0 0 4px;color:#4a5568;">Aluno: ${profile.full_name || "-"} (${profile.email})</p>
        <p style="margin:0;color:#4a5568;">Horário: ${now}</p>
      `),
    );

    return json(SAME_ANSWER);
  } catch (err) {
    console.error("[resend-welcome] erro:", err);
    return json(SAME_ANSWER);
  }
});
