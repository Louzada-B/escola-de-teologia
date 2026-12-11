import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, MapPin, Plus } from "lucide-react";
import ClassLocationPanel from "@/components/gestao/ClassLocationPanel";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";

/**
 * Gestão · Turmas: período, situação (ativa/encerrada), formatura, presença com GPS
 * e a lista de quem pediu aviso da próxima turma.
 *
 * - Encerrar (is_active = false) é o que leva o aluno para a tela de conclusão (quem
 *   cumpriu os critérios) ou de turma encerrada. A data de fim sozinha não encerra.
 * - Formatura: evento "formatura" da turma em calendar_events. É dele que a conclusão,
 *   o perfil e o calendário do aluno tiram data, hora e local (decidido em 04/12;
 *   a tela de Eventos saiu do menu).
 * - O local da aula (attendance_settings) é um só para todas as turmas.
 */

type Cohort = { id: string; name: string; year: number; semester: number; start_date: string; end_date: string; is_active: boolean; gps_obrigatorio: boolean };
type Grad = { id: string | null; date: string; time: string; location: string; description: string };
type Interest = { user_id: string; created_at: string; notified_at: string | null; from_cohort_id: string | null; name: string; email: string };
type Form = { name: string; year: string; semester: string; start: string; end: string };

const br = (d: string) => (d ? d.split("-").reverse().join("/") : "—");
const today = () => new Date().toLocaleDateString("en-CA");
const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

function Switch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-primary" : "bg-[#C9C3B5]")}
    >
      <span className={cn("absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", on && "translate-x-5")} />
    </button>
  );
}

function statusOf(c: Cohort) {
  const t = today();
  if (!c.is_active) return { t: "Encerrada", cls: "bg-[#EEEBE4] text-[#4A5367]" };
  if (c.start_date > t) return { t: `Começa em ${br(c.start_date).slice(0, 5)}`, cls: "bg-[#F7EEDC] text-[#6B4E17]" };
  if (c.end_date < t) return { t: "Fim passou · ainda ativa", cls: "bg-[#F6E5DD] text-[#8A3517]" };
  return { t: "Em andamento", cls: "bg-[#E6EAF2] text-primary" };
}

