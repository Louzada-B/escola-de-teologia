import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowRight, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { forgetTempPassword, getTempPassword } from "@/lib/tempPassword";
import { cn } from "@/lib/utils";
import AccessLayout, { AccessTitle, DoneMark, ErrorBox, PasswordInput, PrimaryButton, friendlyError } from "./AccessLayout";

/**
 * "Crie sua senha" (Design: Acesso, estado definir).
 * - mode "primeiro": aluno entrou com a senha provisória (/primeiro-acesso).
 * - mode "link": veio do link de "Esqueci minha senha" ou de um convite antigo (/definir-senha).
 */
export default function CreatePasswordPage({ mode }: { mode: "primeiro" | "link" }) {
  const { session, profile, loading, mustChangePassword, markPasswordChanged, signOut } = useAuth();
  const navigate = useNavigate();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Link vencido ou já usado: o Supabase devolve o erro no endereço (#error_code=otp_expired).
  const [linkError] = useState(() => /error_code=|error=access_denied/.test(window.location.hash + window.location.search));

  const primeiro = mode === "primeiro";
  const firstName = (profile?.full_name || "").split(" ")[0];
  const temp = primeiro ? getTempPassword() : null;

  useEffect(() => {
    if (linkError) window.history.replaceState(null, "", window.location.pathname);
  }, [linkError]);

  if (loading) {
    return (
      <AccessLayout>
        <p className="text-muted-foreground">Carregando…</p>
      </AccessLayout>
    );
  }

  if (primeiro) {
    if (!session) return <Navigate to="/auth" replace />;
    // Sem senha provisória (ou já criou): segue para o portal.
    if (!done && mustChangePassword === false) return <Navigate to="/dashboard" replace />;
  } else if (!done && (linkError || !session)) {
    return <ExpiredLink />;
  }

  const strength = pw.length === 0 ? 0 : pw.length < 6 ? 1 : pw.length >= 10 && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw) ? 3 : 2;
  const sameTemp = !!temp && pw === temp;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const ok = pw.length >= 6 && pw === pw2 && !sameTemp;
  const hint = sameTemp
    ? "Escolha uma senha diferente da provisória."
    : pw.length > 0 && pw.length < 6
      ? "Use pelo menos 6 caracteres."
      : mismatch
        ? "As senhas não coincidem."
        : ok
          ? "Tudo certo."
          : "Pelo menos 6 caracteres. Números e símbolos deixam a senha mais forte.";
  const hintBad = sameTemp || (pw.length > 0 && pw.length < 6) || mismatch;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    if (err) {
      setBusy(false);
      return setError(friendlyError(err));
    }
    // Sai da lista de senhas temporárias e da troca obrigatória. Se falhar, o
    // aluno já tem a senha nova; a linha em `pass` sobra e a gestão vê.
    const { error: clearError } = await supabase.functions.invoke("clear-temp-password");
    if (clearError) console.error("Falha ao limpar a senha provisória:", clearError.message);
    markPasswordChanged();
    forgetTempPassword();
    setBusy(false);
    setDone(true);
  };

  if (done) {
    return (
      <AccessLayout>
        <div className="flex flex-col gap-5">
          <DoneMark />
          <AccessTitle title={primeiro ? "Tudo pronto." : "Senha alterada."}>
            {primeiro
              ? "Sua senha foi criada. Dica: no celular, adicione o portal à tela inicial para abrir como um aplicativo e receber lembretes."
              : "Pronto. Da próxima vez, entre com o seu e-mail e a nova senha."}
          </AccessTitle>
          <PrimaryButton type="button" onClick={() => navigate("/dashboard", { replace: true })}>
            Ir para o painel
            <ArrowRight className="h-4 w-4" />
          </PrimaryButton>
        </div>
      </AccessLayout>
    );
  }

  return (
    <AccessLayout>
      <form onSubmit={submit} noValidate className="flex flex-col gap-[22px]">
        <AccessTitle
          eyebrow={`${primeiro ? "Primeiro acesso" : "Recuperar acesso"}${firstName ? ` · ${firstName}` : ""}`}
          title={primeiro ? "Crie sua senha" : "Crie uma nova senha"}
        >
          {primeiro
            ? "Você entrou com a senha provisória do e-mail de boas-vindas. Antes de começar, crie a sua. Depois disso, a provisória deixa de valer."
            : "Você vai usar esta nova senha sempre que entrar no portal, em qualquer aparelho. A anterior deixa de valer."}
        </AccessTitle>

        <div className="flex flex-col gap-2">
          <PasswordInput id="ac-np" label="Nova senha" value={pw} onChange={setPw} autoComplete="new-password" invalid={sameTemp} />
          {strength > 0 && (
            <div className="flex items-center gap-2.5" aria-live="polite">
              <div className="flex flex-grow gap-1">
                {[1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1 flex-1 rounded-full",
                      i > strength ? "bg-[#ECE9E1]" : strength === 1 ? "bg-destructive-mid" : strength === 2 ? "bg-gold" : "bg-primary",
                    )}
                  />
                ))}
              </div>
              <span className="w-20 text-right font-mono text-[11px] text-muted-foreground">
                {["", "Muito curta", "Boa", "Forte"][strength]}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <PasswordInput id="ac-np2" label="Confirme a senha" value={pw2} onChange={setPw2} autoComplete="new-password" invalid={mismatch} />
          <span aria-live="polite" className={cn("text-[13px]", hintBad ? "text-destructive" : ok ? "text-primary" : "text-ink-4")}>
            {hint}
          </span>
        </div>

        {error && <ErrorBox>{error}</ErrorBox>}
        <PrimaryButton busy={busy} busyLabel="Salvando…" disabled={!ok}>
          {primeiro ? "Criar senha e entrar" : "Salvar senha e entrar"}
        </PrimaryButton>
        {primeiro && (
          <button
            type="button"
            onClick={async () => {
              await signOut();
              navigate("/auth", { replace: true });
            }}
            className="h-11 self-center rounded-lg px-4 text-sm text-ink-3 hover:bg-muted"
          >
            Sair
          </button>
        )}
      </form>
    </AccessLayout>
  );
}

function ExpiredLink() {
  return (
    <AccessLayout>
      <div className="flex flex-col gap-5">
        <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-destructive-soft text-destructive">
          <Clock className="h-6 w-6" />
        </span>
        <AccessTitle title="Este link expirou">
          Por segurança, os links de acesso valem por 1 hora e só podem ser usados uma vez. Peça um novo, é rápido.
        </AccessTitle>
        <Link
          to="/auth?recuperar=1"
          className="flex h-[52px] items-center justify-center rounded-[10px] bg-primary text-base font-medium text-primary-foreground hover:bg-primary-hover"
        >
          Pedir um novo link
        </Link>
        <Link to="/auth" className="h-11 self-center rounded-lg px-4 py-3 text-sm text-ink-3 hover:bg-muted">
          Já tenho senha, quero entrar
        </Link>
      </div>
    </AccessLayout>
  );
}
