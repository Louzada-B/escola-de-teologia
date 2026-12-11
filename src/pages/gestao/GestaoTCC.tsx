import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ArrowUpRight, Bell, Check, Download, FileText, Loader2, Upload } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel } from "@/hooks/useGestaoPainel";
import { friendlyError } from "@/lib/attemptLog";
import { fileExt } from "@/lib/fileUrl";
import { clock, daysFromToday, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Gestão · TCC: fila de avaliação e configuração do envio.
 *
 * Status (formato do Lote D):
 *   pending           → aguardando avaliação
 *   changes_requested → ajustes pedidos, o aluno envia nova versão
 *   approved          → aprovado (conta para o certificado)
 *   rejected          → reprovado, definitivo (só a gestão reabre)
 * A decisão só grava se o envio não mudou desde que a tela carregou (outro professor
 * ou reenvio do aluno). Cada reenvio guarda a versão anterior em tcc_submission_history.
 * Cada turma tem a sua configuração em tcc_settings (Lote G). Turma sem configuração
 * começa com o modelo e as orientações da turma anterior, sem as datas.
 */

type Status = "pending" | "changes_requested" | "approved" | "rejected";
type Filter = Status | "none";
type Sub = {
  id: string;
  user_id: string;
  file_path: string;
  file_name: string;
  status: Status;
  feedback: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};
type Version = { id: string; submission_id: string; version: number | null; file_name: string | null; file_path: string | null; status_from: string | null; feedback: string | null; reviewed_at: string | null };
type Settings = { id: string | null; accept_from: string; deadline: string; template_path: string | null; template_name: string | null; instructions: string; copiedFrom?: string };

const LABEL: Record<Status, string> = { pending: "Aguardando", changes_requested: "Ajustes pedidos", approved: "Aprovado", rejected: "Reprovado" };
const BADGE: Record<Status, string> = {
  pending: "bg-[#F7EEDC] text-[#6B4E17]",
  changes_requested: "bg-[#F1EEE7] text-[#3A4458]",
  approved: "bg-[#E6EAF2] text-primary",
  rejected: "bg-[#F6E5DD] text-[#8A3517]",
};
const DEC_NOTE: Record<Exclude<Status, "pending">, string> = {
  changes_requested: "O aluno vê este comentário na tela de TCC. Quando ele enviar a nova versão, o TCC volta para “Aguardando”, com este pedido guardado em “Versões anteriores”.",
  approved: "O aluno vê este comentário na tela de TCC. O TCC aprovado conta para o certificado.",
  rejected: "O aluno vê este comentário e não pode enviar outra versão. Se mudar de ideia, reabra o envio.",
};

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const at = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)} às ${clock(d)}`;
};
const waitLabel = (iso: string) => {
  const n = -daysFromToday(new Date(iso));
  return n <= 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`;
};
// Sem campo de título no banco: usa o nome do arquivo, sem "TCC -" e sem o nome do aluno.
const titleOf = (fileName: string, student = "") => {
  let t = fileName.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/^\s*tcc\s*[-–—_:]\s*/i, "");
  const n = fold(student.trim());
  if (n && fold(t).startsWith(n)) t = t.slice(student.trim().length).replace(/^\s*[-–—_:]\s*/, "");
  return t.trim() || fileName;
};
const publicUrl = (path: string) => supabase.storage.from("course-files").getPublicUrl(path).data.publicUrl;
// Baixar com o nome do aluno (TCC_NOME_DO_ALUNO.pdf), como o portal antigo fazia desde 05/12.
const downloadName = (student: string, file: string) => {
  const base = student
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  const ext = file.match(/\.([A-Za-z0-9]{1,5})$/)?.[1]?.toLowerCase();
  return `TCC_${base || "ALUNO"}${ext ? `.${ext}` : ""}`;
};
const downloadUrl = (path: string, name: string) =>
  supabase.storage.from("course-files").getPublicUrl(path, { download: name }).data.publicUrl;

