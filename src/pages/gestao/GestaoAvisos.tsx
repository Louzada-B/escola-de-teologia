import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Bell, Check, Loader2, Pencil, Plus } from "lucide-react";
import RichEditor from "@/components/gestao/RichEditor";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel } from "@/hooks/useGestaoPainel";
import { htmlToText, sanitizeHtml } from "@/lib/safeHtml";
import { clock, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";

/**
 * Gestão · Avisos: o que chega na central de avisos e no celular do aluno.
 *
 * - Publicar agora grava scheduled_at = agora e chama a send-reminders (type
 *   "announcement"), que lê título e turma do próprio aviso.
 * - Agendado fica com push_sent = false; o agendamento a cada minuto envia na hora.
 * - Editar não manda nova notificação.
 * - Leitura: notification_reads (o aluno marca ao abrir na central). A gestão só lê (Lote H).
 * - Lista: avisos da turma escolhida e os de "Todas as turmas".
 */

type Ann = { id: string; title: string; content: string; cohort_id: string | null; scheduled_at: string; push_sent: boolean | null; created_by: string };
type Draft = { title: string; html: string; target: string; when: "agora" | "agendar"; at: string };

const ALL = "__all__";
const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const stamp = (iso: string) => {
  const d = new Date(iso);
  const y = d.getFullYear() !== new Date().getFullYear() ? `/${d.getFullYear()}` : "";
  return `${ddmm(d)}${y}, ${clock(d)}`;
};
const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

export default function GestaoAvisos() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const { data: p } = useGestaoPainel();
  const [params, setParams] = useSearchParams();
  const selParam = params.get("aviso");
  const isNew = params.get("novo") === "1";
  const isEdit = params.get("editar") === "1" && !!selParam;

  const [items, setItems] = useState<Ann[] | null>(null);
  const [reads, setReads] = useState<Map<string, Set<string>>>(new Map());
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [cohorts, setCohorts] = useState<{ id: string; name: string }[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"publicado" | "agendado">("publicado");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [notified, setNotified] = useState<string | null>(null);

  const closed = selectedCohort ? !selectedCohort.is_active : false;

  const load = useCallback(async () => {
    if (!selectedCohort) return;
    const { data } = await supabase
      .from("announcements")
      .select("id, title, content, cohort_id, scheduled_at, push_sent, created_by")
      .or(`cohort_id.eq.${selectedCohort.id},cohort_id.is.null`)
      .order("scheduled_at", { ascending: false });
    const list = (data || []) as Ann[];
    const ids = list.map((a) => a.id);
    const authorIds = [...new Set(list.map((a) => a.created_by))];
    const [readRes, profRes] = await Promise.all([
      ids.length
        ? fetchAll(() => supabase.from("notification_reads").select("user_id, source_id").eq("source_type", "announcement").in("source_id", ids).order("id"))
        : Promise.resolve({ data: [] }),
      authorIds.length ? supabase.from("profiles").select("id, full_name").in("id", authorIds) : Promise.resolve({ data: [] }),
    ]);
    const m = new Map<string, Set<string>>();
    ((readRes.data || []) as { user_id: string; source_id: string }[]).forEach((r) => {
      if (!m.has(r.source_id)) m.set(r.source_id, new Set());
      m.get(r.source_id)!.add(r.user_id);
    });
    setReads(m);
    setAuthors(Object.fromEntries(((profRes.data || []) as { id: string; full_name: string | null }[]).map((r) => [r.id, r.full_name || ""])));
    setItems(list);
  }, [selectedCohort]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  useEffect(() => {
    void supabase
      .from("cohorts")
      .select("id, name")
      .eq("is_active", true)
      .order("start_date", { ascending: false })
      .then(({ data }) => setCohorts((data || []) as { id: string; name: string }[]));
    void supabase.functions.invoke("students-status").then(({ data }) => {
      const st = (data?.statuses || {}) as Record<string, { last_sign_in_at: string | null }>;
      setPending(new Set(Object.entries(st).filter(([, v]) => !v.last_sign_in_at).map(([k]) => k)));
    });
  }, []);

  const now = Date.now();
  const isScheduled = (a: Ann) => new Date(a.scheduled_at).getTime() > now;
  const active = useMemo(() => (p?.students || []).filter((s) => !pending.has(s.id)), [p, pending]);
  const counts = {
    publicado: (items || []).filter((a) => !isScheduled(a)).length,
    agendado: (items || []).filter((a) => isScheduled(a)).length,
  };
  const shown = (items || [])
    .filter((a) => (filter === "agendado" ? isScheduled(a) : !isScheduled(a)))
    .sort((a, b) => (filter === "agendado" ? a.scheduled_at.localeCompare(b.scheduled_at) : b.scheduled_at.localeCompare(a.scheduled_at)));
  const sel = isNew ? null : (items || []).find((a) => a.id === selParam) ?? (selParam ? null : shown[0] ?? null);
  const turmaName = (a: Ann) => (a.cohort_id ? cohorts.find((c) => c.id === a.cohort_id)?.name || selectedCohort?.name || "Turma" : "Todas as turmas");
  const readBy = (a: Ann) => active.filter((s) => reads.get(a.id)?.has(s.id)).length;

  const go = (next: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    Object.entries(next).forEach(([k, v]) => (v === null ? n.delete(k) : n.set(k, v)));
    setParams(n, { replace: true });
  };

  // Rascunho do formulário: começa do aviso escolhido (editar) ou em branco (novo).
  const editingKey = isNew ? "new" : isEdit && sel ? sel.id : null;
  useEffect(() => {
    if (!editingKey) return setDraft(null);
    if (editingKey === "new") {
      setDraft({ title: "", html: "", target: selectedCohort?.id ?? ALL, when: "agora", at: toLocalInput(new Date(Date.now() + 86400000)) });
    } else if (sel) {
      setDraft({ title: sel.title, html: sel.content, target: sel.cohort_id ?? ALL, when: isScheduled(sel) ? "agendar" : "agora", at: toLocalInput(new Date(sel.scheduled_at)) });
    }
    setErr(null);
  }, [editingKey, selectedCohort?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const openNew = () => {
    setConfirmDel(false);
    go({ novo: "1", aviso: null, editar: null });
  };
  const pick = (id: string | null) => {
    setConfirmDel(false);
    go({ aviso: id, novo: null, editar: null });
  };
  const pickFilter = (f: "publicado" | "agendado") => {
    setFilter(f);
    pick(null);
  };

  async function submit() {
    if (!draft || !user || busy) return;
    const text = htmlToText(draft.html);
    if (!draft.title.trim() || !text) return setErr("Preencha o título e o texto.");
    const editingScheduled = !!sel && !isNew && isScheduled(sel);
    const canSchedule = isNew || editingScheduled;
    const scheduleLater = canSchedule && draft.when === "agendar";
    if (scheduleLater && (!draft.at || new Date(draft.at).getTime() <= Date.now() + 60000)) return setErr("Escolha uma data e hora no futuro para agendar.");
    setBusy(true);
    setErr(null);
    const cohort_id = draft.target === ALL ? null : draft.target;
    const publishNow = canSchedule && !scheduleLater;
    const schedule = publishNow ? { scheduled_at: new Date().toISOString(), push_sent: true } : scheduleLater ? { scheduled_at: new Date(draft.at).toISOString(), push_sent: false } : {};
    const res = isNew
      ? await supabase.from("announcements").insert({ title: draft.title.trim(), content: draft.html, cohort_id, created_by: user.id, ...schedule }).select("id").single()
      : await supabase.from("announcements").update({ title: draft.title.trim(), content: draft.html, cohort_id, ...schedule }).eq("id", sel!.id).select("id").single();
    setBusy(false);
    if (res.error) return toast.error("Não foi possível salvar", { description: res.error.message });
    const id = res.data.id;
    if (publishNow) void supabase.functions.invoke("send-reminders", { body: { type: "announcement", announcement_id: id } });
    toast.success(publishNow ? "Aviso publicado" : scheduleLater ? "Aviso agendado" : "Alterações salvas", {
      description: publishNow
        ? "Já está na central de avisos, e os alunos recebem a notificação no celular."
        : scheduleLater
          ? `Publica em ${stamp(new Date(draft.at).toISOString())}, com notificação no celular.`
          : "Nenhuma notificação nova foi enviada.",
    });
    setFilter(scheduleLater ? "agendado" : publishNow ? "publicado" : filter);
    await load();
    go({ aviso: id, novo: null, editar: null });
  }

  async function remove() {
    if (!sel || busy) return;
    setBusy(true);
    const { error } = await supabase.from("announcements").delete().eq("id", sel.id);
    setBusy(false);
    setConfirmDel(false);
    if (error) return toast.error("Não foi possível excluir", { description: error.message });
    toast.success("Aviso excluído", { description: "Ele sai da central de avisos dos alunos." });
    setItems((cur) => (cur || []).filter((a) => a.id !== sel.id));
    pick(null);
  }

  async function notifyUnread() {
    if (!sel) return;
    const unread = active.filter((s) => !reads.get(sel.id)?.has(s.id));
    if (!unread.length) return;
    setBusy(true);
    const { error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "announcement", ref_id: sel.id, user_ids: unread.map((s) => s.id) },
    });
    setBusy(false);
    if (error) return toast.error("Não foi possível notificar", { description: error.message });
    setNotified(sel.id);
    toast.success("Notificação enviada", { description: `${unread.length} ${unread.length === 1 ? "aluno recebe" : "alunos recebem"} notificação e e-mail.` });
  }

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="Avisos" description="Escolha uma turma no menu para ver os avisos." />
      </PageBody>
    );
  }
  if (!items || !p) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const detailOpen = !!selParam || isNew;
  const editingScheduled = !!sel && !isNew && isScheduled(sel);
  const showWhen = isNew || editingScheduled;
  const author = (sel && authors[sel.created_by]) || "";
  const previewWhen = draft && showWhen && draft.when === "agendar" && draft.at ? stamp(new Date(draft.at).toISOString()) : sel && !isNew ? stamp(sel.scheduled_at) : "Agora";
  const targetOptions = [
    ...cohorts.map((c) => ({ id: c.id, name: c.name })),
    ...(selectedCohort && !cohorts.some((c) => c.id === selectedCohort.id) ? [{ id: selectedCohort.id, name: selectedCohort.name }] : []),
  ];

  const form = draft && (
    <section className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-7">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 text-[20px] font-semibold tracking-[-0.01em]">{isNew ? "Novo aviso" : "Editar aviso"}</h2>
        {!isNew && <span className="text-xs text-muted-foreground">{editingScheduled ? "Ainda não publicado." : "Editar não envia nova notificação."}</span>}
      </div>
      <label className={labelCls}>
        Título
        <input
          value={draft.title}
          onChange={(e) => {
            setDraft({ ...draft, title: e.target.value });
            setErr(null);
          }}
          maxLength={120}
          className={cn(field, err && !draft.title.trim() && "border-[1.5px] border-[#B4552B]")}
        />
      </label>
      <div className={labelCls}>
        Texto
        <RichEditor
          label="Texto do aviso"
          value={draft.html}
          onChange={(html) => {
            setDraft((d) => (d ? { ...d, html } : d));
            setErr(null);
          }}
          placeholder="Escreva o aviso."
          invalid={!!err && !htmlToText(draft.html)}
        />
      </div>
      {err && <span className="-mt-2 text-[13px] text-[#8A3517]">{err}</span>}
      <div className={cn("grid grid-cols-1 gap-5", showWhen && "sm:grid-cols-2")}>
        <label className={labelCls}>
          Para quem
          <select value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} className={field}>
            {targetOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={ALL}>Todas as turmas</option>
          </select>
        </label>
        {showWhen && (
          <div className={labelCls}>
            Quando
            <div className="flex self-start rounded-lg border border-input bg-card p-1">
              {(
                [
                  ["agora", "Publicar agora"],
                  ["agendar", "Agendar"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={draft.when === k}
                  onClick={() => setDraft({ ...draft, when: k })}
                  className={cn("h-9 rounded-md px-3.5 text-[13.5px] font-normal", draft.when === k ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
                >
                  {label}
                </button>
              ))}
            </div>
            {draft.when === "agendar" && (
              <input type="datetime-local" value={draft.at} onChange={(e) => setDraft({ ...draft, at: e.target.value })} className={cn(field, "sm:max-w-[260px]")} />
            )}
            <span className="text-xs font-normal leading-normal text-muted-foreground">
              {draft.when === "agora" ? "Os alunos recebem uma notificação no celular assim que você publicar." : "Na data agendada, o aviso aparece na central e os alunos recebem a notificação."}
            </span>
          </div>
        )}
      </div>
      <div className="flex gap-2.5 border-t border-border pt-5">
        <button type="button" onClick={() => void submit()} disabled={busy} className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {isNew || editingScheduled ? (draft.when === "agora" ? "Publicar e notificar" : isNew ? "Agendar aviso" : "Salvar agendamento") : "Salvar alterações"}
        </button>
        <button type="button" onClick={() => (isNew ? pick(null) : go({ editar: null }))} className="h-11 rounded-lg border border-input bg-card px-5 text-sm text-ink-2 hover:bg-secondary">
          Cancelar
        </button>
      </div>
    </section>
  );

  const preview = draft && (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Como o aluno vê</span>
      <article className="flex flex-col gap-2 rounded-xl border border-dashed border-[#C9C3B5] px-5 py-5 sm:px-6">
        <span className="text-[22px] font-medium leading-[1.2] tracking-[-0.02em]">{draft.title.trim() || "Título do aviso"}</span>
        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">Aviso · {previewWhen}</span>
        {htmlToText(draft.html) ? (
          <div className="aviso-body text-[15.5px] leading-[1.65] text-ink-2" dangerouslySetInnerHTML={{ __html: sanitizeHtml(draft.html) }} />
        ) : (
          <span className="text-sm text-ink-4">O texto aparece aqui.</span>
        )}
      </article>
    </div>
  );

  const detail = sel && !isEdit && (
    <section className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
          {isScheduled(sel) ? `Agendado · ${stamp(sel.scheduled_at)}` : `Publicado em ${stamp(sel.scheduled_at)}`} · {turmaName(sel)}
        </span>
        {!closed && (
          <span className="flex items-center gap-2">
            {confirmDel ? (
              <>
                <span className="text-[13px] text-[#8A3517]">Excluir de vez?</span>
                <button type="button" onClick={() => void remove()} disabled={busy} className="h-9 rounded-lg bg-[#8A3517] px-3 text-[13px] font-medium text-white hover:bg-[#7A2E13] disabled:opacity-60">
                  Excluir
                </button>
                <button type="button" onClick={() => setConfirmDel(false)} className="h-9 rounded-lg px-2 text-[13px] text-ink-3 hover:text-foreground">
                  Cancelar
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setConfirmDel(true)} className="h-9 px-2 text-[13px] text-[#8A3517] hover:underline">
                  Excluir
                </button>
                <button type="button" onClick={() => go({ editar: "1" })} className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary">
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
              </>
            )}
          </span>
        )}
      </div>
      <h2 className="m-0 break-words text-[26px] font-medium leading-[1.2] tracking-[-0.02em] sm:text-[30px]">{sel.title}</h2>
      <div className="aviso-body text-[15.5px] leading-[1.65] text-ink-2" dangerouslySetInnerHTML={{ __html: sanitizeHtml(sel.content) }} />
      {author && <span className="text-[13px] text-ink-3">{author}</span>}

      {isScheduled(sel) ? (
        <p className="m-0 border-t border-border pt-5 text-[13.5px] leading-normal text-ink-3">
          Ainda não publicado. Na data agendada, ele aparece na central de avisos e os alunos recebem a notificação no celular.
        </p>
      ) : (
        (() => {
          const n = readBy(sel);
          const unread = active.filter((s) => !reads.get(sel.id)?.has(s.id));
          return (
            <div className="flex flex-col gap-4 border-t border-border pt-5">
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
                <div className="flex flex-col gap-2">
                  <span className="flex justify-between gap-3">
                    <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Leitura{sel.cohort_id ? "" : ` · ${selectedCohort.name}`}</span>
                    <span className="text-[14px] font-semibold">
                      aberto por {n} de {active.length}
                    </span>
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-[#EEEBE4]">
                    <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${active.length ? (n / active.length) * 100 : 0}%` }} />
                  </span>
                </div>
                {!closed && unread.length > 0 && (
                  notified === sel.id ? (
                    <span className="flex items-center gap-1.5 text-[13px] text-primary">
                      <Check className="h-4 w-4" />
                      Notificação enviada agora
                    </span>
                  ) : (
                    <button type="button" onClick={() => void notifyUnread()} disabled={busy} className="flex h-10 items-center gap-1.5 justify-self-start rounded-lg border border-input bg-card px-3.5 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-60">
                      <Bell className="h-3.5 w-3.5" />
                      Notificar quem não abriu ({unread.length})
                    </button>
                  )
                )}
              </div>
              {unread.length === 0 ? (
                <span className="text-[13px] text-primary">Todos abriram.</span>
              ) : (
                <span className="text-[13px] leading-normal text-ink-3">
                  Não abriram: {unread.map((s) => s.name).join(", ")}.{closed ? " Turma encerrada: não dá mais para notificar." : ""}
                </span>
              )}
            </div>
          );
        })()
      )}
    </section>
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow={closed ? `Turma encerrada em ${selectedCohort.end_date.split("-").reverse().join("/")} · só consulta` : "Chegam na central de avisos e no celular do aluno"}
        title="Avisos"
        actions={
          !closed && (
            <button type="button" onClick={openNew} className="flex h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90">
              <Plus className="h-4 w-4" />
              Novo aviso
            </button>
          )
        }
      />

      <div className={cn("flex flex-wrap gap-2", detailOpen && "hidden lg:flex")}>
        {(
          [
            ["publicado", "Publicados"],
            ["agendado", "Agendados"],
          ] as const
        ).map(([k, label]) => {
          const on = filter === k;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => pickFilter(k)}
              className={cn("flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px]", on ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary")}
            >
              {label}
              <span className={cn("font-mono text-xs", on ? "text-gold" : "text-muted-foreground")}>{counts[k]}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <nav aria-label="Avisos" className={cn("flex flex-col gap-1 rounded-xl border border-border bg-card p-2", detailOpen && "hidden lg:flex")}>
          {shown.length === 0 && (
            <p className="m-0 px-3 py-4 text-sm text-muted-foreground">
              {filter === "agendado" ? "Nenhum aviso agendado." : closed ? "Nenhum aviso publicado para esta turma." : "Nenhum aviso aqui. Use “Novo aviso” para escrever um."}
            </p>
          )}
          {shown.map((a) => {
            const on = !isNew && sel?.id === a.id;
            const n = readBy(a);
            return (
              <button
                key={a.id}
                type="button"
                aria-current={on}
                onClick={() => pick(a.id)}
                className={cn("flex flex-col gap-1 rounded-lg px-3 py-3 text-left", on ? "lg:bg-[#F1EEE7]" : "hover:bg-secondary")}
              >
                <span className="text-[14.5px] font-medium leading-snug">{a.title}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {isScheduled(a) ? `agendado para ${stamp(a.scheduled_at)}` : stamp(a.scheduled_at)} · {turmaName(a)}
                </span>
                {!isScheduled(a) && (
                  <span className="flex items-center gap-3 pt-1">
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-[#EEEBE4]">
                      <span className="block h-1 rounded-full bg-primary" style={{ width: `${active.length ? (n / active.length) * 100 : 0}%` }} />
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {n} de {active.length}
                    </span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className={cn("flex min-w-0 flex-col gap-6", !detailOpen && "hidden lg:flex")}>
          {detailOpen && (
            <button type="button" onClick={() => (isEdit ? go({ editar: null }) : pick(null))} className="flex items-center gap-1.5 self-start text-sm text-ink-3 lg:hidden">
              <ArrowLeft className="h-4 w-4" />
              {isEdit ? "Voltar ao aviso" : "Voltar à lista"}
            </button>
          )}
          {isNew || isEdit ? (
            <>
              {form}
              {preview}
            </>
          ) : (
            detail || (
              <p className="m-0 rounded-xl border border-dashed border-[#C9C3B5] px-6 py-8 text-sm text-ink-3">
                {closed ? "Escolha um aviso na lista." : "Escolha um aviso na lista ou use “Novo aviso” para escrever um."}
              </p>
            )
          )}
        </div>
      </div>
    </PageBody>
  );
}
