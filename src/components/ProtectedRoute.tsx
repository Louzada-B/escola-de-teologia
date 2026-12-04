import { ReactNode } from "react";
import CourseCompletionPage from "@/pages/CourseCompletionPage";
import CohortClosedPage from "@/pages/CohortClosedPage";
import EndShell from "@/components/layout/EndShell";
import { Navigate } from "react-router-dom";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { useAuth } from "@/contexts/AuthContext";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, loading, profile, hasActiveCohort, hasCompletedCohort, hasEligibleCompletion, mustChangePassword } = useAuth();
  const { isImpersonating } = useImpersonation();

  // Still loading auth OR student checks (turma, senha provisória) not finished yet
  if (
    loading ||
    (session && profile?.role === "aluno" && (hasActiveCohort === null || mustChangePassword === null))
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground font-body">Carregando...</div>
      </div>
    );
  }

  if (!session) return <Navigate to="/auth" replace />;

  // Primeiro acesso: com a senha provisória, o aluno só cria a própria senha.
  // Vale para qualquer rota (inclusive quem já estava logado). Não vale para o
  // admin "vendo como aluno", que não pode trocar a senha de ninguém.
  if (profile?.role === "aluno" && mustChangePassword && !isImpersonating) {
    return <Navigate to="/primeiro-acesso" replace />;
  }

  // Aluno sem turma ativa
  if (profile?.role === "aluno" && hasActiveCohort === false) {
    if (hasCompletedCohort) return hasEligibleCompletion ? <CourseCompletionPage /> : <CohortClosedPage />;

    // Sem turma alguma: aguardando a matrícula pela coordenação
    return (
      <EndShell>
        <div className="flex flex-grow items-center justify-center px-5 py-16">
          <div className="flex max-w-md flex-col gap-3">
            <span className="font-mono text-xs uppercase tracking-[0.1em] text-gold-ink">Acesso</span>
            <h1 className="m-0 text-[34px] font-light leading-[1.1] tracking-[-0.03em]">Você ainda não está em uma turma.</h1>
            <p className="m-0 text-base leading-relaxed text-ink-2">
              Se você se inscreveu em uma turma, aguarde a coordenação confirmar a sua matrícula. Depois disso, é só entrar de novo.
            </p>
          </div>
        </div>
      </EndShell>
    );
  }

  return <>{children}</>;
}

export function ProfessorRoute({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground font-body">Carregando...</div>
      </div>
    );
  }

  if (profile?.role !== "professor" && profile?.role !== "admin") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export function AdminRoute({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground font-body">Carregando...</div>
      </div>
    );
  }

  if (profile?.role !== "admin") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
