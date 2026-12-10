import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { rememberTempPassword } from "@/lib/tempPassword";
import AccessLayout, {
  AccessInput,
  AccessTitle,
  BackLink,
  DoneMark,
  ErrorBox,
  PasswordInput,
  PrimaryButton,
  TextLink,
  friendlyError,
  isValidEmail,
  maskEmail,
} from "./AccessLayout";

type View = "entrar" | "primeiro" | "recuperar" | "enviado" | "reenviar" | "reenviado";
type FieldError = "email" | "pwEmpty" | null;

/**
 * Tela de acesso (Design: Acesso). O primeiro acesso não tem tela própria aqui:
 * o aluno entra com a senha de 6 números e o guarda de rotas o leva para
 * "Crie sua senha" (/primeiro-acesso).
 */
export default function LoginPage() {
  const { session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // "Pedir um novo link" (link expirado) abre direto em Recuperar acesso.
  const [view, setView] = useState<View>(params.get("recuperar") ? "recuperar" : "entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError>(null);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  // Já logado (ou acabou de entrar): segue para o portal. Professor/admin vão
  // para a gestão e aluno com senha provisória para "Crie sua senha" pelo
  // próprio roteamento.
  useEffect(() => {
    if (!authLoading && session) navigate("/dashboard", { replace: true });
  }, [authLoading, session, navigate]);

  const go = (v: View) => {
    setView(v);
    setError(null);
    setFieldError(null);
    setBusy(false);
    setResent(false);
  };

  const onEmail = (v: string) => {
    setEmail(v);
    setFieldError(null);
    setError(null);
  };

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setFieldError("email");
    if (!password) return setFieldError("pwEmpty");
    setBusy(true);
    setError(null);
    rememberTempPassword(password);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) {
      setBusy(false);
      setError(friendlyError(err));
    }
    // Sucesso: o efeito acima navega quando a sessão chega.
  };

  const sendReset = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isValidEmail(email)) return setFieldError("email");
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      // Origem atual: no preview o link volta para o preview, na produção para a produção.
      redirectTo: `${window.location.origin}/definir-senha`,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    if (view === "enviado") setResent(true);
    else setView("enviado");
  };

  const sendWelcome = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setFieldError("email");
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.functions.invoke("resend-welcome", { body: { email: email.trim() } });
    setBusy(false);
    // A função responde igual para qualquer e-mail; só um erro de rede muda a tela.
    if (err && /fetch|network|load failed/i.test(String(err.message))) return setError(friendlyError(err));
    setView("reenviado");
  };

  const emailField = (id: string) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13.5px] font-medium">
        E-mail
      </label>
      <AccessInput
        id={id}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="voce@exemplo.com"
        value={email}
        onChange={(e) => onEmail(e.target.value)}
        invalid={fieldError === "email"}
      />
      {fieldError === "email" && view !== "entrar" && (
        <span role="alert" className="text-[13px] text-destructive">
          Digite um e-mail válido.
        </span>
      )}
    </div>
  );

  return (
    <AccessLayout>
      {view === "entrar" && (
        <form onSubmit={submitLogin} noValidate className="flex flex-col gap-[22px]">
          <AccessTitle title="Entrar" />
          {emailField("ac-email")}
          <PasswordInput
            id="ac-pw"
            label="Senha"
            value={password}
            onChange={(v) => {
              setPassword(v);
              setFieldError(null);
              setError(null);
            }}
            autoComplete="current-password"
            invalid={fieldError === "pwEmpty" || !!error}
            labelAction={
              <button type="button" onClick={() => go("recuperar")} className="h-7 text-[13px] font-medium text-primary hover:text-gold-dark">
                Esqueci minha senha
              </button>
            }
          />
          {fieldError === "email" && <ErrorBox>Digite um e-mail válido.</ErrorBox>}
          {fieldError === "pwEmpty" && <ErrorBox>Digite sua senha.</ErrorBox>}
          {error && <ErrorBox>{error}</ErrorBox>}
          <PrimaryButton busy={busy} busyLabel="Entrando…">
            Entrar
          </PrimaryButton>
          <p className="m-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
            <TextLink onClick={() => go("primeiro")}>Primeiro acesso</TextLink>
            <span aria-hidden className="text-ink-4">·</span>
            <TextLink onClick={() => go("reenviar")}>Não recebi a senha</TextLink>
          </p>
          <InstallApp />
        </form>
      )}

      {view === "recuperar" && (
        <form onSubmit={sendReset} noValidate className="flex flex-col gap-[22px]">
          <BackLink onClick={() => go("entrar")} />
          <AccessTitle title="Recuperar acesso">
            Informe o e-mail cadastrado. Enviamos um link para você criar uma nova senha.
          </AccessTitle>
          {emailField("ac-email2")}
          {error && <ErrorBox>{error}</ErrorBox>}
          <PrimaryButton busy={busy} busyLabel="Enviando…">
            Enviar link
          </PrimaryButton>
        </form>
      )}

      {view === "enviado" && (
        <div className="flex flex-col gap-5">
          <DoneMark />
          <AccessTitle title="Confira seu e-mail">
            Enviamos o link para <strong className="font-semibold text-foreground">{maskEmail(email)}</strong>. Ele
            vale por 1 hora. Se não chegar em alguns minutos, olhe a caixa de spam.
          </AccessTitle>
          {error && <ErrorBox>{error}</ErrorBox>}
          <div className="flex flex-wrap items-center gap-2">
            {resent && <span className="mr-1 text-[13.5px] text-gold-ink">Link reenviado.</span>}
            <button
              type="button"
              disabled={busy}
              onClick={() => sendReset()}
              className="h-11 rounded-lg border border-input bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              {busy ? "Reenviando…" : "Reenviar"}
            </button>
            <button type="button" onClick={() => go("entrar")} className="h-11 rounded-lg px-4 text-sm font-medium hover:bg-muted">
              Voltar para entrar
            </button>
          </div>
        </div>
      )}

      {view === "primeiro" && (
        <div className="flex flex-col gap-[22px]">
          <BackLink onClick={() => go("entrar")} />
          <AccessTitle title="Primeiro acesso" />
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            {[
              ["Abra o e-mail de boas-vindas", "Ele chega quando a coordenação faz a sua matrícula, enviado pela Formação Teológica. Olhe também a caixa de spam."],
              ["Entre com o seu e-mail e a senha de 6 números", "A senha de 6 números está no e-mail. Ela serve só para essa primeira entrada."],
              ["Crie a sua própria senha", "O portal pede logo em seguida. Depois disso, a senha de 6 números deixa de valer."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gold font-mono text-[12px] text-gold-ink">{i + 1}</span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-[15px] font-semibold text-foreground">{t}</span>
                  <span className="text-[14px] leading-[1.55] text-ink-3">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <PrimaryButton type="button" onClick={() => go("entrar")}>
            Ir para entrar
          </PrimaryButton>
          <p className="m-0 text-center text-sm text-ink-3">
            Não achou o e-mail? <TextLink onClick={() => go("reenviar")}>Reenviar a senha</TextLink>
          </p>
        </div>
      )}

      {view === "reenviar" && (
        <form onSubmit={sendWelcome} noValidate className="flex flex-col gap-[22px]">
          <BackLink onClick={() => go("entrar")} />
          <AccessTitle title="Reenviar a senha">
            Informe o e-mail cadastrado pela coordenação. Reenviamos o e-mail de boas-vindas com a mesma senha de 6 números.
          </AccessTitle>
          {emailField("ac-email3")}
          {error && <ErrorBox>{error}</ErrorBox>}
          <PrimaryButton busy={busy} busyLabel="Enviando…">
            Reenviar e-mail
          </PrimaryButton>
        </form>
      )}

      {view === "reenviado" && (
        <div className="flex flex-col gap-5">
          <DoneMark />
          <AccessTitle title="Confira seu e-mail">
            Se <strong className="font-semibold text-foreground">{maskEmail(email)}</strong> tiver um primeiro acesso
            pendente, o e-mail de boas-vindas chega de novo em alguns minutos, com a mesma senha. Olhe também a caixa
            de spam.
          </AccessTitle>
          <p className="m-0 text-sm text-ink-3">
            Já criou a sua senha antes? <TextLink onClick={() => go("recuperar")}>Use Esqueci minha senha</TextLink>.
          </p>
          <PrimaryButton type="button" onClick={() => go("entrar")}>
            Voltar para entrar
          </PrimaryButton>
        </div>
      )}
    </AccessLayout>
  );
}

/* ── Instalar o app (só celular, fora do app instalado) ─────────────── */

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const isMobile = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installed = window.matchMedia("(display-mode: standalone)").matches;

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!isMobile || installed) return null;
  if (prompt) {
    return (
      <button
        type="button"
        onClick={async () => {
          await prompt.prompt();
          const { outcome } = await prompt.userChoice;
          if (outcome === "accepted") setPrompt(null);
        }}
        className="flex h-11 items-center justify-center gap-2 rounded-lg border border-input bg-card text-sm font-medium"
      >
        <Download className="h-4 w-4" />
        Instalar o portal na tela inicial
      </button>
    );
  }
  if (isIOS) {
    return (
      <p className="m-0 text-[13px] leading-[1.5] text-muted-foreground">
        Para instalar no iPhone: toque em <span className="font-medium text-foreground">Compartilhar</span> e depois em{" "}
        <span className="font-medium text-foreground">Adicionar à Tela de Início</span>.
      </p>
    );
  }
  return null;
}
