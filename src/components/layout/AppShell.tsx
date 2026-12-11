import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Check, ChevronsUpDown, LogOut, MoreHorizontal, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import NotificationBell from "@/components/NotificationBell";
import InboxDrawer from "@/components/inbox/InboxDrawer";
import { InboxProvider } from "@/contexts/InboxContext";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  GESTAO_MOBILE_TABS,
  GESTAO_NAV,
  STUDENT_MOBILE_TABS,
  STUDENT_NAV,
  filterNav,
  findNavItem,
  isActive,
  type NavGroup,
} from "./navConfig";

type Area = "aluno" | "gestao";

function initials(name: string | null | undefined): string {
  return (name || "?")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const fmtShort = (d: string) => {
  const [y, m] = d.split("-");
  return `${m}/${y.slice(2)}`;
};

/* ── Peças ─────────────────────────────────────────────────────────── */

function Monogram({ dark = true, size = 38 }: { dark?: boolean; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg border font-medium tracking-[0.02em]",
        dark ? "border-[#6E5C3A] text-gold-light" : "border-gold text-gold-ink",
        size >= 36 ? "text-[18px]" : "text-[15px]",
      )}
    >
      FT
    </span>
  );
}

function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("font-mono text-[10.5px] uppercase tracking-label", className)}>{children}</span>
  );
}

