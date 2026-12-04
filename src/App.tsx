import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { CohortProvider } from "@/contexts/CohortContext";
import { ImpersonationProvider } from "@/contexts/ImpersonationContext";
import { ProtectedRoute, ProfessorRoute, AdminRoute } from "@/components/ProtectedRoute";
import AppShell from "@/components/layout/AppShell";
import LoginPage from "./pages/acesso/LoginPage";
import CreatePasswordPage from "./pages/acesso/CreatePasswordPage";
import DashboardHome from "./pages/DashboardHome";
import LessonsPage from "./pages/LessonsPage";
import ReadingPage from "./pages/ReadingPage";
import CalendarPage from "./pages/CalendarPage";
import QuizzesPage from "./pages/QuizzesPage";
import ProfilePage from "./pages/ProfilePage";
import GestaoAnalises from "./pages/gestao/GestaoAnalises";
import GestaoAulas from "./pages/gestao/GestaoAulas";
import GestaoQuestionarios from "./pages/gestao/GestaoQuestionarios";
import GestaoMateriais from "./pages/gestao/GestaoMateriais";
import GestaoAlunos from "./pages/gestao/GestaoAlunos";
import GestaoPresenca from "./pages/gestao/GestaoPresenca";
import GestaoLeituras from "./pages/gestao/GestaoLeituras";
import GestaoTCC from "./pages/gestao/GestaoTCC";
import GestaoAvisos from "./pages/gestao/GestaoAvisos";
import GestaoAvaliacoes from "./pages/gestao/GestaoAvaliacoes";
import GestaoTurmas from "./pages/gestao/GestaoTurmas";
import EvaluationPage from "./pages/EvaluationPage";
import ExtraMaterialsPage from "./pages/ExtraMaterialsPage";
import TCCPage from "./pages/TCCPage";
import NotFound from "./pages/NotFound";
import GestaoHome from "./pages/gestao/GestaoHome";
import GestaoSection from "./pages/gestao/GestaoSection";

const queryClient = new QueryClient();

/** Área do aluno: login obrigatório + estrutura do aluno. */
const Aluno = ({ children }: { children: ReactNode }) => (
  <ProtectedRoute>
    <AppShell area="aluno">{children}</AppShell>
  </ProtectedRoute>
);

/** Área de gestão: professor ou admin + estrutura da gestão. */
const Gestao = ({ children, adminOnly = false }: { children: ReactNode; adminOnly?: boolean }) => (
  <ProtectedRoute>
    <ProfessorRoute>
      <AppShell area="gestao">{adminOnly ? <AdminRoute>{children}</AdminRoute> : children}</AppShell>
    </ProfessorRoute>
  </ProtectedRoute>
);

/** Professor e admin têm um painel próprio; o aluno fica no Painel do aluno. */
function HomeByRole() {
  const { profile } = useAuth();
  if (profile?.role === "professor" || profile?.role === "admin") return <Navigate to="/gestao" replace />;
  return <DashboardHome />;
}

