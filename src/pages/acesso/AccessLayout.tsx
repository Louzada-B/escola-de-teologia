import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Moldura das telas de acesso (Design: Acesso). No computador, painel azul com
 * o versículo à esquerda e o formulário à direita; no celular, só o formulário,
 * com a marca no topo.
 */
export default function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <section className="hidden w-[560px] shrink-0 flex-col justify-between bg-sidebar px-14 py-12 text-[#E9E4D8] lg:flex">
        <Brand dark />
        <figure className="m-0 flex flex-col gap-5">
          <blockquote className="m-0 text-[34px] font-light leading-[1.3] tracking-[-0.025em] text-white">
            “Procura apresentar-te a Deus aprovado, como obreiro que não tem de que se envergonhar, que maneja bem
            a palavra da verdade.”
          </blockquote>
          <figcaption className="font-mono text-xs uppercase tracking-[0.08em] text-gold-light">2 Timóteo 2.15</figcaption>
        </figure>
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 font-mono text-[11.5px] text-sidebar-sub">
          <span>Escola de Teologia · Brasa Church</span>
          <span>Dúvidas? Fale com a coordenação</span>
        </div>
      </section>

      <section className="flex flex-grow flex-col">
        <div className="px-6 pt-6 lg:hidden">
          <Brand />
        </div>
        <div className="flex flex-grow items-center justify-center px-6 py-10 lg:p-12">
          <div className="flex w-full max-w-[400px] flex-col gap-7">{children}</div>
        </div>
        {/* Assinatura de quem fez o portal: discreta, mas à vista de todos na entrada. */}
        <p className="m-0 px-6 pb-6 text-center font-mono text-[11px] tracking-[0.04em] text-ink-4">Desenvolvido por Bruno Louzada</p>
      </section>
    </div>
  );
}

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-3.5">
      <span
        aria-hidden="true"
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-[9px] border text-xl font-semibold tracking-[-0.01em]",
          dark ? "border-[#6E5C3A] text-gold-light" : "border-gold text-gold-ink",
        )}
      >
        FT
      </span>
      <span className="flex flex-col gap-0.5">
        <span className={cn("text-[21px] font-semibold tracking-[-0.01em]", dark ? "text-sidebar-title" : "text-foreground")}>
          Formação Teológica
        </span>
        <span className={cn("font-mono text-[11px] uppercase tracking-label", dark ? "text-sidebar-sub" : "text-muted-foreground")}>
          Portal do aluno
        </span>
      </span>
    </div>
  );
}

/* ── Peças das telas de acesso ─────────────────────────────────────── */

export function AccessTitle({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {eyebrow && <span className="font-mono text-[11px] uppercase tracking-label text-gold-ink">{eyebrow}</span>}
      <h1 className="m-0 text-[36px] font-light leading-[1.08] tracking-[-0.03em] sm:text-[44px]">{title}</h1>
      {children && <p className="m-0 text-[15px] leading-[1.55] text-ink-3">{children}</p>}
    </div>
  );
}

export const AccessInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ invalid, className, ...props }, ref) => (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-[50px] w-full rounded-[10px] bg-card px-3.5 text-[15.5px] text-foreground placeholder:text-ink-faint focus:outline-none focus-visible:ring-2 focus-visible:ring-gold",
        invalid ? "border-[1.5px] border-destructive-mid" : "border border-input",
        className,
      )}
      {...props}
    />
  ),
);
AccessInput.displayName = "AccessInput";

export function PasswordInput({
  id,
  value,
  onChange,
  invalid,
  autoComplete,
  label,
  labelAction,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  autoComplete: string;
  label: string;
  labelAction?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13.5px] font-medium">
          {label}
        </label>
        {labelAction}
      </div>
      <div className="relative">
        <AccessInput
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          invalid={invalid}
          className="pr-[84px]"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute right-1.5 top-[7px] h-9 rounded-lg px-2.5 text-[13px] text-ink-3 hover:bg-muted"
          aria-label={show ? "Ocultar senha" : "Mostrar senha"}
        >
          {show ? "Ocultar" : "Mostrar"}
        </button>
      </div>
    </div>
  );
}

export function PrimaryButton({
  busy,
  busyLabel,
  children,
  disabled,
  type = "submit",
  onClick,
}: {
  busy?: boolean;
  busyLabel?: string;
  children: ReactNode;
  disabled?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  if (busy) {
    return (
      <div role="status" className="flex h-[52px] items-center justify-center gap-2.5 rounded-[10px] bg-muted text-[15px] text-ink-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        {busyLabel}
      </div>
    );
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-[52px] w-full items-center justify-center gap-2 rounded-[10px] text-base font-medium transition-colors",
        disabled ? "cursor-not-allowed bg-border text-muted-foreground" : "bg-primary text-primary-foreground hover:bg-primary-hover",
      )}
    >
      {children}
    </button>
  );
}

export function BackLink({ onClick, children = "Voltar para entrar" }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-1 flex h-[34px] items-center gap-1.5 self-start rounded-lg pl-1 pr-2 text-[13.5px] text-ink-3 hover:bg-muted"
    >
      <span aria-hidden="true">←</span>
      {children}
    </button>
  );
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="m-0 rounded-lg bg-destructive-soft px-3.5 py-3 text-sm text-[#6E2A10]">
      {children}
    </p>
  );
}

export function DoneMark() {
  return (
    <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-gold text-accent-foreground">
      <Check className="h-6 w-6" strokeWidth={2.25} />
    </span>
  );
}

export function TextLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="p-0 font-medium text-primary underline underline-offset-2 hover:text-gold-dark">
      {children}
    </button>
  );
}

/** "ana.clara@exemplo.com" → "a•••@exemplo.com" */
export function maskEmail(email: string): string {
  const [user, domain] = email.trim().split("@");
  if (!domain) return email;
  return `${user.charAt(0)}•••@${domain}`;
}

export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/** Mensagens de erro do Supabase traduzidas para o que o aluno entende. */
export function friendlyError(error: unknown): string {
  const raw = String((error as { message?: string })?.message ?? "");
  const code = String((error as { code?: string })?.code ?? "");
  if (/load failed|failed to fetch|networkerror/i.test(raw)) return "Falha de conexão. Verifique sua internet e tente de novo.";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(raw)) return "E-mail ou senha incorretos. Confira e tente de novo.";
  if (code === "same_password" || /different from the old password/i.test(raw)) return "Escolha uma senha diferente da provisória.";
  if (code === "weak_password" || /password should be/i.test(raw)) return "Essa senha é fraca demais. Use pelo menos 6 caracteres.";
  if (code === "over_email_send_rate_limit" || /rate limit|security purposes/i.test(raw))
    return "Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.";
  return "Não foi possível concluir agora. Tente de novo em alguns minutos ou fale com a coordenação.";
}