export default function GestaoTCC() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const { data: p, loading: pLoading } = useGestaoPainel();
  const [params, setParams] = useSearchParams();
  const tab = params.get("aba") === "config" ? "config" : "avaliar";
  const selParam = params.get("tcc");

  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [savedSettings, setSavedSettings] = useState<Settings | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter | null>(null);
  const [fb, setFb] = useState<Record<string, string>>({});
  const [fbErr, setFbErr] = useState<"changes_requested" | "rejected" | null>(null);
  const [confirmRej, setConfirmRej] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const [reminded, setReminded] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [uploading, setUploading] = useState(false);

  const closed = selectedCohort ? !selectedCohort.is_active : false;

  const load = useCallback(async () => {
    if (!selectedCohort) return;
    const [subRes, setRes] = await Promise.all([
      supabase
        .from("tcc_submissions")
        .select("id, user_id, file_path, file_name, status, feedback, reviewed_by, reviewed_at, created_at, updated_at")
        .eq("cohort_id", selectedCohort.id),
      supabase.from("tcc_settings").select("id, accept_from, deadline, template_path, template_name, instructions").eq("cohort_id", selectedCohort.id).maybeSingle(),
    ]);
    const list = (subRes.data || []) as Sub[];
    const ids = list.map((s) => s.id);
    const reviewers = [...new Set(list.map((s) => s.reviewed_by).filter(Boolean))] as string[];
    const [hist, prof] = await Promise.all([
      ids.length
        ? supabase
            .from("tcc_submission_history")
            .select("id, submission_id, version, file_name, file_path, status_from, feedback, reviewed_at")
            .in("submission_id", ids)
            .eq("event", "resubmitted")
            .order("created_at")
        : Promise.resolve({ data: [] }),
      reviewers.length ? supabase.from("profiles").select("id, full_name").in("id", reviewers) : Promise.resolve({ data: [] }),
    ]);
    setVersions((hist.data || []) as Version[]);
    setNames(Object.fromEntries(((prof.data || []) as { id: string; full_name: string | null }[]).map((r) => [r.id, r.full_name || ""])));
    setSubs(list);
    const s = setRes.data;
    const cfg: Settings = {
      id: s?.id ?? null,
      accept_from: toLocalInput(s?.accept_from ?? null),
      deadline: toLocalInput(s?.deadline ?? null),
      template_path: s?.template_path ?? null,
      template_name: s?.template_name ?? null,
      instructions: s?.instructions ?? "",
    };
    setSavedSettings(cfg);
    if (!s) {
      // Turma nova: aproveita modelo e orientações da turma configurada por último (datas ficam em branco).
      const { data: prev } = await supabase
        .from("tcc_settings")
        .select("template_path, template_name, instructions, cohorts(name)")
        .neq("cohort_id", selectedCohort.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (prev) {
        cfg.template_path = prev.template_path;
        cfg.template_name = prev.template_name;
        cfg.instructions = prev.instructions ?? "";
        cfg.copiedFrom = (prev.cohorts as { name: string } | null)?.name ?? "turma anterior";
      }
    }
    setSettings(cfg);
  }, [selectedCohort]);

  useEffect(() => {
    setSubs(null);
    setFilter(null);
    void load();
  }, [load]);

  useEffect(() => {
    void supabase.functions.invoke("students-status").then(({ data }) => {
      const st = (data?.statuses || {}) as Record<string, { last_sign_in_at: string | null }>;
      setPending(new Set(Object.entries(st).filter(([, v]) => !v.last_sign_in_at).map(([k]) => k)));
    });
  }, []);

  const studentName = useMemo(() => new Map((p?.students || []).map((s) => [s.id, s.name])), [p]);
  const nameOf = (uid: string) => studentName.get(uid) || "Aluno";

  const counts = useMemo(() => {
    const c: Record<Status, number> = { pending: 0, changes_requested: 0, approved: 0, rejected: 0 };
    (subs || []).forEach((s) => c[s.status in c ? s.status : "pending"]++);
    return c;
  }, [subs]);
  const missing = useMemo(() => {
    const sent = new Set((subs || []).map((s) => s.user_id));
    return (p?.students || []).filter((s) => !sent.has(s.id) && !pending.has(s.id));
  }, [subs, p, pending]);

  const activeFilter: Filter = filter ?? (counts.pending ? "pending" : closed || counts.approved ? "approved" : counts.changes_requested ? "changes_requested" : "none");

  const shown = useMemo(() => {
    const list = (subs || []).filter((s) => (s.status in LABEL ? s.status : "pending") === activeFilter);
    // Fila: o mais antigo primeiro; decididos, o mais recente primeiro.
    return list.sort((a, b) =>
      activeFilter === "pending"
        ? a.updated_at.localeCompare(b.updated_at)
        : (b.reviewed_at || b.updated_at).localeCompare(a.reviewed_at || a.updated_at),
    );
  }, [subs, activeFilter]);

  const sel = shown.find((s) => s.id === selParam) ?? (selParam ? null : shown[0] ?? null);
  const selVersions = sel ? versions.filter((v) => v.submission_id === sel.id).sort((a, b) => (b.version ?? 0) - (a.version ?? 0)) : [];
  const verN = selVersions.length + 1;
  const txt = sel ? (fb[sel.id] ?? "").trim() : "";

  const go = (next: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    Object.entries(next).forEach(([k, v]) => (v === null ? n.delete(k) : n.set(k, v)));
    setParams(n, { replace: true });
  };
  const pick = (id: string | null) => {
    setFbErr(null);
    setConfirmRej(false);
    setNotice(null);
    go({ tcc: id });
  };
  const pickFilter = (f: Filter) => {
    setFilter(f);
    pick(null);
  };

  async function decide(status: Exclude<Status, "pending">) {
    if (!sel || !user || busy) return;
    if ((status === "changes_requested" || status === "rejected") && !txt) return setFbErr(status);
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase
      .from("tcc_submissions")
      .update({ status, feedback: txt || null, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
      .eq("id", sel.id)
      .eq("status", sel.status)
      .eq("file_path", sel.file_path)
      .select("id");
    setBusy(false);
    if (error) return setNotice(friendlyError({ code: error.code, message: error.message }));
    if (!data?.length) {
      setNotice("Este TCC mudou enquanto você estava nele (outro professor avaliou ou o aluno enviou outra versão). A lista foi atualizada: confira antes de decidir.");
      return void load();
    }
    void supabase.functions.invoke("send-reminders", { body: { type: "nudge", subject: "tcc_review", ref_id: sel.id, user_ids: [sel.user_id] } });
    const nextId = shown.find((s) => s.id !== sel.id)?.id ?? null;
    const first = nameOf(sel.user_id).split(" ")[0];
    toast.success({ approved: "TCC aprovado", changes_requested: "Ajustes pedidos", rejected: "TCC reprovado" }[status], {
      description: `${first} recebe uma notificação.${sel.status === "pending" && nextId ? " Abrindo o próximo da fila." : ""}`,
    });
    setSubs((cur) => (cur || []).map((s) => (s.id === sel.id ? { ...s, status, feedback: txt || null, reviewed_by: user.id, reviewed_at: new Date().toISOString() } : s)));
    setNames((n) => ({ ...n, [user.id]: n[user.id] || "você" }));
    setConfirmRej(false);
    setFbErr(null);
    go({ tcc: sel.status === "pending" ? nextId : null });
  }

  async function reopen() {
    if (!sel || !user || busy) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("tcc_submissions")
      .update({ status: "changes_requested", reviewed_by: user.id, reviewed_at: new Date().toISOString() })
      .eq("id", sel.id)
      .eq("status", sel.status)
      .select("id");
    setBusy(false);
    if (error || !data?.length) return toast.error("Não foi possível reabrir", { description: error?.message ?? "O TCC mudou. Atualize a página." });
    void supabase.functions.invoke("send-reminders", { body: { type: "nudge", subject: "tcc_review", ref_id: sel.id, user_ids: [sel.user_id] } });
    toast.success("Envio reaberto", { description: `${nameOf(sel.user_id).split(" ")[0]} pode enviar uma nova versão. O TCC foi para “Ajustes pedidos”.` });
    setSubs((cur) => (cur || []).map((s) => (s.id === sel.id ? { ...s, status: "changes_requested" } : s)));
    setFilter("changes_requested");
    go({ tcc: sel.id });
  }

  async function remind() {
    if (!missing.length) return;
    setReminding(true);
    const { error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "tcc", user_ids: missing.map((s) => s.id) },
    });
    setReminding(false);
    if (error) return toast.error("Não foi possível enviar o lembrete", { description: error.message });
    setReminded(true);
    toast.success("Lembrete enviado", { description: `${missing.length} ${missing.length === 1 ? "aluno recebe" : "alunos recebem"} notificação e e-mail.` });
  }

  async function uploadTemplate(file: File) {
    if (!settings) return;
    setUploading(true);
    const clean = file.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `tcc/templates/${crypto.randomUUID()}_${clean}`;
    const { error } = await supabase.storage.from("course-files").upload(path, file);
    setUploading(false);
    if (error) return toast.error("Não foi possível enviar o modelo", { description: error.message });
    setSettings({ ...settings, template_path: path, template_name: file.name });
  }

  async function saveConfig() {
    if (!settings || !user || !selectedCohort) return;
    if (!settings.accept_from || !settings.deadline) return toast.error("Defina a abertura e a data limite.");
    if (settings.accept_from && settings.deadline && settings.deadline <= settings.accept_from)
      return toast.error("A data limite precisa ser depois da abertura.");
    setSavingCfg(true);
    const row = {
      cohort_id: selectedCohort.id,
      accept_from: fromLocalInput(settings.accept_from),
      deadline: fromLocalInput(settings.deadline),
      template_path: settings.template_path,
      template_name: settings.template_name,
      instructions: settings.instructions.trim() || null,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    };
    const res = settings.id
      ? await supabase.from("tcc_settings").update(row).eq("id", settings.id).select("id").single()
      : await supabase.from("tcc_settings").insert(row).select("id").single();
    setSavingCfg(false);
    if (res.error) return toast.error("Não foi possível salvar", { description: res.error.message });
    // O modelo anterior sai do armazenamento só depois de salvar o novo, e só se nenhuma
    // outra turma ainda usa o mesmo arquivo.
    const old = savedSettings?.template_path;
    if (old && old !== settings.template_path) {
      const { count } = await supabase.from("tcc_settings").select("id", { count: "exact", head: true }).eq("template_path", old);
      if (count === 0) void supabase.storage.from("course-files").remove([old]);
    }
    const next = { ...settings, id: res.data.id, copiedFrom: undefined };
    setSettings(next);
    setSavedSettings(next);
    toast.success("Configuração salva", { description: "Os alunos já veem as novas datas e orientações." });
  }

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="TCC" description="Escolha uma turma no menu para ver os TCCs." />
      </PageBody>
    );
  }
  if (!subs || !settings || pLoading || !p) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const now = new Date();
  const from = savedSettings?.accept_from ? new Date(savedSettings.accept_from) : null;
  const until = savedSettings?.deadline ? new Date(savedSettings.deadline) : null;
  const windowLine = closed
    ? from && until
      ? `Envio foi de ${ddmm(from)} a ${ddmm(until)}/${until.getFullYear()} · turma encerrada`
      : `Turma encerrada em ${selectedCohort.end_date.split("-").reverse().join("/")}`
    : !from || !until
      ? "Datas de envio ainda não definidas"
      : now < from
        ? `Envio abre em ${ddmm(from)}, ${clock(from)} · prazo ${ddmm(until)}, ${clock(until)}`
        : now <= until
          ? `Envio aberto de ${ddmm(from)} a ${ddmm(until)}, ${clock(until)}`
          : `Envio encerrado em ${ddmm(until)}, ${clock(until)}`;
  const windowOpen = !closed && !!from && !!until && now >= from && now <= until;

  const filters: [Filter, string, number][] = [
    ["pending", "Aguardando", counts.pending],
    ["changes_requested", "Ajustes pedidos", counts.changes_requested],
    ["approved", "Aprovados", counts.approved],
    ...(counts.rejected || activeFilter === "rejected" ? ([["rejected", "Reprovados", counts.rejected]] as [Filter, string, number][]) : []),
    ["none", "Não enviados", missing.length],
  ];

  const meta = (s: Sub) => {
    const v = versions.filter((x) => x.submission_id === s.id).length;
    if (s.status === "pending") return `enviado ${waitLabel(s.updated_at)}${v ? ` · versão ${v + 1}` : ""}`;
    const d = s.reviewed_at ? ddmm(new Date(s.reviewed_at)) : "";
    if (s.status === "changes_requested") return `ajustes pedidos em ${d} · aguardando nova versão`;
    return `${s.status === "approved" ? "aprovado" : "reprovado"} em ${d}`;
  };

  const missingCard = (
    <section className="flex flex-col gap-3 rounded-xl border border-[#EADFC6] bg-[#F7EEDC]/60 px-5 py-5 sm:px-6">
      <span className="text-[15px] font-semibold text-[#5A4214]">
        {missing.length === 0
          ? "Todos os alunos ativos enviaram o TCC."
          : closed
            ? `${missing.length} ${missing.length === 1 ? "aluno não enviou" : "alunos não enviaram"}`
            : `${missing.length} ${missing.length === 1 ? "aluno ainda não enviou" : "alunos ainda não enviaram"}`}
      </span>
      {missing.length > 0 && <span className="text-[13.5px] leading-normal text-[#6B4E17]">{missing.map((s) => s.name).join(", ")}</span>}
      {pending.size > 0 && missing.length > 0 && <span className="text-xs text-[#8A6420]">Quem ainda não entrou no portal fica de fora desta lista (está em Alunos, convite pendente).</span>}
      {closed ? (
        missing.length > 0 && <span className="text-[13px] text-[#6B4E17]">Sem o TCC, eles não receberam o certificado.</span>
      ) : missing.length > 0 && windowOpen ? (
        reminded ? (
          <span className="flex items-center gap-1.5 text-[13px] text-primary">
            <Check className="h-4 w-4" />
            Lembrete enviado agora
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void remind()}
            disabled={reminding}
            className="flex h-10 items-center gap-2 self-start rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {reminding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
            Enviar lembrete do prazo
          </button>
        )
      ) : (
        missing.length > 0 && <span className="text-[13px] text-[#6B4E17]">O lembrete fica disponível enquanto o envio estiver aberto.</span>
      )}
    </section>
  );

  return (
    <PageBody>
      <PageHeader eyebrow={windowLine} title="TCC" />

      {!closed && (
        <div role="tablist" className="-mt-4 flex gap-7 border-b border-border md:-mt-6">
          {(
            [
              ["avaliar", "Avaliação"],
              ["config", "Datas, modelo e orientações"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => go({ aba: k === "avaliar" ? null : k, tcc: null })}
              className={cn("-mb-px h-11 border-b-2 text-[14.5px]", tab === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "avaliar" || closed ? (
        <>
          <div className={cn("flex flex-wrap gap-2", selParam && "hidden lg:flex")}>
            {filters.map(([k, label, n]) => {
              const on = k === activeFilter;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickFilter(k)}
                  className={cn(
                    "flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px]",
                    on ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary",
                  )}
                >
                  {label}
                  <span className={cn("font-mono text-xs", on ? "text-gold" : "text-muted-foreground")}>{n}</span>
                </button>
              );
            })}
          </div>

          {activeFilter === "none" ? (
            missingCard
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
              <nav aria-label="TCCs" className={cn("flex flex-col gap-1 rounded-xl border border-border bg-card p-2", selParam && "hidden lg:flex")}>
                {shown.length === 0 && <p className="m-0 px-3 py-4 text-sm text-muted-foreground">Nenhum TCC aqui. Fila vazia.</p>}
                {shown.map((s) => {
                  const on = sel?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-current={on}
                      onClick={() => pick(s.id)}
                      className={cn("flex flex-col gap-0.5 rounded-lg px-3 py-2.5 text-left", on ? "lg:bg-[#F1EEE7]" : "hover:bg-secondary")}
                    >
                      <span className="text-[14.5px] font-medium">{nameOf(s.user_id)}</span>
                      <span className="truncate text-[13px] text-ink-3">{titleOf(s.file_name, nameOf(s.user_id))}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{meta(s)}</span>
                    </button>
                  );
                })}
              </nav>

              {sel ? (
                <section className={cn("flex min-w-0 flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-7", !selParam && "hidden lg:flex")}>
                  <button type="button" onClick={() => pick(null)} className="flex items-center gap-1.5 self-start text-sm text-ink-3 lg:hidden">
                    <ArrowLeft className="h-4 w-4" />
                    Voltar à lista
                  </button>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                        {nameOf(sel.user_id)} · enviado em {at(sel.updated_at)}
                      </span>
                      <h2 className="m-0 break-words text-[22px] font-medium leading-[1.2] tracking-[-0.02em] sm:text-[26px]">{titleOf(sel.file_name, nameOf(sel.user_id))}</h2>
                    </div>
                    <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-medium", BADGE[sel.status])}>{LABEL[sel.status]}</span>
                  </div>

                  <div className="flex items-center gap-4 rounded-lg bg-[#F6F4EF] p-3.5 sm:p-4">
                    <span className="flex h-[72px] w-14 shrink-0 flex-col items-center justify-center gap-1 rounded border border-border bg-white">
                      <FileText className="h-5 w-5 text-primary" />
                      <span className="font-mono text-[9.5px] text-muted-foreground">{fileExt(sel.file_name)}</span>
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[14px] font-medium">{sel.file_name}</span>
                      <span className="font-mono text-[11.5px] text-muted-foreground">versão {verN}</span>
                    </span>
                    <a
                      href={publicUrl(sel.file_path)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary"
                    >
                      Abrir <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={downloadUrl(sel.file_path, downloadName(nameOf(sel.user_id), sel.file_name || sel.file_path))}
                      className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary"
                    >
                      Baixar <Download className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {sel.status === "pending" && !closed ? (
                    <div className="flex flex-col gap-3">
                      <label className={labelCls}>
                        Comentário para o aluno
                        <textarea
                          rows={5}
                          value={fb[sel.id] ?? ""}
                          onChange={(e) => {
                            setFb({ ...fb, [sel.id]: e.target.value });
                            setFbErr(null);
                          }}
                          placeholder="Obrigatório para pedir ajustes ou reprovar. Opcional para aprovar."
                          className={cn(
                            "w-full resize-y rounded-lg bg-card px-3 py-2.5 text-[14.5px] font-normal leading-normal placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-primary/15",
                            fbErr ? "border-[1.5px] border-[#B4552B]" : "border border-input focus:border-primary",
                          )}
                        />
                      </label>
                      {fbErr && (
                        <span className="text-[13px] text-[#8A3517]">
                          {fbErr === "rejected" ? "Escreva o motivo da reprovação. O aluno vai ler este comentário." : "Escreva o que o aluno precisa ajustar antes de devolver."}
                        </span>
                      )}
                      {notice && <span className="rounded-lg bg-[#FBF3EE] px-3 py-2.5 text-[13px] text-[#8A3517]">{notice}</span>}
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button type="button" onClick={() => void decide("approved")} disabled={busy} className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60">
                          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                          Aprovar
                        </button>
                        <button type="button" onClick={() => void decide("changes_requested")} disabled={busy} className="h-11 rounded-lg border border-input bg-card px-5 text-sm text-ink-2 hover:bg-secondary disabled:opacity-60">
                          Pedir ajustes
                        </button>
                        <button
                          type="button"
                          onClick={() => (txt ? setConfirmRej(true) : setFbErr("rejected"))}
                          disabled={busy}
                          className="ml-auto text-sm text-[#8A3517] underline underline-offset-2 hover:no-underline"
                        >
                          Reprovar
                        </button>
                      </div>
                      <span className="text-xs text-muted-foreground">Depois de decidir, a fila avança para o próximo TCC. O aluno recebe uma notificação e vê o seu comentário na tela de TCC.</span>
                      {confirmRej && (
                        <div className="flex flex-col gap-3 rounded-lg bg-[#F6E5DD] px-4 py-4 sm:px-5">
                          <span className="text-[15px] font-semibold text-[#6E2A12]">Reprovar este TCC?</span>
                          <span className="text-[13.5px] leading-normal text-[#6E2A12]">
                            É definitivo: o aluno não pode enviar outra versão e fica sem o certificado. Use só quando o trabalho não é um TCC, como um texto fora do tema ou copiado. Para qualquer outro problema,
                            peça ajustes.
                          </span>
                          <div className="flex gap-2.5">
                            <button type="button" onClick={() => void decide("rejected")} disabled={busy} className="h-10 rounded-lg bg-[#8A3517] px-4 text-sm font-medium text-white hover:bg-[#7A2E13] disabled:opacity-60">
                              Confirmar reprovação
                            </button>
                            <button type="button" onClick={() => setConfirmRej(false)} className="h-10 rounded-lg border border-input bg-card px-4 text-sm text-ink-2 hover:bg-secondary">
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    sel.status !== "pending" && (
                      <div className={cn("flex flex-col gap-2 rounded-lg px-4 py-4 sm:px-5", sel.status === "rejected" ? "border border-[#EBD3C6] bg-[#FBF3EE]" : "border border-[#E4E0D6] bg-[#F6F4EF]")}>
                        <span className="flex justify-between gap-3">
                          <span className={cn("font-mono text-[11px] uppercase tracking-[0.08em]", sel.status === "rejected" ? "text-[#8A3517]" : sel.status === "approved" ? "text-primary" : "text-gold-ink")}>
                            {{ changes_requested: "Ajustes pedidos", approved: "Aprovado", rejected: "Reprovado" }[sel.status]}
                            {sel.reviewed_by && names[sel.reviewed_by] ? ` por ${sel.reviewed_by === user?.id ? "você" : names[sel.reviewed_by]}` : ""}
                          </span>
                          {sel.reviewed_at && <span className="font-mono text-[11px] text-muted-foreground">em {ddmm(new Date(sel.reviewed_at))}</span>}
                        </span>
                        {sel.feedback ? (
                          <p className="m-0 whitespace-pre-line text-[15.5px] leading-[1.5]">{sel.feedback}</p>
                        ) : (
                          <p className="m-0 text-sm text-ink-3">Aprovado sem comentário.</p>
                        )}
                        <span className="text-xs leading-normal text-muted-foreground">{DEC_NOTE[sel.status]}</span>
                        {sel.status === "rejected" && !closed && (
                          <button type="button" onClick={() => void reopen()} disabled={busy} className="mt-1 h-9 self-start rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60">
                            Reabrir envio para o aluno
                          </button>
                        )}
                      </div>
                    )
                  )}

                  {selVersions.length > 0 && (
                    <div className="flex flex-col border-t border-border pt-5">
                      <span className="pb-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Versões anteriores</span>
                      {selVersions.map((v, i) => (
                        <div key={v.id} className={cn("flex flex-col gap-1.5 py-3", i > 0 && "border-t border-line-soft")}>
                          <span className="flex items-center justify-between gap-3">
                            <span className="text-[14px] font-medium">Versão {v.version ?? selVersions.length - i}</span>
                            {v.file_path && (
                              <a href={publicUrl(v.file_path)} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-lg border border-input bg-card px-2.5 text-xs text-ink-2 hover:bg-secondary">
                                Abrir <ArrowUpRight className="h-3 w-3" />
                              </a>
                            )}
                          </span>
                          {v.status_from && v.status_from !== "pending" && (
                            <span className="font-mono text-[11px] text-gold-ink">
                              {LABEL[v.status_from as Status] ?? v.status_from}
                              {v.reviewed_at ? ` em ${ddmm(new Date(v.reviewed_at))}` : ""}
                            </span>
                          )}
                          {v.status_from === "pending" && <span className="font-mono text-[11px] text-muted-foreground">Substituída pelo aluno antes da avaliação</span>}
                          {v.feedback && <p className="m-0 whitespace-pre-line border-l-2 border-border pl-3 text-[13.5px] leading-normal text-ink-2">{v.feedback}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ) : (
                shown.length > 0 && <div className="hidden lg:block" />
              )}
            </div>
          )}

          {activeFilter !== "none" && missing.length > 0 && <div className={cn(selParam && "hidden lg:block")}>{missingCard}</div>}

          <p className="m-0 text-[13px] text-ink-3">
            <Link to="/gestao/analises?aba=tcc" className="font-medium text-primary hover:underline">
              Funil do TCC em Análises →
            </Link>
          </p>
        </>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
            {!settings.id && (
              <p className="m-0 rounded-lg bg-[#F7EEDC] px-3.5 py-3 text-[13.5px] leading-normal text-[#5A4214]">
                {settings.copiedFrom
                  ? `Esta turma ainda não tem configuração de TCC. Modelo e orientações vieram da ${settings.copiedFrom}: defina as datas e salve. Até salvar, os alunos veem o envio fechado.`
                  : "Esta turma ainda não tem configuração de TCC. Até salvar, os alunos veem o envio fechado."}
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className={labelCls}>
                Envio abre em
                <input type="datetime-local" value={settings.accept_from} onChange={(e) => setSettings({ ...settings, accept_from: e.target.value })} className={field} />
              </label>
              <label className={labelCls}>
                Data limite
                <input type="datetime-local" value={settings.deadline} onChange={(e) => setSettings({ ...settings, deadline: e.target.value })} className={field} />
              </label>
            </div>
            <div className={labelCls}>
              Modelo de TCC
              <div className="flex items-center gap-3 rounded-lg border border-input px-3 py-2.5">
                {settings.template_name ? (
                  <>
                    <span className="font-mono text-[11px] text-gold-ink">{fileExt(settings.template_name)}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] font-normal">{settings.template_name}</span>
                  </>
                ) : (
                  <span className="flex-1 text-[14px] font-normal text-muted-foreground">Nenhum modelo enviado</span>
                )}
                <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-card px-3 text-[13px] font-normal text-ink-2 hover:bg-secondary">
                  {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {settings.template_name ? "Trocar" : "Enviar"}
                  <input
                    type="file"
                    accept=".doc,.docx,.pdf,.odt"
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void uploadTemplate(f);
                    }}
                  />
                </label>
              </div>
            </div>
            <label className={labelCls}>
              <span>
                Orientações <span className="font-normal text-muted-foreground">(uma por linha, aparecem numeradas para o aluno)</span>
              </span>
              <textarea
                rows={7}
                value={settings.instructions}
                onChange={(e) => setSettings({ ...settings, instructions: e.target.value })}
                className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-[14.5px] font-normal leading-[1.6] focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
            <button type="button" onClick={() => void saveConfig()} disabled={savingCfg || uploading} className="flex h-11 items-center gap-2 self-start rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60">
              {savingCfg && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar
            </button>
          </section>
          <aside className="flex flex-col gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Como o aluno vê</span>
            <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-[#C9C3B5] px-5 py-5">
              <span className="text-[15px] font-semibold">Tela de TCC do aluno</span>
              <span className="text-[13px] leading-normal text-ink-3">
                Datas, modelo e orientações aparecem exatamente como configurado aqui. O envio é recusado fora dessas datas.
              </span>
              <span className="pt-1 text-xs leading-normal text-muted-foreground">Vale só para {selectedCohort.name}. Cada turma tem as próprias datas, modelo e orientações.</span>
            </div>
          </aside>
        </div>
      )}
    </PageBody>
  );
}
