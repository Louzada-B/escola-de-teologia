import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bell, Check, Download, Image as ImageIcon, Loader2, Search, X } from "lucide-react";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import { useGestaoPainel } from "@/hooks/useGestaoPainel";
import { CARD_SIZE, QUOTE_MAX, downloadCanvas, drawCohortCard, drawTestimonial, loadCardFonts, slug, type CardFormat } from "@/lib/shareCards";
import { ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Gestão · Avaliação do curso.
 *
 * A avaliação aparece para o formando na tela de conclusão, depois que a turma é
 * encerrada (antes disso ele não chega nela). Por isso "Responderam X de Y" conta só
 * quem concluiu. Quem não concluiu pode deixar um comentário opcional (exit_feedback).
 * Os cards para redes sociais são gerados no navegador: depoimento só de quem autorizou
 * (publicity_consent), e o card da turma só com números.
 */

type Ev = {
  id: string;
  user_id: string;
  overall_rating: number;
  professors_rating: number;
  liked_most: string;
  improvements: string;
  would_recommend: boolean;
  additional_comments: string | null;
  publicity_consent: "name" | "anonymous" | "none";
  created_at: string;
};
type Exit = { id: string; user_id: string; liked: string | null; improve: string | null; created_at: string };
type Filter = "todas" | "baixas" | "comentario" | "autorizados";
type Studio = { id: string; format: CardFormat; src: "liked" | "extra"; text: string; sig: string };
type CohortStudio = { format: CardFormat; headline: string; show: Record<string, boolean> };

const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const br = (d: string) => d.split("-").reverse().join("/");
const dmy = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)}/${d.getFullYear()}`;
};
const firstNames = (n: string) => {
  const w = n.trim().split(/\s+/);
  return w.length > 2 ? w.slice(0, -1).join(" ") : w[0] || "";
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const dec = (n: number) => n.toFixed(1).replace(".", ",");
const CONSENT: Record<Ev["publicity_consent"], string> = {
  name: "Divulgação: autorizou com o nome",
  anonymous: "Divulgação: autorizou sem o nome",
  none: "Divulgação: não autorizou",
};

function csvCell(v: string | number) {
  const s = String(v ?? "");
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function Stars({ n }: { n: number }) {
  return (
    <span className="font-mono text-[13px] tracking-[1px] text-gold" aria-label={`${n} de 5`}>
      {"★".repeat(n)}
      <span className="text-[#D8D3C8]">{"★".repeat(5 - n)}</span>
    </span>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex self-start rounded-lg border border-input bg-card p-1">
      {options.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={cn("h-8 rounded-md px-3 text-[13px]", value === k ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Prévia = o próprio canvas, redesenhado a cada mudança. */
function CardCanvas({ draw, format, canvasRef }: { draw: (c: HTMLCanvasElement) => void; format: CardFormat; canvasRef: React.MutableRefObject<HTMLCanvasElement | null> }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void loadCardFonts().then(() => setReady(true));
  }, []);
  useEffect(() => {
    if (ready && canvasRef.current) draw(canvasRef.current);
  });
  const { w, h } = CARD_SIZE[format];
  return (
    <div className="flex flex-col items-center gap-2">
      <canvas ref={canvasRef} className="w-[260px] rounded-md shadow-[0_8px_30px_rgba(22,32,58,0.14)]" style={{ aspectRatio: `${w} / ${h}` }} />
      <span className="font-mono text-[11px] text-muted-foreground">{CARD_SIZE[format].label}</span>
    </div>
  );
}

export default function GestaoAvaliacoes() {
  const { selectedCohort } = useCohort();
  const { data: p } = useGestaoPainel();
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [exits, setExits] = useState<Exit[]>([]);
  const [filter, setFilter] = useState<Filter>("todas");
  const [q, setQ] = useState("");
  const [studio, setStudio] = useState<Studio | null>(null);
  const [cohortCard, setCohortCard] = useState<CohortStudio | null>(null);
  const [reminding, setReminding] = useState(false);
  const [reminded, setReminded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cohortCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!selectedCohort) return;
    setEvs(null);
    setStudio(null);
    setCohortCard(null);
    setReminded(false);
    void Promise.all([
      supabase
        .from("course_evaluations")
        .select("id, user_id, overall_rating, professors_rating, liked_most, improvements, would_recommend, additional_comments, publicity_consent, created_at")
        .eq("cohort_id", selectedCohort.id)
        .order("created_at", { ascending: false }),
      supabase.from("exit_feedback").select("id, user_id, liked, improve, created_at").eq("cohort_id", selectedCohort.id).order("created_at"),
    ]).then(([e, x]) => {
      setEvs((e.data || []) as Ev[]);
      setExits(((x.data || []) as Exit[]).filter((r) => r.liked?.trim() || r.improve?.trim()));
    });
  }, [selectedCohort]);

  const nameOf = useMemo(() => {
    const m = new Map((p?.students || []).map((s) => [s.id, s.name]));
    return (id: string) => m.get(id) || "Aluno";
  }, [p]);

  if (!selectedCohort) {
    return (
      <PageBody>
        <PageHeader eyebrow="Gestão" title="Avaliação do curso" description="Escolha uma turma no menu para ver as avaliações." />
      </PageBody>
    );
  }
  if (!evs || !p) {
    return (
      <PageBody>
        <div className="flex justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      </PageBody>
    );
  }

  const closed = !selectedCohort.is_active;
  const formandos = p.students.filter((s) => s.eligible);
  const answered = new Set(evs.map((e) => e.user_id));
  const missing = closed ? formandos.filter((s) => !answered.has(s.id)) : [];
  // Quem pode responder: os formandos (e quem já respondeu, se a regra de conclusão mudou depois).
  const total = new Set([...formandos.map((s) => s.id), ...answered]).size;
  const n = evs.length;
  const gAvg = avg(evs.map((e) => e.overall_rating));
  const pAvg = avg(evs.map((e) => e.professors_rating));
  const recN = evs.filter((e) => e.would_recommend).length;
  const recPct = n ? Math.round((recN / n) * 100) : 0;
  const dist = (k: "overall_rating" | "professors_rating") => [5, 4, 3, 2, 1].map((s) => ({ s, c: evs.filter((e) => e[k] === s).length }));

  const counts: Record<Filter, number> = {
    todas: n,
    baixas: evs.filter((e) => e.overall_rating <= 3 || !e.would_recommend).length,
    comentario: evs.filter((e) => e.additional_comments?.trim()).length,
    autorizados: evs.filter((e) => e.publicity_consent !== "none").length,
  };
  const term = fold(q.trim());
  const shown = evs.filter((e) => {
    if (filter === "baixas" && e.overall_rating > 3 && e.would_recommend) return false;
    if (filter === "comentario" && !e.additional_comments?.trim()) return false;
    if (filter === "autorizados" && e.publicity_consent === "none") return false;
    if (term && !fold([nameOf(e.user_id), e.liked_most, e.improvements, e.additional_comments || ""].join(" ")).includes(term)) return false;
    return true;
  });

  const STATS = [
    { k: "nota", value: dec(gAvg), label: "de 5 na avaliação geral do curso" },
    { k: "rec", value: `${recPct}%`, label: "recomendariam o curso a alguém da igreja" },
    { k: "form", value: String(formandos.length), label: `${formandos.length === 1 ? "formando" : "formandos"} na ${selectedCohort.name}` },
  ];

  async function remind() {
    if (!missing.length) return;
    setReminding(true);
    const { error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "evaluation", user_ids: missing.map((s) => s.id) },
    });
    setReminding(false);
    if (error) return toast.error("Não foi possível enviar o lembrete", { description: error.message });
    setReminded(true);
    toast.success("Lembrete enviado", { description: `${missing.length} ${missing.length === 1 ? "formando recebe" : "formandos recebem"} notificação e e-mail.` });
  }

  function exportCsv() {
    if (!selectedCohort) return;
    const head = ["Aluno", "Data", "Curso (1 a 5)", "Professores (1 a 5)", "Recomendaria", "O que mais gostou", "O que poderia melhorar", "Comentário", "Divulgação"];
    const lines = evs!.map((e) =>
      [
        nameOf(e.user_id),
        dmy(e.created_at),
        e.overall_rating,
        e.professors_rating,
        e.would_recommend ? "Sim" : "Não",
        e.liked_most,
        e.improvements,
        e.additional_comments || "",
        { name: "Com o nome", anonymous: "Sem o nome", none: "Não autorizou" }[e.publicity_consent],
      ]
        .map(csvCell)
        .join(";"),
    );
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Avaliacoes - ${selectedCohort.name}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const openStudio = (e: Ev) => {
    setCohortCard(null);
    setStudio(studio?.id === e.id ? null : { id: e.id, format: "feed", src: "liked", text: e.liked_most.trim().slice(0, QUOTE_MAX), sig: firstNames(nameOf(e.user_id)) });
  };

  const DistBars = ({ k }: { k: "overall_rating" | "professors_rating" }) => (
    <div className="flex flex-col gap-1 pt-1">
      {dist(k).map(({ s, c }) => (
        <span key={s} className="flex items-center gap-2" title={`${s} ${s === 1 ? "estrela" : "estrelas"}: ${c} ${c === 1 ? "resposta" : "respostas"}`}>
          <span className="w-3 font-mono text-[10.5px] text-muted-foreground">{s}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EEEBE4]">
            <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${n ? (c / n) * 100 : 0}%` }} />
          </span>
          <span className="w-5 text-right font-mono text-[10.5px] text-muted-foreground">{c}</span>
        </span>
      ))}
    </div>
  );

  return (
    <PageBody>
      <PageHeader
        eyebrow={
          closed
            ? `${selectedCohort.name} · aberta desde ${br(selectedCohort.end_date)} · ${n} ${n === 1 ? "resposta" : "respostas"}`
            : `${selectedCohort.name} · abre quando a turma for encerrada`
        }
        title="Avaliação do curso"
        actions={
          n > 0 && (
            <div className="flex gap-2.5">
              <button type="button" onClick={exportCsv} className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Exportar planilha</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudio(null);
                  setCohortCard(cohortCard ? null : { format: "feed", headline: "Mais uma turma formada.", show: {} });
                }}
                className="flex h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-[13.5px] font-medium text-white hover:bg-primary/90"
              >
                <ImageIcon className="h-4 w-4" />
                Card da turma
              </button>
            </div>
          )
        }
      />

      {cohortCard && (
        <section className="grid grid-cols-1 items-start gap-8 rounded-xl border border-border bg-card px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-[17px] font-semibold">Card da turma</span>
                <span className="text-[13px] text-muted-foreground">Só números, sem nome de ninguém. Bom para o post da formatura.</span>
              </div>
              <button type="button" onClick={() => setCohortCard(null)} aria-label="Fechar" className="flex h-8 w-8 items-center justify-center rounded-md text-ink-3 hover:bg-secondary">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5 text-[13px] font-medium">
              Formato
              <Segmented value={cohortCard.format} options={[["feed", "Feed · 4:5"], ["stories", "Stories · 9:16"]]} onChange={(f) => setCohortCard({ ...cohortCard, format: f })} />
            </div>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
              Título
              <input
                value={cohortCard.headline}
                maxLength={60}
                onChange={(e) => setCohortCard({ ...cohortCard, headline: e.target.value })}
                className="h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] font-normal focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
            <fieldset className="flex flex-col gap-2 text-[13px] font-medium">
              <legend className="pb-1.5">Números no card</legend>
              {STATS.map((s) => {
                const on = cohortCard.show[s.k] !== false;
                const onCount = STATS.filter((x) => cohortCard.show[x.k] !== false).length;
                return (
                  <label key={s.k} className="flex items-center gap-2.5 font-normal">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={on && onCount === 1}
                      onChange={() => setCohortCard({ ...cohortCard, show: { ...cohortCard.show, [s.k]: !on } })}
                      className="h-4 w-4 accent-[#1F3051]"
                    />
                    <span className="font-semibold">{s.value}</span>
                    <span className="text-ink-3">{s.label}</span>
                  </label>
                );
              })}
            </fieldset>
            <button
              type="button"
              onClick={() => cohortCanvasRef.current && downloadCanvas(cohortCanvasRef.current, `${slug(selectedCohort.name)}-${cohortCard.format}.png`)}
              className="flex h-11 items-center gap-2 self-start rounded-lg bg-primary px-5 text-sm font-medium text-white hover:bg-primary/90"
            >
              <Download className="h-4 w-4" />
              Baixar PNG
            </button>
          </div>
          <CardCanvas
            canvasRef={cohortCanvasRef}
            format={cohortCard.format}
            draw={(c) =>
              drawCohortCard(c, {
                format: cohortCard.format,
                cohort: selectedCohort.name,
                headline: cohortCard.headline,
                stats: STATS.filter((s) => cohortCard.show[s.k] !== false),
              })
            }
          />
        </section>
      )}

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        <div className="flex flex-col gap-2 bg-card px-5 py-5">
          <span className="text-[13px] text-ink-3">Responderam</span>
          <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">
            {n}
            <span className="text-base font-normal text-muted-foreground"> de {total}</span>
          </span>
          <span className="h-1.5 overflow-hidden rounded-full bg-[#EEEBE4]">
            <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
          </span>
          <span className="text-xs text-muted-foreground">só quem concluiu avalia</span>
        </div>
        <div className="flex flex-col gap-1.5 bg-card px-5 py-5">
          <span className="text-[13px] text-ink-3">Curso, de forma geral</span>
          <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">
            {n ? dec(gAvg) : "—"}
            <span className="text-base font-normal text-muted-foreground"> de 5</span>
          </span>
          {n > 0 && <DistBars k="overall_rating" />}
        </div>
        <div className="flex flex-col gap-1.5 bg-card px-5 py-5">
          <span className="text-[13px] text-ink-3">Professores</span>
          <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">
            {n ? dec(pAvg) : "—"}
            <span className="text-base font-normal text-muted-foreground"> de 5</span>
          </span>
          {n > 0 && <DistBars k="professors_rating" />}
        </div>
        <div className="flex flex-col gap-2 bg-card px-5 py-5">
          <span className="text-[13px] text-ink-3">Recomendariam a alguém da igreja</span>
          <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">{n ? `${recPct}%` : "—"}</span>
          {n > 0 && <span className="text-xs text-muted-foreground">{recN} de {n} disseram sim</span>}
        </div>
      </section>

      {!closed ? (
        <p className="m-0 rounded-xl border border-dashed border-[#C9C3B5] px-5 py-4 text-[13.5px] leading-normal text-ink-3">
          A avaliação aparece para cada formando na tela de conclusão, depois que a turma é encerrada em {br(selectedCohort.end_date)}. Antes disso não há respostas.
        </p>
      ) : (
        missing.length > 0 && (
          <section className="flex flex-col gap-3 rounded-xl border border-[#EADFC6] bg-[#F7EEDC]/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
            <span className="text-[13.5px] leading-normal text-[#5A4214]">
              <span className="font-semibold">
                {missing.length} {missing.length === 1 ? "formando ainda não respondeu" : "formandos ainda não responderam"}:
              </span>{" "}
              {missing.map((s) => s.name).join(", ")}.
            </span>
            {reminded ? (
              <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-primary">
                <Check className="h-4 w-4" />
                Lembrete enviado agora
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void remind()}
                disabled={reminding}
                className="flex h-10 shrink-0 items-center gap-2 self-start rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60 sm:self-auto"
              >
                {reminding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
                Enviar lembrete
              </button>
            )}
          </section>
        )
      )}

      {exits.length > 0 && (
        <section className="flex flex-col rounded-xl border border-border bg-card px-5 py-5 sm:px-7">
          <div className="flex flex-col gap-1 pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">De quem não concluiu</span>
              <span className="text-[17px] font-semibold">
                {exits.length} {exits.length === 1 ? "comentário" : "comentários"}
              </span>
            </div>
            <span className="max-w-[360px] text-xs leading-normal text-muted-foreground sm:text-right">
              Enviados na tela de turma encerrada, sem notas. Opcional para o aluno e só visível para a gestão.
            </span>
          </div>
          {exits.map((x) => (
            <div key={x.id} className="grid grid-cols-1 gap-3 border-t border-line-soft py-4 md:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
              <span className="flex flex-col gap-0.5">
                <span className="text-[14px] font-medium">{nameOf(x.user_id)}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{dmy(x.created_at)}</span>
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Mais aproveitou</span>
                <span className="text-[14px] leading-normal">{x.liked?.trim() || "—"}</span>
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">Poderíamos fazer melhor</span>
                <span className="text-[14px] leading-normal">{x.improve?.trim() || "—"}</span>
              </span>
            </div>
          ))}
        </section>
      )}

      {n > 0 && (
        <>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["todas", "Todas"],
                  ["baixas", "Nota 3 ou menos, ou não recomendaria"],
                  ["comentario", "Com comentário extra"],
                  ["autorizados", "Autorizados para divulgação"],
                ] as [Filter, string][]
              ).map(([k, label]) => {
                const on = filter === k;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter(k)}
                    className={cn("flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px]", on ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary")}
                  >
                    {label}
                    <span className={cn("font-mono text-xs", on ? "text-gold" : "text-muted-foreground")}>{counts[k]}</span>
                  </button>
                );
              })}
            </div>
            <label className="relative w-full lg:w-[240px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-4" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar nas respostas"
                aria-label="Buscar nas respostas"
                className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </label>
          </div>
          {counts.autorizados === 0 && (
            <p className="-mt-3 m-0 text-[12.5px] text-muted-foreground">
              Nenhuma resposta autorizou divulgação. Respostas enviadas antes da pergunta de divulgação contam como não autorizadas.
            </p>
          )}

          <section className="flex flex-col rounded-xl border border-border bg-card px-5 sm:px-7">
            <div className="hidden grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)] gap-6 border-b border-border py-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground lg:grid">
              <span>Aluno e notas</span>
              <span>O que mais gostou</span>
              <span>O que poderia melhorar</span>
            </div>
            {shown.length === 0 && <p className="m-0 py-6 text-sm text-muted-foreground">Nenhuma resposta nesse filtro.</p>}
            {shown.map((e, i) => {
              const name = nameOf(e.user_id);
              const open = studio?.id === e.id;
              const can = e.publicity_consent !== "none";
              const extra = e.additional_comments?.trim();
              return (
                <div key={e.id} className={cn("flex flex-col gap-4 py-5", i > 0 && "border-t border-line-soft")}>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)] lg:gap-6">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[14.5px] font-medium">{name}</span>
                      <span className="flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
                        Geral <Stars n={e.overall_rating} />
                      </span>
                      <span className="flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
                        Professores <Stars n={e.professors_rating} />
                      </span>
                      <span className={cn("text-[12.5px]", e.would_recommend ? "text-primary" : "font-semibold text-[#8A3517]")}>
                        {e.would_recommend ? "Recomendaria" : "Não recomendaria"}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="font-mono text-[11px] text-muted-foreground">{dmy(e.created_at)}</span>
                        {can ? (
                          <button
                            type="button"
                            onClick={() => openStudio(e)}
                            aria-expanded={open}
                            className="flex h-7 items-center gap-1.5 rounded-md border border-input bg-card px-2.5 text-xs text-ink-2 hover:bg-secondary"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            {open ? "Fechar card" : "Criar card"}
                          </button>
                        ) : (
                          <span className="text-[11.5px] text-ink-4">sem divulgação</span>
                        )}
                      </span>
                      <span className={cn("text-[11.5px]", can ? "text-ink-3" : "text-ink-4")}>{CONSENT[e.publicity_consent]}</span>
                    </div>
                    <p className="m-0 whitespace-pre-line text-[14.5px] leading-[1.55]">{e.liked_most}</p>
                    <div className="flex flex-col gap-2">
                      <p className="m-0 whitespace-pre-line text-[14.5px] leading-[1.55]">{e.improvements}</p>
                      {extra && <p className="m-0 whitespace-pre-line border-l-2 border-gold pl-3 text-[13.5px] leading-[1.55] text-ink-2">{extra}</p>}
                    </div>
                  </div>

                  {open && studio && (
                    <div className="grid grid-cols-1 items-start gap-8 rounded-xl border border-border bg-[#F6F4EF] px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="flex flex-col gap-4">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[16px] font-semibold">Card de depoimento</span>
                          <span className="text-xs text-muted-foreground">{e.publicity_consent === "name" ? "Autorizou com o primeiro nome" : "Autorizou sem o nome"}</span>
                        </div>
                        <div className="flex flex-col gap-1.5 text-[13px] font-medium">
                          Formato
                          <Segmented value={studio.format} options={[["feed", "Feed · 4:5"], ["stories", "Stories · 9:16"]]} onChange={(f) => setStudio({ ...studio, format: f })} />
                        </div>
                        {extra && (
                          <div className="flex flex-col gap-1.5 text-[13px] font-medium">
                            Trecho
                            <Segmented
                              value={studio.src}
                              options={[["liked", "O que mais gostou"], ["extra", "Comentário extra"]]}
                              onChange={(src) => setStudio({ ...studio, src, text: (src === "extra" ? extra : e.liked_most.trim()).slice(0, QUOTE_MAX) })}
                            />
                          </div>
                        )}
                        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
                          <span className="flex justify-between">
                            Texto do card
                            <span className={cn("font-mono text-[11.5px] font-normal", studio.text.length > QUOTE_MAX ? "font-semibold text-[#8A3517]" : "text-muted-foreground")}>
                              {studio.text.length} de {QUOTE_MAX}
                            </span>
                          </span>
                          <textarea
                            rows={4}
                            value={studio.text}
                            onChange={(ev) => setStudio({ ...studio, text: ev.target.value })}
                            className={cn(
                              "w-full resize-y rounded-lg bg-card px-3 py-2.5 text-[14.5px] font-normal leading-normal focus:outline-none focus:ring-2 focus:ring-primary/15",
                              studio.text.length > QUOTE_MAX ? "border-[1.5px] border-[#B4552B]" : "border border-input focus:border-primary",
                            )}
                          />
                          <span className="text-xs font-normal text-muted-foreground">Pode encurtar, mas mantenha as palavras do aluno.</span>
                        </label>
                        {e.publicity_consent === "name" && (
                          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
                            Assinatura
                            <input
                              value={studio.sig}
                              maxLength={40}
                              onChange={(ev) => setStudio({ ...studio, sig: ev.target.value })}
                              className="h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] font-normal focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                            />
                            <span className="text-xs font-normal text-muted-foreground">Só o primeiro nome, como o aluno autorizou.</span>
                          </label>
                        )}
                        <div className="flex gap-2.5">
                          <button
                            type="button"
                            disabled={studio.text.length > QUOTE_MAX || !studio.text.trim()}
                            onClick={() =>
                              canvasRef.current &&
                              downloadCanvas(canvasRef.current, `depoimento-${slug(e.publicity_consent === "name" ? studio.sig : selectedCohort.name)}-${studio.format}.png`)
                            }
                            className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-[#E4E0D6] disabled:text-muted-foreground"
                          >
                            <Download className="h-4 w-4" />
                            Baixar PNG
                          </button>
                          <button type="button" onClick={() => setStudio(null)} className="h-10 rounded-lg border border-input bg-card px-4 text-sm text-ink-2 hover:bg-secondary">
                            Fechar
                          </button>
                        </div>
                      </div>
                      <CardCanvas
                        canvasRef={canvasRef}
                        format={studio.format}
                        draw={(c) =>
                          drawTestimonial(c, {
                            format: studio.format,
                            text: studio.text.slice(0, QUOTE_MAX),
                            sig1: e.publicity_consent === "name" ? studio.sig.trim() || firstNames(name) : selectedCohort.name,
                            sig2: e.publicity_consent === "name" ? `${selectedCohort.name} · Formação Teológica` : "Formação Teológica · Brasa Church",
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
    </PageBody>
  );
}
