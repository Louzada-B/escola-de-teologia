import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";

/** Moldura das telas de fim de curso: só a marca e "Sair", sem o menu do portal. */
export default function EndShell({ children }: { children: ReactNode }) {
  const { signOut } = useAuth();
  const { isImpersonating, impersonatedName, stopImpersonation } = useImpersonation();
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {isImpersonating && (
        <div className="flex items-center justify-between gap-3 bg-gold-tint px-5 py-2.5 text-[13.5px] text-ink-2 sm:px-16">
          <span>
            Você está vendo o portal como <strong className="font-semibold">{impersonatedName}</strong>
          </span>
          <button type="button" onClick={() => void stopImpersonation()} className="font-medium text-primary underline underline-offset-2">
            Voltar para a gestão
          </button>
        </div>
      )}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-border px-5 sm:h-[72px] sm:px-16">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-gold-line text-[17px] font-medium tracking-[0.02em] text-gold-ink">
            FT
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em] sm:text-lg">Formação Teológica</span>
        </div>
        {!isImpersonating && (
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        )}
      </header>
      {children}
    </div>
  );
}