function NavLinks({ groups, pathname, onNavigate, compact }: { groups: NavGroup[]; pathname: string; onNavigate?: () => void; compact?: boolean }) {
  return (
    <>
      {groups.map((group, gi) => (
        <div key={group.label ?? gi} className={cn("flex flex-col gap-0.5", compact && gi > 0 && "border-t border-sidebar-border pt-2.5")}>
          {group.label && !compact && <Eyebrow className="px-3 pb-1.5 text-sidebar-muted">{group.label}</Eyebrow>}
          {group.items.map((item) => {
            const active = isActive(item.to, pathname);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                aria-label={compact ? item.label : undefined}
                title={compact ? item.label : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-lg text-sm transition-colors",
                  compact ? "justify-center px-0" : "px-3",
                  active
                    ? "bg-sidebar-accent font-medium text-white"
                    : "text-sidebar-foreground hover:bg-sidebar-hover hover:text-white",
                )}
              >
                <item.icon
                  className={cn("h-[18px] w-[18px] shrink-0", active && "text-sidebar-primary")}
                  strokeWidth={1.75}
                />
                {!compact && item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function CohortSwitcher({ compact }: { compact?: boolean }) {
  const { cohorts, selectedCohort, setSelectedCohortId } = useCohort();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            aria-label={`Trocar turma (${selectedCohort?.name ?? "nenhuma"})`}
            title={selectedCohort?.name ?? "Trocar turma"}
            className="mx-auto mb-3.5 flex h-10 w-10 items-center justify-center rounded-lg border border-sidebar-raised-border bg-sidebar-raised text-sidebar-icon"
          >
            <ChevronsUpDown className="h-4 w-4" />
          </button>
        ) : (
        <button
          type="button"
          aria-label="Trocar turma"
          className="mx-1 mb-3.5 flex h-11 items-center gap-2.5 rounded-lg border border-sidebar-raised-border bg-sidebar-raised px-3 text-left text-sidebar-title"
        >
          <span className="flex min-w-0 flex-grow flex-col">
            <span className="font-mono text-[9.5px] uppercase tracking-label text-sidebar-sub">Turma</span>
            <span className="truncate text-[13.5px] font-medium">{selectedCohort?.name ?? "Todas as turmas"}</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-sidebar-icon" />
        </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[280px] rounded-[10px] border-border p-1.5">
        <div role="listbox" aria-label="Turmas" className="flex flex-col">
          {cohorts.map((c) => {
            const sel = c.id === selectedCohort?.id;
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={sel}
                onClick={() => {
                  setSelectedCohortId(c.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left",
                  sel ? "bg-muted" : "hover:bg-subtle",
                )}
              >
                <span className="flex flex-grow flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground">{c.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {c.is_active ? "Em andamento" : "Encerrada"} · {fmtShort(c.start_date)} a {fmtShort(c.end_date)}
                  </span>
                </span>
                {sel && <Check className="h-4 w-4 text-gold-ink" />}
              </button>
            );
          })}
          <Link
            to="/gestao/turmas"
            onClick={() => setOpen(false)}
            className="mt-1 border-t border-line-soft px-3 pb-1.5 pt-2.5 text-[13px] font-medium text-primary hover:text-gold-dark"
          >
            Gerenciar turmas →
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ProfileRow({ to, onNavigate, compact }: { to: string; onNavigate?: () => void; compact?: boolean }) {
  const { profile, signOut } = useAuth();
  const avatar = (profile as { avatar_url?: string | null } | null)?.avatar_url;
  if (compact)
    return (
      <div className="flex flex-col items-center gap-2 border-t border-sidebar-border pt-3">
        <Link to={to} aria-label="Meu perfil" title="Meu perfil" className="rounded-full p-0.5 hover:bg-sidebar-hover">
          {avatar ? (
            <img src={avatar} alt="" className="h-[34px] w-[34px] rounded-full object-cover" />
          ) : (
            <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-gold text-[12.5px] font-semibold text-accent-foreground">
              {initials(profile?.full_name || profile?.email)}
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={signOut}
          aria-label="Sair"
          title="Sair"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-sidebar-icon hover:bg-sidebar-hover hover:text-white"
        >
          <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} />
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-2.5 border-t border-sidebar-border px-2 pt-3">
      <Link to={to} onClick={onNavigate} className="flex min-w-0 flex-grow items-center gap-2.5 rounded-lg p-1 hover:bg-sidebar-hover">
        {avatar ? (
          <img src={avatar} alt="" className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-gold text-[12.5px] font-semibold text-accent-foreground">
            {initials(profile?.full_name || profile?.email)}
          </span>
        )}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13.5px] text-sidebar-title">{profile?.full_name || profile?.email}</span>
          <span className="text-xs text-sidebar-sub">Meu perfil</span>
        </span>
      </Link>
      <button
        type="button"
        onClick={signOut}
        aria-label="Sair"
        title="Sair"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sidebar-border text-sidebar-icon hover:bg-sidebar-hover hover:text-white"
      >
        <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} />
      </button>
    </div>
  );
}

/* ── Shell ─────────────────────────────────────────────────────────── */

/** Menu lateral com rolagem: em tela baixa, um degradê no pé mostra que há mais itens. */
function ScrollNav({ label, gap, children }: { label: string; gap: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  return (
    <div className="relative flex min-h-0 flex-grow flex-col">
      <nav ref={ref} aria-label={label} className={cn("flex min-h-0 flex-grow flex-col overflow-y-auto sidebar-scroll", gap)}>
        {children}
      </nav>
      {more && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-sidebar to-transparent" />}
    </div>
  );
}

export default function AppShell({ area, children }: { area: Area; children: ReactNode }) {
  return (
    <InboxProvider>
      <AppShellFrame area={area}>{children}</AppShellFrame>
      <InboxDrawer />
    </InboxProvider>
  );
}

function AppShellFrame({ area, children }: { area: Area; children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const { selectedCohort } = useCohort();
  const { isImpersonating, impersonatedName, stopImpersonation } = useImpersonation();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  // Menu lateral recolhido (só no computador): começa aberto e o portal lembra a escolha.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("ft:menuRecolhido") === "1";
    } catch {
      return false;
    }
  });
  const toggleMenu = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("ft:menuRecolhido", c ? "0" : "1");
      } catch {
        /* navegador sem armazenamento: vale só nesta visita */
      }
      return !c;
    });

  const isAdmin = profile?.role === "admin";
  const isSuperAdmin = profile?.is_super_admin === true;
  const groups = filterNav(area === "aluno" ? STUDENT_NAV : GESTAO_NAV, isAdmin, isSuperAdmin);
  const allItems = groups.flatMap((g) => g.items);
  const tabPaths = area === "aluno" ? STUDENT_MOBILE_TABS : GESTAO_MOBILE_TABS;
  const tabs = tabPaths.map((p) => allItems.find((i) => i.to === p)).filter((i): i is NonNullable<typeof i> => !!i);
  const moreGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !tabPaths.includes(i.to)) }))
    .filter((g) => g.items.length > 0);

  const profilePath = area === "aluno" ? "/dashboard/perfil" : "/gestao/perfil";
  const current =
    findNavItem(groups, pathname)?.label ?? (pathname === profilePath ? "Meu perfil" : area === "aluno" ? "Painel" : "Gestão");
  const moreActive = !tabs.some((t) => isActive(t.to, pathname));

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="flex min-h-0 flex-1">
        {/* Menu lateral (desktop): fixo na tela; só a lista de itens rola se faltar espaço.
            Fixo e não "sticky": as gavetas (avisos, leitura) travam a rolagem da página ao abrir,
            e um menu sticky voltava para o topo do documento, como se a página tivesse rolado. */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 hidden flex-col bg-sidebar pb-5 pt-7 text-sidebar-foreground lg:flex",
            collapsed ? "w-[76px] px-3" : "w-[248px] px-4",
          )}
        >
          <div className={cn("flex items-center gap-3", collapsed ? "justify-center" : "px-2", area === "aluno" ? "pb-7" : "pb-3.5")}>
            <Monogram />
            <div className={cn("flex flex-col gap-0.5", collapsed && "hidden")}>
              <span className="text-[18px] font-semibold leading-[1.1] tracking-[-0.01em] text-sidebar-title">Formação Teológica</span>
              <Eyebrow className={area === "aluno" ? "text-sidebar-sub" : "text-sidebar-primary"}>
                {area === "aluno" ? "Portal do aluno" : "Gestão"}
              </Eyebrow>
            </div>
          </div>

          {area === "gestao" && <CohortSwitcher compact={collapsed} />}

          <ScrollNav label={area === "aluno" ? "Menu principal" : "Menu de gestão"} gap={collapsed ? "gap-2.5" : area === "aluno" ? "gap-[22px]" : "gap-2.5"}>
            <NavLinks groups={groups} pathname={pathname} compact={collapsed} />
          </ScrollNav>

          {area === "aluno" && selectedCohort && !collapsed && (
            <div className="mt-4 flex flex-col gap-1 border-t border-sidebar-border px-3 py-4">
              <Eyebrow className="text-sidebar-muted">Turma</Eyebrow>
              <span className="text-sm font-medium text-sidebar-title">{selectedCohort.name}</span>
            </div>
          )}
          <div className={cn(area === "gestao" && "mt-3")}>
            <ProfileRow to={profilePath} compact={collapsed} />
          </div>
          {/* Assinatura do portal: aparece só com o mouse em cima, como no portal antigo. */}
          {!collapsed && (
            <p className="m-0 cursor-default select-none px-3 pt-2 text-[10px] text-sidebar-foreground opacity-0 transition-opacity duration-500 hover:opacity-40">
              Desenvolvido por Bruno Louzada
            </p>
          )}
        </aside>

        <div className={cn("flex min-w-0 flex-1 flex-col", collapsed ? "lg:pl-[76px]" : "lg:pl-[248px]")}>
          {isImpersonating && (
            <div className="z-50 flex shrink-0 items-center justify-between gap-3 border-b border-gold-line bg-gold-tint px-4 py-2 text-sm text-foreground">
              <span>
                Você está vendo o portal como <strong className="font-semibold">{impersonatedName}</strong>
              </span>
              <button type="button" onClick={() => stopImpersonation()} className="shrink-0 font-medium text-primary hover:text-gold-dark">
                Voltar para a gestão
              </button>
            </div>
          )}

          {/* Cabeçalho desktop */}
          <header className="hidden h-16 shrink-0 items-center justify-between border-b border-border pl-2 pr-14 lg:flex">
            <div className="flex items-center gap-2.5 font-mono text-xs tracking-[0.04em] text-muted-foreground">
              <button
                type="button"
                onClick={toggleMenu}
                aria-label={collapsed ? "Abrir o menu" : "Recolher o menu"}
                aria-expanded={!collapsed}
                title={collapsed ? "Abrir o menu" : "Recolher o menu"}
                className="mr-3 flex h-9 w-9 items-center justify-center rounded-lg text-ink-3 hover:bg-secondary hover:text-foreground"
              >
                {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.75} />}
              </button>
              <span>{area === "aluno" ? "Portal" : "Gestão"}</span>
              <span className="text-[#B8B3A7]">/</span>
              <span className="text-foreground">{current}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <NotificationBell />
            </div>
          </header>

          {/* Cabeçalho celular */}
          <header className="sticky top-0 z-10 flex h-[58px] shrink-0 items-center justify-between gap-3 border-b border-border bg-background pl-5 pr-2 lg:hidden">
            <div className="flex min-w-0 items-center gap-3">
              <Monogram dark={false} size={32} />
              <span className="truncate text-[17px] font-semibold tracking-[-0.01em]">{current}</span>
            </div>
            <NotificationBell />
          </header>

          <main className="min-w-0 flex-1 pb-[76px] lg:pb-0">{children}</main>
        </div>
      </div>

      {/* Barra inferior (celular) */}
      <nav
        aria-label="Menu principal"
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-sidebar-border bg-sidebar px-1 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden"
      >
        {tabs.map((t) => {
          const active = isActive(t.to, pathname);
          return (
            <Link
              key={t.to}
              to={t.to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1",
                active ? "text-white" : "text-sidebar-icon",
              )}
            >
              {active && <span className="absolute left-1/2 top-0 h-0.5 w-6 -translate-x-1/2 rounded-b-sm bg-gold" />}
              <t.icon className="h-5 w-5" strokeWidth={1.75} />
              <span className={cn("max-w-full truncate text-[11px]", active && "font-medium")}>
                {t.label === "Painel da turma" ? "Painel" : t.label}
              </span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
          className={cn(
            "relative flex h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1",
            moreActive ? "text-white" : "text-sidebar-icon",
          )}
        >
          {moreActive && <span className="absolute left-1/2 top-0 h-0.5 w-6 -translate-x-1/2 rounded-b-sm bg-gold" />}
          <MoreHorizontal className="h-5 w-5" strokeWidth={1.75} />
          <span className="text-[11px]">Mais</span>
        </button>
      </nav>

      {/* "Mais" (celular): tela cheia com o resto do menu, perfil e Sair */}
      {moreOpen && (
        <div role="dialog" aria-modal="true" aria-label="Mais opções" className="fixed inset-0 z-40 flex flex-col bg-background lg:hidden">
          <div className="flex h-[58px] shrink-0 items-center justify-between border-b border-border pl-5 pr-2">
            <span className="text-[17px] font-semibold">Mais</span>
            <button type="button" onClick={() => setMoreOpen(false)} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-10 pt-5">
            <Link
              to={profilePath}
              onClick={() => setMoreOpen(false)}
              className="mb-6 flex items-center gap-3 rounded-xl border border-border bg-card p-4"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold text-sm font-semibold text-accent-foreground">
                {initials(profile?.full_name || profile?.email)}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[15px] font-semibold">{profile?.full_name || profile?.email}</span>
                <span className="text-[13px] text-muted-foreground">{selectedCohort?.name ?? "Meu perfil"}</span>
              </span>
            </Link>
            {area === "gestao" && (
              <div className="mb-6 rounded-xl bg-sidebar p-3">
                <CohortSwitcher />
              </div>
            )}
            {moreGroups.map((g, gi) => (
              <div key={g.label ?? gi} className="mb-6">
                {g.label && <Eyebrow className="mb-2 block text-muted-foreground">{g.label}</Eyebrow>}
                <div className="overflow-hidden rounded-xl border border-border bg-card">
                  {g.items.map((i, ii) => (
                    <Link
                      key={i.to}
                      to={i.to}
                      onClick={() => setMoreOpen(false)}
                      className={cn("flex h-[52px] items-center gap-3 px-4 text-[15px]", ii > 0 && "border-t border-line-soft")}
                    >
                      <i.icon className="h-5 w-5 text-ink-4" strokeWidth={1.75} />
                      {i.label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                signOut();
              }}
              className="flex h-[52px] w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-[15px] text-destructive"
            >
              <LogOut className="h-5 w-5" strokeWidth={1.75} />
              Sair
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
