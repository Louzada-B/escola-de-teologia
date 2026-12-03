import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { GESTAO_NAV, filterNav } from "@/components/layout/navConfig";

/**
 * Painel da turma: provisório. O desenho final (GestaoPainel) entra na Fase 4.
 * Por enquanto serve de índice para as telas da gestão.
 */
export default function GestaoHome() {
  const { profile } = useAuth();
  const { selectedCohort } = useCohort();
  const groups = filterNav(GESTAO_NAV, profile?.role === "admin", profile?.is_super_admin === true).filter(
    (g) => g.label !== "Visão geral",
  );
  const first = (profile?.full_name || "").split(" ")[0];

  return (
    <PageBody>
      <PageHeader
        eyebrow={selectedCohort ? selectedCohort.name : "Gestão"}
        title={first ? `Olá, ${first}.` : "Gestão"}
        description="O painel da turma está sendo redesenhado. Enquanto isso, use os atalhos abaixo."
      />
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <section key={g.label} className="rounded-xl border border-border bg-card px-6 pb-2 pt-5">
            <span className="font-mono text-[11px] uppercase tracking-label text-gold-ink">{g.label}</span>
            <ul className="mt-3">
              {g.items.map((i) => (
                <li key={i.to} className="border-t border-line-soft">
                  <Link to={i.to} className="flex h-12 items-center gap-3 text-[15px] hover:text-gold-dark">
                    <i.icon className="h-[18px] w-[18px] text-ink-4" strokeWidth={1.75} />
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageBody>
  );
}