// Rota nova da gestão → aba da gestão antiga, até cada tela ser redesenhada.
const GESTAO_SECTIONS: { path: string; section: string; adminOnly?: boolean }[] = [
  { path: "importar", section: "import" },
];

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <AuthProvider>
        <CohortProvider>
          <ImpersonationProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <Routes>
                {/* O endereço principal abre direto o login (a página pública saiu). */}
                <Route path="/" element={<Navigate to="/auth" replace />} />
                <Route path="/auth" element={<LoginPage />} />
                {/* Primeiro acesso: o guarda de rotas manda para cá quem ainda tem a senha provisória. */}
                <Route path="/primeiro-acesso" element={<CreatePasswordPage mode="primeiro" />} />
                {/* Link de "Esqueci minha senha" (e convites antigos por link). */}
                <Route path="/definir-senha" element={<CreatePasswordPage mode="link" />} />

                {/* Aluno */}
                <Route path="/dashboard" element={<Aluno><HomeByRole /></Aluno>} />
                <Route path="/dashboard/aulas" element={<Aluno><LessonsPage /></Aluno>} />
                <Route path="/dashboard/leitura" element={<Aluno><ReadingPage /></Aluno>} />
                <Route path="/dashboard/questionarios" element={<Aluno><QuizzesPage /></Aluno>} />
                <Route path="/dashboard/materiais" element={<Aluno><ExtraMaterialsPage /></Aluno>} />
                <Route path="/dashboard/calendario" element={<Aluno><CalendarPage /></Aluno>} />
                <Route path="/dashboard/tcc" element={<Aluno><TCCPage /></Aluno>} />
                <Route path="/dashboard/perfil" element={<Aluno><ProfilePage /></Aluno>} />
                {/* Avaliação do curso: fora do menu, só abre no fim do curso (vira parte da Conclusão). */}
                <Route path="/dashboard/avaliacao" element={<Aluno><EvaluationPage /></Aluno>} />

                {/* Telas que saíram no redesign: endereços antigos (links, e-mails, notificações) vão para o Painel. */}
                <Route path="/dashboard/avisos" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard/presenca" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard/livros" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard/testemunhos" element={<Navigate to="/dashboard" replace />} />

                {/* Gestão */}
                <Route path="/gestao" element={<Gestao><GestaoHome /></Gestao>} />
                <Route path="/gestao/analises" element={<Gestao adminOnly><GestaoAnalises /></Gestao>} />
                <Route path="/gestao/perfil" element={<Gestao><ProfilePage /></Gestao>} />
                <Route path="/gestao/aulas" element={<Gestao><GestaoAulas /></Gestao>} />
                <Route path="/gestao/questionarios" element={<Gestao><GestaoQuestionarios /></Gestao>} />
                <Route path="/gestao/materiais" element={<Gestao><GestaoMateriais /></Gestao>} />
                <Route path="/gestao/alunos" element={<Gestao adminOnly><GestaoAlunos /></Gestao>} />
                <Route path="/gestao/presenca" element={<Gestao><GestaoPresenca /></Gestao>} />
                <Route path="/gestao/leituras" element={<Gestao><GestaoLeituras /></Gestao>} />
                <Route path="/gestao/tcc" element={<Gestao><GestaoTCC /></Gestao>} />
                <Route path="/gestao/avisos" element={<Gestao><GestaoAvisos /></Gestao>} />
                <Route path="/gestao/avaliacoes" element={<Gestao adminOnly><GestaoAvaliacoes /></Gestao>} />
                <Route path="/gestao/turmas" element={<Gestao><GestaoTurmas /></Gestao>} />
                <Route path="/gestao/ver-como-aluno" element={<Navigate to="/gestao/alunos" replace />} />
                {/* Senhas temporárias agora ficam dentro de Alunos (decidido em 04/12). */}
                <Route path="/gestao/senhas-temporarias" element={<Navigate to="/gestao/alunos?filtro=senha" replace />} />
                {/* Eventos saiu do menu (04/12): aulas e prazos já entram sozinhos no calendário; a formatura fica em Turmas. */}
                <Route path="/gestao/eventos" element={<Navigate to="/gestao/turmas" replace />} />
                {/* Sem certificado digital (04/12): o impresso é entregue na formatura. Quem concluiu está em Análises. */}
                <Route path="/gestao/certificados" element={<Navigate to="/gestao/analises" replace />} />
                {GESTAO_SECTIONS.map((s) => (
                  <Route
                    key={s.path}
                    path={`/gestao/${s.path}`}
                    element={<Gestao adminOnly={s.adminOnly}><GestaoSection section={s.section} /></Gestao>}
                  />
                ))}
                {/* Endereços antigos da gestão */}
                <Route path="/dashboard/professor" element={<Navigate to="/gestao" replace />} />
                <Route path="/dashboard/analises" element={<Navigate to="/gestao/analises" replace />} />

                <Route path="*" element={<NotFound />} />
              </Routes>
            </BrowserRouter>
          </ImpersonationProvider>
        </CohortProvider>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
