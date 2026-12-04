import {
  LayoutDashboard,
  BookOpen,
  BookmarkCheck,
  ClipboardList,
  FolderOpen,
  CalendarDays,
  GraduationCap,
  BarChart2,
  Users,
  UserCheck,
  Megaphone,
  CalendarClock,
  Award,
  MessageSquareText,
  School,
  Eye,
  KeyRound,
  Upload,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Só aparece para admin (mesmas permissões da gestão antiga). */
  adminOnly?: boolean;
  /** Só aparece para super admin. */
  superAdminOnly?: boolean;
}

export interface NavGroup {
  /** Sem rótulo = grupo de topo (ex.: Painel). */
  label?: string;
  items: NavItem[];
}

/* ── Aluno ───────────────────────────────────────────────────────────── */

export const STUDENT_NAV: NavGroup[] = [
  { items: [{ to: "/dashboard", label: "Painel", icon: LayoutDashboard }] },
  {
    label: "Estudo",
    items: [
      { to: "/dashboard/aulas", label: "Aulas", icon: BookOpen },
      { to: "/dashboard/leitura", label: "Leitura", icon: BookmarkCheck },
      { to: "/dashboard/questionarios", label: "Questionários", icon: ClipboardList },
      { to: "/dashboard/materiais", label: "Materiais extras", icon: FolderOpen },
    ],
  },
  {
    label: "Turma",
    items: [
      { to: "/dashboard/calendario", label: "Calendário", icon: CalendarDays },
      { to: "/dashboard/tcc", label: "TCC", icon: GraduationCap },
    ],
  },
];

/** Barra inferior do celular (aluno). O resto fica em "Mais". */
export const STUDENT_MOBILE_TABS = [
  "/dashboard",
  "/dashboard/aulas",
  "/dashboard/questionarios",
  "/dashboard/leitura",
];

/* ── Gestão (professor e admin) ──────────────────────────────────────── */

export const GESTAO_NAV: NavGroup[] = [
  {
    label: "Visão geral",
    items: [
      { to: "/gestao", label: "Painel da turma", icon: LayoutDashboard },
      { to: "/gestao/analises", label: "Análises", icon: BarChart2, adminOnly: true },
    ],
  },
  {
    label: "Conteúdo",
    items: [
      { to: "/gestao/aulas", label: "Módulos e aulas", icon: BookOpen },
      { to: "/gestao/questionarios", label: "Questionários", icon: ClipboardList },
      { to: "/gestao/materiais", label: "Materiais extras", icon: FolderOpen },
    ],
  },
  {
    label: "Turma",
    items: [
      { to: "/gestao/alunos", label: "Alunos", icon: Users, adminOnly: true },
      { to: "/gestao/presenca", label: "Presença", icon: UserCheck },
      { to: "/gestao/leituras", label: "Leituras", icon: BookmarkCheck },
      { to: "/gestao/tcc", label: "TCC", icon: GraduationCap },
    ],
  },
  {
    label: "Comunicação",
    items: [
      { to: "/gestao/avisos", label: "Avisos", icon: Megaphone },
      { to: "/gestao/eventos", label: "Eventos", icon: CalendarClock },
    ],
  },
  {
    label: "Fim do curso",
    items: [
      { to: "/gestao/certificados", label: "Certificados", icon: Award, adminOnly: true },
      { to: "/gestao/avaliacoes", label: "Avaliações", icon: MessageSquareText, adminOnly: true },
    ],
  },
  {
    label: "Configuração",
    items: [
      { to: "/gestao/turmas", label: "Turmas", icon: School },
      // "Ver como aluno" usa a troca de sessão que já existe na lista de alunos (só admin).
      { to: "/gestao/ver-como-aluno", label: "Ver como aluno", icon: Eye, adminOnly: true },
      // Decidido em 04/12: Senhas temporárias vai para dentro de Alunos (sai do menu
      // quando a tela nova de Alunos entrar); Importar dados fica aqui. Livros e
      // Testemunhos saíram do portal.
      { to: "/gestao/senhas-temporarias", label: "Senhas temporárias", icon: KeyRound, superAdminOnly: true },
      { to: "/gestao/importar", label: "Importar dados", icon: Upload },
    ],
  },
];

export const GESTAO_MOBILE_TABS = ["/gestao", "/gestao/alunos", "/gestao/presenca", "/gestao/tcc"];

/* ── Utilitários ─────────────────────────────────────────────────────── */

export function filterNav(groups: NavGroup[], isAdmin: boolean, isSuperAdmin: boolean): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (!i.adminOnly || isAdmin) && (!i.superAdminOnly || isSuperAdmin)),
    }))
    .filter((g) => g.items.length > 0);
}

export function findNavItem(groups: NavGroup[], pathname: string): NavItem | undefined {
  const all = groups.flatMap((g) => g.items);
  return all.find((i) => i.to === pathname);
}

/** Item ativo: igual ao caminho, ou prefixo dele (exceto as raízes /dashboard e /gestao). */
export function isActive(itemTo: string, pathname: string): boolean {
  if (itemTo === "/dashboard" || itemTo === "/gestao") return pathname === itemTo;
  return pathname === itemTo || pathname.startsWith(itemTo + "/");
}
