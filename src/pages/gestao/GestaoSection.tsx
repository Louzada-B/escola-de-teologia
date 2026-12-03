import { useAuth } from "@/contexts/AuthContext";
import { SectionContent } from "@/pages/ProfessorPage";

/**
 * Ponte temporária: cada rota nova da gestão (/gestao/...) mostra a tela antiga
 * correspondente até ela ser redesenhada (Fase 4). Quando uma tela nova ficar
 * pronta, a rota passa a apontar para ela e o item sai daqui.
 */
export default function GestaoSection({ section }: { section: string }) {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="page-container">
      <SectionContent value={section} userId={user.id} />
    </div>
  );
}
