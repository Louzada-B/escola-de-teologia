import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Copy, Eye, Loader2, MessageCircle, Plus, Search, Send, Upload } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import SidePanel from "@/components/layout/SidePanel";
import { useGestaoPainel, type PStudent } from "@/hooks/useGestaoPainel";
import { MIN_PCT, MIN_SPECIAL } from "@/lib/completion";
import { clock, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Gestão · Alunos (só admin). Situação vem do Auth (students-status): quem nunca
 * entrou aparece como "Convite pendente". A senha provisória (tabela pass) aparece
 * na ficha do aluno e no filtro "Sem senha própria", só para o super admin.
 */

type Status = Record<string, { confirmed_at: string | null; last_sign_in_at: string | null }>;
type Temp = { user_id: string; pass_temp: string };
type Filter = "todos" | "ativos" | "pendentes" | "risco" | "senha";
type Row = { name: string; email: string; err?: string };

const TCC_LABEL: Record<PStudent["tcc"], string> = {
  none: "Não enviado",
  pending: "Aguardando",
  changes_requested: "Com ajustes",
  approved: "Aprovado",
  rejected: "Reprovado",
};
const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function lastAccess(iso: string | null | undefined) {
  if (!iso) return "nunca entrou";
  const d = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return `hoje, ${clock(d)}`;
  if (days === 1) return "ontem";
  return ddmm(d);
}

function waLink(phone: string | null, text: string) {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(text)}`;
}

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

export default function GestaoAlunos() {
  const { profile } = useAuth();
  const { cohorts, selectedCohort } = useCohort();
  const { startImpersonation } = useImpersonation();
  const [params, setParams] = useSearchParams();
  const superAdmin = profile?.is_super_admin === true;
  const { data: p, loading } = useGestaoPainel();
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [temps, setTemps] = useState<Map<string, string>>(new Map());
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<string | null>(null);
  const [showTemp, setShowTemp] = useState(false);
  const [invite, setInvite] = useState<null | "um" | "planilha">(null);
  const [form, setForm] = useState({ name: "", email: "", cohort: "" });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const filter = (["todos", "ativos", "pendentes", "risco", "senha"].includes(params.get("filtro") || "") ? params.get("filtro") : "todos") as Filter;

  const loadAuth = useCallback(async () => {
    const [st, tp] = await Promise.all([
      supabase.functions.invoke("students-status"),
      superAdmin ? supabase.functions.invoke("list-temp-passwords") : Promise.resolve({ data: { items: [] }, error: null }),
    ]);
    if (st.error) toast.error("Não foi possível ler a situação dos alunos", { description: st.error.message });
    setStatus((st.data?.statuses as Status) ?? {});
    setTemps(new Map(((tp.data?.items || []) as Temp[]).map((t) => [t.user_id, t.pass_temp])));
  }, [superAdmin]);
  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  const closed = selectedCohort ? !selectedCohort.is_active : false;
  const active = (s: PStudent) => !!status?.[s.id]?.last_sign_in_at;
  const tests: Record<Filter, (s: PStudent) => boolean> = {
    todos: () => true,
    ativos: (s) => (closed ? s.eligible : active(s)),
    pendentes: (s) => !!status && !active(s),
    risco: (s) => active(s) && s.pres < MIN_PCT,
    senha: (s) => temps.has(s.id),
  };
  const all = p?.students ?? [];
  const list = useMemo(() => {
    const term = fold(q.trim());
    return all.filter(tests[filter]).filter((s) => !term || fold(`${s.name} ${s.email ?? ""}`).includes(term));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, filter, q, status, temps, closed]);

  const selPending = all.filter((s) => sel.has(s.id) && status && !active(s));
  const d = detail ? all.find((s) => s.id === detail) : undefined;

  function setFilter(f: Filter) {
    const n = new URLSearchParams(params);
    if (f === "todos") n.delete("filtro");
    else n.set("filtro", f);
    setParams(n, { replace: true });
    setSel(new Set());
  }

  async function inviteStudents(list: { email: string; full_name: string; cohort_id: string }[]) {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("invite-student", { body: { students: list } });
    setBusy(false);
    if (error) {
      toast.error("Não foi possível enviar", { description: error.message });
      return null;
    }
    const res = data as { successCount: number; errorCount: number; results: { email: string; success: boolean; error?: string; returning?: boolean }[] };
    // "returning": já tinha conta (ex.: não concluiu e recomeça). Entra na turma com a senha de sempre.
    const back = res.results.filter((r) => r.success && r.returning).length;
    const backNote = back
      ? ` ${back === 1 ? "1 aluno já tinha conta: entrou na turma com a senha de sempre e recebeu um aviso por e-mail." : `${back} alunos já tinham conta: entraram na turma com a senha de sempre e receberam um aviso por e-mail.`}`
      : "";
    if (res.errorCount) {
      const first = res.results.find((r) => !r.success);
      toast.warning(`${res.successCount} enviado(s), ${res.errorCount} com erro`, { description: (first ? `${first.email}: ${first.error}` : "") + backNote });
    } else if (back === res.successCount) {
      toast.success(back === 1 ? "Aluno incluído na turma" : `${back} alunos incluídos na turma`, { description: backNote.trim() });
    } else {
      toast.success(list.length === 1 ? "Convite enviado" : `${res.successCount} convites enviados`, {
        description: "O aluno recebe a senha provisória e o link de acesso por e-mail." + backNote,
      });
    }
    // A lista de alunos da turma vem do cache do menu de turmas; sem invalidar,
    // o aluno recém-convidado só aparecia depois de recarregar a página.
    // O painel recarrega sozinho quando a lista muda (chamar reload aqui usaria a lista antiga).
    await Promise.all([qc.invalidateQueries({ queryKey: ["cohort-students"] }), loadAuth()]);
    return res;
  }

  async function resend(students: PStudent[]) {
    if (!selectedCohort) return toast.error("Escolha a turma no menu para reenviar.");
    await inviteStudents(students.map((s) => ({ email: s.email || "", full_name: s.name, cohort_id: selectedCohort.id })));
    setSel(new Set());
  }

  async function sendOne() {
    if (!form.name.trim() || !isEmail(form.email) || !form.cohort) return toast.error("Preencha nome, e-mail válido e turma.");
    const r = await inviteStudents([{ email: form.email.trim().toLowerCase(), full_name: form.name.trim(), cohort_id: form.cohort }]);
    if (r && !r.errorCount) setForm({ ...form, name: "", email: "" });
  }

  async function readSheet(file: File) {
    const wb = XLSX.read(await file.arrayBuffer());
    const ws = wb.Sheets[wb.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
    const key = (o: Record<string, unknown>, names: string[]) => {
      const k = Object.keys(o).find((x) => names.includes(fold(x).replace(/[^a-z]/g, "")));
      return k ? String(o[k]).trim() : "";
    };
    const seen = new Set<string>();
    const out: Row[] = raw.map((o) => {
      const name = key(o, ["nome", "nomecompleto", "fullname", "name"]);
      const email = key(o, ["email", "e-mail", "mail"]).toLowerCase();
      let err: string | undefined;
      if (!isEmail(email)) err = "e-mail inválido";
      else if (seen.has(email)) err = "e-mail repetido";
      else if (!name) err = "falta o nome";
      seen.add(email);
      return { name, email, err };
    });
    setFileName(file.name);
    setRows(out);
  }

  function template() {
    const ws = XLSX.utils.aoa_to_sheet([
      ["nome", "email"],
      ["Ana Clara Mendes", "ana@exemplo.com"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Alunos");
    XLSX.writeFile(wb, "modelo_alunos.xlsx");
  }

  async function impersonate(s: PStudent) {
    const { error } = await startImpersonation(s.id);
    // Em caso de sucesso, o contexto já leva para /dashboard.
    if (error) toast.error("Não foi possível abrir como aluno", { description: error });
  }

  const activeCohorts = cohorts.filter((c) => c.is_active);
  const counts = Object.fromEntries((Object.keys(tests) as Filter[]).map((f) => [f, all.filter(tests[f]).length])) as Record<Filter, number>;
  const chips: [Filter, string][] = [
    ["todos", "Todos"],
    ["ativos", closed ? "Concluíram" : "Ativos"],
    ["pendentes", "Convite pendente"],
    ["risco", "Abaixo de 75%"],
    ...(superAdmin ? ([["senha", "Sem senha própria"]] as [Filter, string][]) : []),
  ];

  return (
    <PageBody>
      <PageHeader
        eyebrow={selectedCohort ? `${selectedCohort.name}${closed ? " · encerrada" : ""}` : "Todas as turmas"}
        title="Alunos"
        actions={
          closed ? (
            <span className="font-mono text-xs text-muted-foreground">Turma encerrada · sem novos convites</span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => (setInvite("planilha"), setRows(null), setFileName(""), setForm({ name: "", email: "", cohort: selectedCohort?.is_active ? selectedCohort.id : (activeCohorts[0]?.id ?? "") }))}
                className="hidden h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary sm:flex"
              >
                <Upload className="h-4 w-4" />
                Importar planilha
              </button>
              <button
                type="button"
                onClick={() => (setInvite("um"), setForm({ name: "", email: "", cohort: selectedCohort?.is_active ? selectedCohort.id : (activeCohorts[0]?.id ?? "") }))}
                className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440]"
              >
                <Plus className="h-4 w-4" />
                Convidar aluno
              </button>
            </>
          )
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filtro" className="-mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
          {chips.map(([f, label]) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13px]",
                filter === f ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary",
              )}
            >
              {label}
              <span className={cn("font-mono text-[11px]", filter === f ? "text-[#D9B26A]" : "text-muted-foreground")}>{counts[f]}</span>
            </button>
          ))}
        </div>
        <label className="relative w-full lg:w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nome ou e-mail"
            aria-label="Buscar aluno"
            className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
          />
        </label>
      </div>

      {sel.size > 0 && (
        <div className="sticky top-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sidebar px-5 py-3 text-[#E9E4D8]">
          <span className="text-sm">
            {sel.size} {sel.size === 1 ? "selecionado" : "selecionados"}
            {selPending.length ? "" : " · nenhum com convite pendente para reenviar"}
          </span>
          <span className="flex gap-2">
            {selPending.length > 0 && (
              <button type="button" onClick={() => void resend(selPending)} disabled={busy} className="flex h-9 items-center gap-2 rounded-lg bg-gold px-3.5 text-[13px] font-semibold text-sidebar disabled:opacity-70">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Reenviar convite ({selPending.length})
              </button>
            )}
            <button type="button" onClick={() => setSel(new Set())} className="h-9 px-2 text-[13px] text-[#9FA8BC] hover:text-white">
              Limpar
            </button>
          </span>
        </div>
      )}

      {loading || !p ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : !selectedCohort ? (
        <p className="m-0 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Escolha uma turma no menu para ver os alunos.</p>
      ) : (
        <section className="rounded-xl border border-border bg-card px-4 sm:px-5">
          <div
            role="row"
            className="hidden grid-cols-[28px_minmax(0,2.4fr)_150px_110px_76px_76px_76px_104px] items-center gap-3 border-b border-border py-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground lg:grid"
          >
            <input
              type="checkbox"
              checked={list.length > 0 && list.every((s) => sel.has(s.id))}
              onChange={(e) => setSel(e.target.checked ? new Set(list.map((s) => s.id)) : new Set())}
              aria-label="Selecionar todos"
              className="h-4 w-4 accent-[#1F3051]"
            />
            <span>Aluno</span>
            <span>Situação</span>
            <span>Último acesso</span>
            <span>Presença</span>
            <span>Quest.</span>
            <span>Leituras</span>
            <span>TCC</span>
          </div>
          {list.map((s, i) => {
            const pending = !!status && !active(s);
            const stLabel = closed ? (s.eligible ? "Concluiu" : "Não concluiu") : pending ? "Convite pendente" : s.pres < MIN_PCT ? "Abaixo de 75%" : "Ativo";
            const stCls = pending || (!closed && s.pres < MIN_PCT) || (closed && !s.eligible) ? "bg-[#F6E5DD] text-[#8A3517]" : "bg-[#E6EAF2] text-primary";
            const c = (v: number) => (pending ? "text-ink-4" : v < MIN_PCT ? "font-semibold text-[#8A3517]" : "");
            return (
              <div
                key={s.id}
                role="row"
                className={cn(
                  "-mx-4 grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:-mx-5 sm:px-5 lg:grid-cols-[28px_minmax(0,2.4fr)_150px_110px_76px_76px_76px_104px]",
                  i > 0 && "border-t border-line-soft",
                  sel.has(s.id) && "bg-[#FBFAF7]",
                )}
              >
                <input
                  type="checkbox"
                  checked={sel.has(s.id)}
                  onChange={(e) => setSel((x) => (e.target.checked ? new Set([...x, s.id]) : new Set([...x].filter((y) => y !== s.id))))}
                  aria-label={`Selecionar ${s.name}`}
                  className="h-4 w-4 accent-[#1F3051]"
                />
                <button type="button" onClick={() => (setDetail(s.id), setShowTemp(false))} className="flex min-w-0 items-center gap-3 text-left">
                  <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[#F1EEE7] text-xs font-semibold text-ink-2">{initials(s.name)}</span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-semibold hover:underline">{s.name}</span>
                    <span className="truncate text-[12.5px] text-muted-foreground">{s.email}</span>
                  </span>
                </button>
                <span>
                  <span className={cn("whitespace-nowrap rounded-full px-2 py-1 font-mono text-[11px]", stCls)}>{stLabel}</span>
                </span>
                <span className="col-start-2 text-[13px] text-ink-3 lg:col-start-auto">{status ? lastAccess(status[s.id]?.last_sign_in_at) : "…"}</span>
                <span className={cn("hidden text-sm tabular-nums lg:block", c(s.pres))}>{pending ? "—" : `${Math.round(s.pres)}%`}</span>
                <span className={cn("hidden text-sm tabular-nums lg:block", c(s.quiz))}>{pending ? "—" : `${Math.round(s.quiz)}%`}</span>
                <span className={cn("hidden text-sm tabular-nums lg:block", c(s.read))}>{pending ? "—" : `${Math.round(s.read)}%`}</span>
                <span className="hidden text-[13px] text-ink-3 lg:block">{TCC_LABEL[s.tcc]}</span>
              </div>
            );
          })}
          {list.length === 0 && <p className="m-0 py-6 text-sm text-muted-foreground">Nenhum aluno encontrado.</p>}
        </section>
      )}
      {p && selectedCohort && (
        <span className="text-[12.5px] text-muted-foreground">
          {all.length} alunos
          {closed ? ` · ${all.filter((s) => s.eligible).length} concluíram e ${all.filter((s) => !s.eligible).length} não concluíram` : ""}. Clique no nome para ver os detalhes.
        </span>
      )}

      {/* Ficha do aluno */}
      <SidePanel open={!!d} onOpenChange={(o) => !o && setDetail(null)} width={480} label="Aluno">
        {d && (
          <div className="flex flex-col gap-6 px-5 pb-8 sm:px-8">
            <div className="flex items-center gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold text-lg font-medium text-sidebar">{initials(d.name)}</span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[22px] font-medium leading-tight tracking-[-0.02em]">{d.name}</span>
                <span className="truncate text-[13.5px] text-muted-foreground">{d.email}</span>
              </span>
            </div>
            {status && !active(d) ? (
              <div className="flex flex-col gap-2.5 rounded-xl border border-gold-line bg-gold-tint p-4">
                <span className="text-[15px] font-semibold">Ainda não criou a senha</span>
                <span className="text-[13.5px] leading-normal text-ink-2">O convite foi enviado, mas o aluno ainda não entrou. Talvez o e-mail tenha ido para o spam.</span>
                {!closed && (
                  <button type="button" onClick={() => void resend([d])} disabled={busy} className="flex h-10 items-center gap-2 self-start rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground disabled:opacity-70">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Reenviar convite
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
                  {(
                    [
                      ["Presença", `${Math.round(d.pres)}%`, d.pres < MIN_PCT],
                      ["Aulas especiais", `${Math.round(d.spec)}%`, d.spec < MIN_SPECIAL],
                      ["Questionários", `${Math.round(d.quiz)}%`, d.quiz < MIN_PCT],
                      ["Leituras", `${Math.round(d.read)}%`, d.read < MIN_PCT],
                      ["TCC", TCC_LABEL[d.tcc], d.tcc !== "approved"],
                      ["Situação", d.eligible ? "Cumpre os critérios" : "Ainda não cumpre", !d.eligible],
                    ] as const
                  ).map(([l, v, low]) => (
                    <div key={l} className="flex flex-col gap-1 bg-card px-4 py-3.5">
                      <span className="text-[12.5px] font-medium text-ink-3">{l}</span>
                      <span className={cn("font-medium", l === "Situação" || l === "TCC" ? "text-base" : "text-xl", low && l !== "TCC" && "text-[#8A3517]")}>{v}</span>
                    </div>
                  ))}
                </div>
                <span className="-mt-3 text-[13px] text-muted-foreground">Último acesso: {lastAccess(status?.[d.id]?.last_sign_in_at)}</span>
              </>
            )}
            <div className="flex flex-col gap-2">
              {(() => {
                const wa = waLink(d.phone, `Oi, ${d.name.split(" ")[0]}! Aqui é ${(profile?.full_name || "").split(" ")[0] || "a coordenação"}, da Formação Teológica.`);
                return wa ? (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground hover:bg-[#172440]">
                    <MessageCircle className="h-4 w-4" />
                    Chamar no WhatsApp
                  </a>
                ) : (
                  <span className="flex h-11 items-center justify-center rounded-lg border border-dashed border-[#D2CCBE] text-[13.5px] text-muted-foreground">Sem telefone no perfil</span>
                );
              })()}
              <button type="button" onClick={() => void impersonate(d)} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-input bg-card text-sm text-ink-2 hover:bg-secondary">
                <Eye className="h-4 w-4" />
                Ver o portal como este aluno
              </button>
            </div>
            {superAdmin && temps.has(d.id) && (
              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-ink">Só super admin</span>
                <span className="text-[15px] font-semibold">Senha provisória</span>
                {showTemp ? (
                  <span className="flex items-center gap-3">
                    <span className="font-mono text-xl tracking-[0.2em]">{temps.get(d.id)}</span>
                    <button
                      type="button"
                      aria-label="Copiar senha"
                      onClick={() => void navigator.clipboard.writeText(temps.get(d.id) || "").then(() => toast.success("Senha copiada"))}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setShowTemp(true)} className="self-start text-[13.5px] font-medium text-primary hover:underline">
                    Mostrar
                  </button>
                )}
                <span className="text-[12.5px] text-muted-foreground">Some quando o aluno cria a própria senha.</span>
              </div>
            )}
          </div>
        )}
      </SidePanel>

      {/* Convite */}
      <SidePanel open={!!invite} onOpenChange={(o) => !o && setInvite(null)} width={520} label="Convidar alunos">
        {invite && (
          <div className="flex flex-col gap-5 px-5 pb-8 sm:px-8">
            <div role="group" className="flex self-start rounded-[10px] border border-input p-[3px]">
              {(
                [
                  ["um", "Um aluno"],
                  ["planilha", "Planilha"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={invite === m}
                  onClick={() => setInvite(m)}
                  className={cn("h-[34px] rounded-[7px] px-3.5 text-[13px] font-medium", invite === m ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
                >
                  {label}
                </button>
              ))}
            </div>
            {invite === "um" ? (
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendOne();
                }}
              >
                <label className={labelCls}>
                  Nome completo
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" className={field} />
                </label>
                <label className={labelCls}>
                  E-mail
                  <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" className={field} />
                </label>
                <label className={labelCls}>
                  Turma
                  <select value={form.cohort} onChange={(e) => setForm({ ...form, cohort: e.target.value })} className={field}>
                    {activeCohorts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="text-[13px] leading-normal text-muted-foreground">
                  O aluno recebe um e-mail com uma senha provisória e o link de acesso. No primeiro acesso, ele cria a própria senha. Enquanto não entrar, aparece como “Convite pendente”.
                </span>
                <button type="submit" disabled={busy} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground disabled:opacity-70">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Enviar convite
                </button>
              </form>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 rounded-[10px] bg-[#FBFAF7] px-4 py-3 text-[13px]">
                  <span>
                    Colunas: <strong className="font-semibold">nome</strong>, <strong className="font-semibold">email</strong>
                  </span>
                  <button type="button" onClick={template} className="font-medium text-primary hover:underline">
                    Baixar modelo
                  </button>
                </div>
                <label className={labelCls}>
                  Turma
                  <select value={form.cohort} onChange={(e) => setForm({ ...form, cohort: e.target.value })} className={field}>
                    {activeCohorts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) void readSheet(f);
                  }}
                  className="flex h-24 flex-col items-center justify-center gap-1 rounded-[10px] border-[1.5px] border-dashed border-[#C9C3B5] bg-[#FBFAF7] text-sm text-ink-2 hover:bg-secondary"
                >
                  <Upload className="h-4 w-4" />
                  {fileName || "Arraste a planilha aqui ou clique para escolher"}
                  <span className="font-mono text-[11px] text-muted-foreground">.xlsx, .xls ou .csv · nada é enviado antes de você confirmar</span>
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void readSheet(f);
                    e.target.value = "";
                  }}
                />
                {rows && (
                  <div className="flex flex-col gap-2 rounded-[10px] border border-border p-4 text-[13.5px]">
                    <span className="font-medium">
                      {fileName} · {rows.length} linhas
                    </span>
                    <span className="text-primary">
                      ✓ {rows.filter((r) => !r.err).length} prontas para convidar
                      {(() => {
                        const already = rows.filter((r) => !r.err && all.some((s) => s.email?.toLowerCase() === r.email)).length;
                        return already ? ` (${already} já ${already === 1 ? "está" : "estão"} na turma e só recebem o convite de novo)` : "";
                      })()}
                    </span>
                    {rows.some((r) => r.err) && (
                      <span className="text-[#8A3517]">
                        ✕ {rows.filter((r) => r.err).length} com erro:{" "}
                        {rows
                          .map((r, i) => (r.err ? `${r.err} na linha ${i + 2}` : null))
                          .filter(Boolean)
                          .slice(0, 4)
                          .join(", ")}
                        {rows.filter((r) => r.err).length > 4 ? "…" : ""}
                      </span>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy || !rows || !rows.some((r) => !r.err) || !form.cohort}
                  onClick={() => void inviteStudents((rows || []).filter((r) => !r.err).map((r) => ({ email: r.email, full_name: r.name, cohort_id: form.cohort }))).then((r) => r && setRows(null))}
                  className="flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {rows ? `Convidar ${rows.filter((r) => !r.err).length} alunos` : "Convidar"}
                </button>
              </div>
            )}
          </div>
        )}
      </SidePanel>
    </PageBody>
  );
}