export default function GestaoTurmas() {
  const { user } = useAuth();
  const { cohorts: ctxCohorts, selectedCohortId, setSelectedCohortId } = useCohort();
  const qc = useQueryClient();
  const cohorts = ctxCohorts as Cohort[];
  const [pickedFor, setPickedFor] = useState<{ menu: string | null; id: string } | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [formErr, setFormErr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [members, setMembers] = useState<Record<string, string[]>>({});
  const [grad, setGrad] = useState<Grad | null>(null);
  const [gradSaved, setGradSaved] = useState<Grad | null>(null);
  const [gradBusy, setGradBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [interest, setInterest] = useState<Interest[]>([]);
  const [notifying, setNotifying] = useState(false);
  const [locOpen, setLocOpen] = useState(false);

  // A lista abre na turma do menu; um clique na lista vale enquanto a turma do menu não mudar.
  const sel = isNew ? null : cohorts.find((c) => c.id === (pickedFor?.menu === selectedCohortId ? pickedFor?.id : selectedCohortId)) ?? cohorts[0] ?? null;

  const refreshCohorts = () => qc.invalidateQueries({ queryKey: ["cohorts"] });

  useEffect(() => {
    void fetchAll<{ cohort_id: string; user_id: string }>(() => supabase.from("cohort_students").select("cohort_id, user_id").order("id"))
      .then(({ data }) => {
        const m: Record<string, string[]> = {};
        (data || []).forEach((r) => (m[r.cohort_id] ||= []).push(r.user_id));
        setMembers(m);
        setCounts(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.length])));
      });
    void supabase.functions.invoke("students-status").then(({ data }) => {
      const st = (data?.statuses || {}) as Record<string, { last_sign_in_at: string | null }>;
      setPendingIds(new Set(Object.entries(st).filter(([, v]) => !v.last_sign_in_at).map(([k]) => k)));
    });
  }, []);

  const loadInterest = useCallback(async () => {
    const { data } = await supabase.from("next_cohort_interest").select("user_id, created_at, notified_at, from_cohort_id").order("created_at");
    const rows = (data || []) as Omit<Interest, "name" | "email">[];
    if (!rows.length) return setInterest([]);
    const { data: prof } = await supabase.from("profiles").select("id, full_name, email").in("id", rows.map((r) => r.user_id));
    const pm = new Map(((prof || []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p]));
    setInterest(rows.map((r) => ({ ...r, name: pm.get(r.user_id)?.full_name || pm.get(r.user_id)?.email || "Aluno", email: pm.get(r.user_id)?.email || "" })));
  }, []);
  useEffect(() => {
    void loadInterest();
  }, [loadInterest]);

  // Formulário e formatura acompanham a turma escolhida.
  useEffect(() => {
    setConfirmClose(false);
    setConfirmDelete(false);
    setFormErr(false);
    if (isNew) return;
    if (!sel) return setForm(null);
    setForm({ name: sel.name, year: String(sel.year), semester: String(sel.semester), start: sel.start_date, end: sel.end_date });
    setGrad(null);
    void supabase
      .from("calendar_events")
      .select("id, event_date, start_time, location, description")
      .eq("event_type", "formatura")
      .eq("cohort_id", sel.id)
      .order("event_date")
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        const g: Grad = {
          id: data?.id ?? null,
          date: data?.event_date ?? "",
          time: data?.start_time?.slice(0, 5) ?? "",
          location: data?.location ?? "",
          description: data?.description ?? "",
        };
        setGrad(g);
        setGradSaved(g);
      });
  }, [sel?.id, isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const formDirty = useMemo(() => {
    if (isNew) return true;
    if (!sel || !form) return false;
    return form.name !== sel.name || form.year !== String(sel.year) || form.semester !== String(sel.semester) || form.start !== sel.start_date || form.end !== sel.end_date;
  }, [form, sel, isNew]);
  const gradDirty = !!grad && !!gradSaved && JSON.stringify(grad) !== JSON.stringify(gradSaved);

  const pick = (id: string) => {
    setIsNew(false);
    setPickedFor({ menu: selectedCohortId, id });
  };

  function openNew() {
    const y = new Date().getFullYear() + 1;
    setIsNew(true);
    setForm({ name: `Turma ${y}`, year: String(y), semester: "1", start: "", end: "" });
    setFormErr(false);
  }

  async function saveForm() {
    if (!form || saving) return;
    if (!form.name.trim() || !form.start || !form.end || !form.year) return setFormErr(true);
    if (form.end <= form.start) return toast.error("A data de fim precisa ser depois do início.");
    setSaving(true);
    const row = { name: form.name.trim(), year: Number(form.year), semester: Number(form.semester), start_date: form.start, end_date: form.end };
    const res = isNew
      ? await supabase.from("cohorts").insert({ ...row, is_active: true }).select("id").single()
      : await supabase.from("cohorts").update(row).eq("id", sel!.id).select("id").single();
    setSaving(false);
    if (res.error) return toast.error("Não foi possível salvar", { description: res.error.message });
    await refreshCohorts();
    if (isNew) {
      setIsNew(false);
      setSelectedCohortId(res.data.id);
      setPickedFor(null);
      toast.success("Turma criada", { description: "Ela já está escolhida no menu. Agora convide os alunos em Alunos e monte as aulas em Módulos e aulas." });
    } else {
      toast.success("Turma atualizada", { description: "As datas novas valem para o calendário e para os percentuais." });
    }
  }

  async function saveGrad() {
    if (!sel || !grad || !user || gradBusy) return;
    if (!grad.date) return toast.error("Informe a data da formatura.");
    setGradBusy(true);
    const row = {
      title: "Formatura da turma",
      event_type: "formatura",
      cohort_id: sel.id,
      event_date: grad.date,
      start_time: grad.time || null,
      location: grad.location.trim() || null,
      description: grad.description.trim() || null,
    };
    const res = grad.id
      ? await supabase.from("calendar_events").update(row).eq("id", grad.id).select("id").single()
      : await supabase.from("calendar_events").insert({ ...row, created_by: user.id }).select("id").single();
    setGradBusy(false);
    if (res.error) return toast.error("Não foi possível salvar a formatura", { description: res.error.message });
    const g = { ...grad, id: res.data.id };
    setGrad(g);
    setGradSaved(g);
    toast.success("Formatura salva", { description: "Os alunos veem a data no calendário, no perfil e na tela de conclusão." });
  }

  async function removeGrad() {
    if (!grad?.id || gradBusy) return;
    setGradBusy(true);
    const { error } = await supabase.from("calendar_events").delete().eq("id", grad.id);
    setGradBusy(false);
    if (error) return toast.error("Não foi possível remover", { description: error.message });
    const g: Grad = { id: null, date: "", time: "", location: "", description: "" };
    setGrad(g);
    setGradSaved(g);
    toast.success("Formatura removida");
  }

  async function setActive(active: boolean) {
    if (!sel) return;
    const { error } = await supabase.from("cohorts").update({ is_active: active }).eq("id", sel.id);
    if (error) return toast.error("Não foi possível alterar", { description: error.message });
    setConfirmClose(false);
    await refreshCohorts();
    toast.success(active ? "Turma reaberta" : "Turma encerrada", {
      description: active
        ? "Os alunos voltam a ver o portal da turma."
        : "Quem cumpriu os critérios vê a tela de conclusão; os outros, a de turma encerrada.",
    });
  }

  async function setGps(on: boolean) {
    if (!sel) return;
    const { error } = await supabase.from("cohorts").update({ gps_obrigatorio: on }).eq("id", sel.id);
    if (error) return toast.error("Não foi possível alterar", { description: error.message });
    await refreshCohorts();
    toast.success(on ? "Localização exigida" : "Localização desligada", {
      description: on ? "O aluno só registra presença perto do local da aula." : "O aluno volta a registrar presença de qualquer lugar.",
    });
  }

  async function removeCohort() {
    if (!sel) return;
    const { error } = await supabase.from("cohorts").delete().eq("id", sel.id);
    if (error) return toast.error("Não foi possível excluir", { description: error.message });
    if (selectedCohortId === sel.id) setSelectedCohortId(null);
    setPickedFor(null);
    await refreshCohorts();
    toast.success("Turma excluída");
  }

  const waiting = interest.filter((i) => !i.notified_at);
  async function notifyInterest() {
    if (!waiting.length) return;
    setNotifying(true);
    const { data, error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "next_cohort", user_ids: waiting.map((i) => i.user_id) },
    });
    setNotifying(false);
    if (error) return toast.error("Não foi possível avisar", { description: error.message });
    const n = (data as { sent?: number } | null)?.sent ?? 0;
    toast.success("Aviso enviado", { description: `${n} ${n === 1 ? "pessoa recebeu" : "pessoas receberam"} notificação e e-mail sobre as inscrições.` });
    void loadInterest();
  }
  async function copyEmails() {
    const list = waiting.map((i) => i.email).filter(Boolean).join(", ");
    try {
      await navigator.clipboard.writeText(list);
      toast.success("E-mails copiados", { description: list });
    } catch {
      toast.error("Não foi possível copiar", { description: list });
    }
  }

  // Progresso do período
  let prog = 0;
  let progText = "";
  if (sel) {
    const a = new Date(`${sel.start_date}T12:00:00`).getTime();
    const b = new Date(`${sel.end_date}T12:00:00`).getTime();
    const t = Date.now();
    prog = Math.max(0, Math.min(100, Math.round(((t - a) / (b - a)) * 100)));
    progText = t >= b ? "Período encerrado" : t <= a ? "Ainda não começou" : `Semana ${Math.floor((t - a) / 604800000) + 1} de ${Math.ceil((b - a) / 604800000)}`;
  }
  const selMembers = sel ? members[sel.id] || [] : [];
  const selPending = selMembers.filter((id) => pendingIds.has(id)).length;
  const cohortName = (id: string | null) => cohorts.find((c) => c.id === id)?.name ?? "";

  return (
    <PageBody>
      <PageHeader
        eyebrow="Período, situação, formatura e presença de cada turma"
        title="Turmas"
        actions={
          <button type="button" onClick={openNew} className="flex h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90">
            <Plus className="h-4 w-4" />
            Nova turma
          </button>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <nav aria-label="Turmas" className="flex flex-col gap-1 rounded-xl border border-border bg-card p-2">
            {cohorts.length === 0 && <p className="m-0 px-3 py-4 text-sm text-muted-foreground">Nenhuma turma ainda.</p>}
            {cohorts.map((c) => {
              const on = !isNew && sel?.id === c.id;
              const s = statusOf(c);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-current={on}
                  onClick={() => pick(c.id)}
                  className={cn("flex flex-col gap-1 rounded-lg px-3 py-3 text-left", on ? "bg-[#F1EEE7]" : "hover:bg-secondary")}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-[14.5px] font-medium">{c.name}</span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls)}>{s.t}</span>
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {br(c.start_date)} a {br(c.end_date)}
                  </span>
                  <span className="text-[12.5px] text-ink-3">
                    {counts[c.id] ?? 0} {(counts[c.id] ?? 0) === 1 ? "aluno" : "alunos"}
                  </span>
                </button>
              );
            })}
          </nav>

          <section className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-5">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">Próxima turma</span>
            <span className="text-[16px] font-semibold">
              {waiting.length
                ? `${waiting.length} ${waiting.length === 1 ? "pessoa quer ser avisada" : "pessoas querem ser avisadas"}`
                : "Ninguém esperando aviso"}
            </span>
            <span className="text-[13px] leading-normal text-ink-3">Pediram na tela de turma encerrada. Quando abrirem as inscrições, avise por aqui.</span>
            {waiting.map((i) => (
              <span key={i.user_id} className="flex items-baseline justify-between gap-3 border-t border-line-soft pt-2.5 text-[13.5px]">
                {i.name}
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {[cohortName(i.from_cohort_id), br(i.created_at.slice(0, 10)).slice(0, 5)].filter(Boolean).join(" · ")}
                </span>
              </span>
            ))}
            {waiting.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void notifyInterest()}
                  disabled={notifying}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60"
                >
                  {notifying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Avisar que abriu
                </button>
                <button type="button" onClick={() => void copyEmails()} className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary">
                  <Copy className="h-3.5 w-3.5" />
                  Copiar e-mails
                </button>
              </div>
            )}
            {interest.length > waiting.length && (
              <span className="text-xs text-muted-foreground">
                {interest.length - waiting.length} já {interest.length - waiting.length === 1 ? "foi avisada" : "foram avisadas"}.
              </span>
            )}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {sel && !isNew && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_170px_200px]">
              <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-card px-5 py-4">
                <span className="flex justify-between font-mono text-[11px] text-muted-foreground">
                  <span>{br(sel.start_date)}</span>
                  <span className="font-sans text-[13px] font-semibold text-foreground">{progText}</span>
                  <span>{br(sel.end_date)}</span>
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-[#EEEBE4]">
                  <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${prog}%` }} />
                </span>
                <span className="text-xs leading-normal text-muted-foreground">
                  A data de fim não encerra a turma sozinha: encerre abaixo, em Situação, quando o curso terminar.
                </span>
              </section>
              <section className="flex flex-col gap-1 rounded-xl border border-border bg-card px-5 py-4">
                <span className="text-[13px] text-ink-3">Alunos</span>
                <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">{selMembers.length}</span>
                <span className="text-xs text-muted-foreground">{selPending ? `${selPending} com convite pendente` : "todos já entraram"}</span>
              </section>
              <section className="flex flex-col gap-1 rounded-xl border border-border bg-card px-5 py-4">
                <span className="text-[13px] text-ink-3">Formatura</span>
                {gradSaved?.date ? (
                  <>
                    <span className="text-[26px] font-medium leading-none tracking-[-0.02em]">{br(gradSaved.date)}</span>
                    <span className="truncate text-xs text-muted-foreground">{[gradSaved.time, gradSaved.location].filter(Boolean).join(" · ") || "sem hora e local"}</span>
                  </>
                ) : (
                  <>
                    <span className="text-[17px] font-semibold text-[#8A3517]">Sem data</span>
                    <span className="text-xs text-muted-foreground">cadastre abaixo</span>
                  </>
                )}
              </section>
            </div>
          )}

          {form && (
            <section className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
              <h2 className="m-0 text-[20px] font-semibold tracking-[-0.01em]">{isNew ? "Nova turma" : "Dados da turma"}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_110px_110px]">
                <label className={labelCls}>
                  Nome
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} className={cn(field, formErr && !form.name.trim() && "border-[1.5px] border-[#B4552B]")} />
                </label>
                <label className={labelCls}>
                  Ano
                  <input type="number" inputMode="numeric" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} className={field} />
                </label>
                <label className={labelCls}>
                  Semestre
                  <select value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} className={field}>
                    <option value="1">1º</option>
                    <option value="2">2º</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={labelCls}>
                  Início
                  <input type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className={cn(field, formErr && !form.start && "border-[1.5px] border-[#B4552B]")} />
                </label>
                <label className={labelCls}>
                  Fim
                  <input type="date" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className={cn(field, formErr && !form.end && "border-[1.5px] border-[#B4552B]")} />
                </label>
              </div>
              {formErr && <span className="-mt-2 text-[13px] text-[#8A3517]">Preencha o nome, o ano e as datas de início e fim.</span>}
              {!isNew && <span className="-mt-2 text-xs text-muted-foreground">Início e fim definem quais aulas contam para a turma e os percentuais de cada aluno.</span>}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => void saveForm()}
                  disabled={!formDirty || saving}
                  className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:bg-[#E4E0D6] disabled:text-muted-foreground"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isNew ? "Criar turma" : "Salvar alterações"}
                </button>
                {isNew && (
                  <button type="button" onClick={() => setIsNew(false)} className="h-11 rounded-lg px-4 text-sm text-ink-3 hover:text-foreground">
                    Cancelar
                  </button>
                )}
              </div>
            </section>
          )}

          {sel && !isNew && grad && (
            <section className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
              <div className="flex flex-col gap-1">
                <h2 className="m-0 text-[20px] font-semibold tracking-[-0.01em]">Formatura</h2>
                <span className="text-[13px] leading-normal text-ink-3">
                  Cerimônia presencial em que os formandos recebem o certificado impresso. Aparece para o aluno no calendário, no perfil e na tela de conclusão.
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[180px_130px_minmax(0,1fr)]">
                <label className={labelCls}>
                  Data
                  <input type="date" value={grad.date} onChange={(e) => setGrad({ ...grad, date: e.target.value })} className={field} />
                </label>
                <label className={labelCls}>
                  Hora
                  <input type="time" value={grad.time} onChange={(e) => setGrad({ ...grad, time: e.target.value })} className={field} />
                </label>
                <label className={labelCls}>
                  Local
                  <input value={grad.location} onChange={(e) => setGrad({ ...grad, location: e.target.value })} maxLength={120} placeholder="Ex.: Templo principal" className={field} />
                </label>
              </div>
              <label className={labelCls}>
                <span>
                  Observação <span className="font-normal text-muted-foreground">(opcional)</span>
                </span>
                <textarea
                  rows={2}
                  value={grad.description}
                  onChange={(e) => setGrad({ ...grad, description: e.target.value })}
                  maxLength={400}
                  placeholder="Ex.: chegar 30 minutos antes para a foto da turma."
                  className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-[14.5px] font-normal leading-normal focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void saveGrad()}
                  disabled={!gradDirty || gradBusy}
                  className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:bg-[#E4E0D6] disabled:text-muted-foreground"
                >
                  {gradBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {grad.id ? "Salvar formatura" : "Cadastrar formatura"}
                </button>
                {grad.id && (
                  <button type="button" onClick={() => void removeGrad()} disabled={gradBusy} className="h-11 px-3 text-sm text-[#8A3517] hover:underline">
                    Remover formatura
                  </button>
                )}
              </div>
            </section>
          )}

          {sel && !isNew && (
            <section className="flex flex-col rounded-xl border border-border bg-card px-5 sm:px-7">
              <div className="flex items-start justify-between gap-6 py-5">
                <div className="flex flex-col gap-1">
                  <span className="text-[16px] font-semibold">Situação: {sel.is_active ? "ativa" : "encerrada"}</span>
                  <span className="text-[13px] leading-normal text-ink-3">
                    {sel.is_active
                      ? "Os alunos usam o portal da turma. Ao encerrar, quem cumpriu os critérios passa a ver a tela de conclusão (com a avaliação do curso); os outros, a tela de turma encerrada."
                      : "Os alunos veem a tela de conclusão ou de turma encerrada. Presença, leituras, questionários e TCC não recebem mais registros."}
                  </span>
                </div>
                <Switch on={sel.is_active} label="Turma ativa" onClick={() => (sel.is_active ? setConfirmClose(true) : void setActive(true))} />
              </div>
              {confirmClose && (
                <div className="-mt-1 mb-5 flex flex-col gap-3 rounded-lg bg-[#F7EEDC] px-4 py-4">
                  <span className="text-[14.5px] font-semibold text-[#5A4214]">Encerrar a {sel.name}?</span>
                  <span className="text-[13.5px] leading-normal text-[#6B4E17]">
                    Confira antes se o último TCC foi avaliado e se a presença da última aula está completa: o resultado de cada aluno passa a valer como final.
                    {sel.end_date > today() ? ` A data de fim cadastrada ainda não chegou (${br(sel.end_date)}).` : ""}
                  </span>
                  <div className="flex gap-2.5">
                    <button type="button" onClick={() => void setActive(false)} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90">
                      Encerrar turma
                    </button>
                    <button type="button" onClick={() => setConfirmClose(false)} className="h-10 rounded-lg border border-input bg-card px-4 text-sm text-ink-2 hover:bg-secondary">
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
              <div className="flex items-start justify-between gap-6 border-t border-border py-5">
                <div className="flex flex-col gap-1">
                  <span className="text-[16px] font-semibold">Exigir localização para registrar presença</span>
                  <span className="text-[13px] leading-normal text-ink-3">
                    {sel.gps_obrigatorio
                      ? "Ligado: o celular só aceita o registro perto do local da aula."
                      : "Desligado: o aluno registra presença de qualquer lugar."}
                  </span>
                  {sel.gps_obrigatorio && (
                    <button type="button" onClick={() => setLocOpen(true)} className="mt-1.5 flex h-9 items-center gap-1.5 self-start rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary">
                      <MapPin className="h-3.5 w-3.5" />
                      Local da aula
                    </button>
                  )}
                </div>
                <Switch on={sel.gps_obrigatorio} label="Exigir localização" onClick={() => void setGps(!sel.gps_obrigatorio)} />
              </div>
              {selMembers.length === 0 && (
                <div className="flex items-center justify-between gap-6 border-t border-border py-5">
                  <span className="text-[13px] leading-normal text-ink-3">Turma sem alunos. Se foi criada por engano, dá para excluir.</span>
                  {confirmDelete ? (
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => void removeCohort()} className="h-9 rounded-lg bg-[#8A3517] px-3 text-[13px] font-medium text-white hover:bg-[#7A2E13]">
                        Excluir de vez
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(false)} className="h-9 px-2 text-[13px] text-ink-3">
                        Cancelar
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelete(true)} className="shrink-0 text-[13px] text-[#8A3517] hover:underline">
                      Excluir turma
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
          {!sel && !isNew && <p className="m-0 text-sm text-muted-foreground">Crie a primeira turma em “Nova turma”.</p>}
        </div>
      </div>
      <ClassLocationPanel open={locOpen} onOpenChange={setLocOpen} />
    </PageBody>
  );
}
