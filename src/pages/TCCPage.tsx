import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, Download, FileText, Loader2, Lock, Upload, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import { PageBody } from "@/components/layout/PageHeader";
import { flushAttemptQueue, friendlyError, logActivityAttempt, newAttemptId } from "@/lib/attemptLog";
import { fileDownloadUrl, fileSizeLabel } from "@/lib/fileUrl";
import { clock, ddmm, hm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * TCC do aluno.
 *
 * Status (já no formato do Lote D, que entra na virada):
 *   pending            → aguardando aprovação (pode substituir o arquivo)
 *   changes_requested  → ajustes pedidos (envia nova versão)
 *   rejected           → não aprovado, definitivo (envio fechado)
 *   approved           → aprovado
 * O banco de hoje ainda usa "rejected" para "pode reenviar"; a gestão nova e a
 * migração do Lote D separam os dois casos.
 *
 * Cada versão enviada fica guardada: o arquivo antigo não é mais apagado ao
 * substituir, porque tcc_submission_history aponta para ele.
 */

type Settings = {
  accept_from: string | null;
  deadline: string | null;
  template_path: string | null;
  template_name: string | null;
  instructions: string | null;
};
type Submission = {
  id: string;
  file_path: string;
  file_name: string;
  status: string;
  feedback: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};
type Phase = "none" | "pending" | "changes" | "final" | "approved";

const MAX_BYTES = 20 * 1024 * 1024;
const phaseOf = (s: Submission | null): Phase =>
  !s ? "none" : s.status === "approved" ? "approved" : s.status === "rejected" ? "final" : s.status === "changes_requested" ? "changes" : "pending";

const when = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)}, ${clock(d)}`;
};
const sentLine = (s: Submission) => {
  const d = new Date(s.updated_at || s.created_at);
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? "Enviado hoje" : `Enviado em ${ddmm(d)}`} às ${clock(d)}`;
};

/* ── Etapas ───────────────────────────────────────────────────────── */

function Steps({ phase }: { phase: Phase }) {
  const warn = phase === "changes" || phase === "final";
  const idx = phase === "none" ? 0 : phase === "pending" ? 1 : 2;
  const steps = [
    { label: "Enviar o arquivo", sub: "PDF até 20 MB" },
    { label: "Aguardando aprovação", sub: "o professor avalia" },
    phase === "changes"
      ? { label: "Ajustes pedidos", sub: "envie uma nova versão" }
      : phase === "final"
        ? { label: "Não aprovado", sub: "envio encerrado" }
        : { label: "Aprovado", sub: "formação concluída" },
  ];
  return (
    <ol aria-label="Etapas do TCC" className="m-0 grid list-none gap-4 rounded-xl border border-border bg-card px-5 py-5 sm:grid-cols-3 sm:gap-0 sm:px-7 sm:py-6">
      {steps.map((s, i) => {
        const done = i < idx || (phase === "approved" && i === 2);
        const isWarn = warn && i === 2;
        const current = i === idx && phase !== "approved" && !isWarn;
        return (
          <li key={i} className="flex items-center gap-3.5" aria-current={current ? "step" : undefined}>
            <span
              className={cn(
                "flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border-2 font-mono text-[13px] font-medium",
                isWarn
                  ? "border-destructive-mid bg-card text-destructive"
                  : done
                    ? "border-primary bg-primary text-white"
                    : current
                      ? "border-gold bg-gold text-sidebar"
                      : "border-[#D2CCBE] bg-card text-muted-foreground",
              )}
            >
              {isWarn ? "!" : done ? <Check className="h-4 w-4" strokeWidth={2.8} /> : i + 1}
            </span>
            <span className="flex shrink-0 flex-col gap-0.5">
              <span className={cn("text-[15px] font-semibold", done || current || isWarn ? "text-foreground" : "text-muted-foreground")}>{s.label}</span>
              <span className="text-[12.5px] text-muted-foreground">{s.sub}</span>
            </span>
            {i < 2 && <span className={cn("mx-4 hidden h-0.5 flex-grow rounded-sm sm:block", i < idx ? "bg-primary" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

/* ── Arquivo enviado e comentário ─────────────────────────────────── */

function FileRow({ s, action }: { s: Submission; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 rounded-[10px] border border-border py-3.5 pl-[18px] pr-3.5">
      <span className="flex h-12 w-10 shrink-0 items-end justify-center rounded border border-input bg-[#FBFAF7] pb-1.5 font-mono text-[9.5px] text-gold-ink">PDF</span>
      <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
        <span className="truncate text-[14.5px] font-medium" title={s.file_name}>
          {s.file_name}
        </span>
        <span className="font-mono text-[11.5px] text-muted-foreground">{sentLine(s)}</span>
      </span>
      {action}
    </div>
  );
}

function Feedback({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] bg-[#F6F4EF] px-[18px] py-4">
      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-ink">Comentário do professor</span>
      <p className="m-0 whitespace-pre-line text-[14.5px] leading-[1.6] text-ink-2">{text}</p>
    </div>
  );
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function TCCPage() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sub, setSub] = useState<Submission | null>(null);
  const [cohortId, setCohortId] = useState<string | null>(null);
  const [plantoes, setPlantoes] = useState<{ id: string; event_date: string; start_time: string | null; location: string | null }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    void flushAttemptQueue(user.id);
    logActivityAttempt({ userId: user.id, kind: "view", cohortId: selectedCohort?.id, outcome: "tcc_page" });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Avisa se o aluno tentar fechar a aba no meio do envio.
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  const load = async () => {
    if (!user) return;
    setLoadError(false);
    try {
      const today = new Date().toLocaleDateString("en-CA");
      let cid = selectedCohort?.id ?? null;
      if (!cid) {
        const { data } = await supabase.from("cohort_students").select("cohort_id").eq("user_id", user.id).limit(1).maybeSingle();
        cid = data?.cohort_id ?? null;
      }
      // Cada turma tem a sua configuração (datas, modelo e orientações).
      const [setRes, evRes] = await Promise.all([
        cid
          ? supabase.from("tcc_settings").select("accept_from, deadline, template_path, template_name, instructions").eq("cohort_id", cid).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase.from("calendar_events").select("id, title, event_date, start_time, location, cohort_id").gte("event_date", today).order("event_date"),
      ]);
      if (setRes.error) throw setRes.error;
      setSettings(setRes.data as Settings | null);
      setPlantoes(
        (evRes.data || []).filter((e) => /tcc/i.test(e.title) && (!e.cohort_id || e.cohort_id === selectedCohort?.id)).slice(0, 2),
      );

      setCohortId(cid);
      if (cid) {
        const { data, error: e } = await supabase
          .from("tcc_submissions")
          .select("id, file_path, file_name, status, feedback, reviewed_at, created_at, updated_at")
          .eq("user_id", user.id)
          .eq("cohort_id", cid)
          .maybeSingle();
        if (e) throw e;
        setSub(data as Submission | null);
      }
      setLoaded(true);
    } catch {
      setLoadError(true);
    }
  };
  useEffect(() => {
    void load();
  }, [user?.id, selectedCohort?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = new Date();
  const from = settings?.accept_from ? new Date(settings.accept_from) : null;
  const until = settings?.deadline ? new Date(settings.deadline) : null;
  const beforeOpen = !!from && now < from;
  const afterDeadline = !!until && now > until;
  const isOpen = !!from && !!until && !beforeOpen && !afterDeadline;
  const phase = phaseOf(sub);
  const canSend = isOpen && (phase === "none" || phase === "pending" || phase === "changes");
  const daysLeft = until ? Math.ceil((until.getTime() - now.getTime()) / 86400000) : null;
  const showUploader = canSend && (phase === "none" || replacing);

  const log = (outcome: string, attemptId: string, err?: { code?: string; message?: string } | null) =>
    logActivityAttempt({
      userId: user?.id,
      kind: "tcc",
      refId: sub?.id ?? null,
      cohortId,
      attemptId,
      outcome,
      errorMessage: err ? `${err.code ?? ""} ${err.message ?? ""}` : null,
    });

  const choose = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
      setFile(null);
      setError("Esse arquivo não é um PDF. Salve ou exporte o seu TCC em PDF e escolha o arquivo de novo.");
      return;
    }
    if (f.size > MAX_BYTES) {
      setFile(null);
      setError(`O arquivo tem ${fileSizeLabel(f.size)} e o máximo é 20 MB. Reduza o tamanho do PDF e tente de novo.`);
      return;
    }
    setFile(f);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    choose(e.dataTransfer.files?.[0]);
  };

  async function send() {
    if (!file || !user || uploading) return;
    if (!cohortId) {
      setError("Não foi possível identificar a sua turma. Saia do portal, entre de novo e tente outra vez.");
      return;
    }
    const attemptId = newAttemptId();
    log("started", attemptId);
    setError(null);
    setUploading(true);
    const clean = file.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `tcc/${user.id}/${crypto.randomUUID()}_${clean}`;
    let uploaded = false;
    try {
      const { error: upErr } = await supabase.storage.from("course-files").upload(path, file);
      if (upErr) throw upErr;
      uploaded = true;
      if (sub) {
        const { data, error: e } = await supabase
          .from("tcc_submissions")
          .update({ file_path: path, file_name: file.name, status: "pending", feedback: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() })
          .eq("id", sub.id)
          .select("id");
        if (e) throw e;
        // Sem erro e sem linha alterada = o TCC já foi avaliado (outra aba ou outro aparelho).
        if (!data || data.length === 0) throw new Error("__locked__");
      } else {
        const { error: e } = await supabase.from("tcc_submissions").insert({ user_id: user.id, cohort_id: cohortId, file_path: path, file_name: file.name });
        if (e) throw e;
      }
      log("success", attemptId);
      toast.success(sub ? "Nova versão enviada" : "TCC enviado", {
        description: "O status fica “Aguardando aprovação”. Você recebe uma notificação quando o professor avaliar.",
      });
      setFile(null);
      setReplacing(false);
      await load();
    } catch (err) {
      const e = err as { code?: string; statusCode?: string; message?: string };
      // O registro não mudou: tira do armazenamento o arquivo novo que ficou sem dono.
      if (uploaded) void supabase.storage.from("course-files").remove([path]).then(() => undefined, () => undefined);
      log("error", attemptId, { code: e?.code ?? e?.statusCode, message: e?.message });
      const dbMsg: Record<string, string> = {
        tcc_closed: "O prazo de envio do TCC encerrou antes de o arquivo chegar.",
        tcc_not_open: "O envio do TCC ainda não abriu.",
        tcc_dates_not_set: "As datas de envio do TCC ainda não foram definidas pela coordenação.",
      };
      const known = Object.keys(dbMsg).find((k) => e?.message?.includes(k));
      if (known) {
        setError(dbMsg[known] + (sub ? " O seu envio anterior continua salvo." : ""));
        void load();
      } else if (e?.message === "__locked__" || e?.message?.includes("tcc_locked")) {
        setError("O seu TCC já foi avaliado e não pode mais ser alterado. O resultado está abaixo; o envio anterior continua salvo.");
        setFile(null);
        setReplacing(false);
        void load();
      } else {
        setError(friendlyError({ code: e?.code ?? e?.statusCode, message: e?.message }) + (sub ? " O seu envio anterior continua salvo." : ""));
      }
    } finally {
      setUploading(false);
    }
  }

  const instructions = (settings?.instructions || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

  const viewMine = sub ? (
    <a
      href={fileDownloadUrl(sub.file_path, sub.file_name)}
      download={sub.file_name}
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
    >
      <Download className="h-[15px] w-[15px]" />
      <span className="hidden sm:inline">Ver arquivo</span>
    </a>
  ) : null;

  const reviewedLine = sub?.reviewed_at ? ` · avaliado em ${ddmm(new Date(sub.reviewed_at))}` : "";

  return (
    <PageBody>
      <section className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">Trabalho de conclusão de curso</span>
          <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">TCC</h1>
        </div>
        {settings && (from || until) && (
          <dl className="m-0 grid grid-cols-2 rounded-[10px] border border-border bg-card sm:flex">
            {from && (
              <div className="flex flex-col gap-1 px-4 py-3.5 sm:px-[22px]">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{beforeOpen ? "Envio abre em" : "Envio aberto desde"}</dt>
                <dd className="m-0 text-base font-medium">{when(settings.accept_from!)}</dd>
              </div>
            )}
            {until && (
              <div className="flex flex-col gap-1 border-l border-border px-4 py-3.5 sm:px-[22px]">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">Data limite</dt>
                <dd className="m-0 text-base font-medium">{when(settings.deadline!)}</dd>
              </div>
            )}
            {until && phase !== "approved" && phase !== "final" && (
              <div className="col-span-2 flex flex-col gap-1 border-t border-border px-4 py-3.5 sm:border-l sm:border-t-0 sm:px-[22px]">
                <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
                  {afterDeadline ? "Prazo" : beforeOpen ? "Abre daqui a" : "Faltam"}
                </dt>
                <dd className={cn("m-0 text-base font-medium", afterDeadline ? "text-destructive" : "text-gold-ink")}>
                  {(() => {
                    if (afterDeadline) return "encerrado";
                    const n = beforeOpen ? Math.ceil((from!.getTime() - now.getTime()) / 86400000) : daysLeft!;
                    return n <= 1 ? "menos de 1 dia" : `${n} dias`;
                  })()}
                </dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {loadError && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive-soft px-5 py-4 text-sm text-destructive">
          Não foi possível carregar o seu TCC.
          <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </div>
      )}

      {!loaded && !loadError && <div className="h-[320px] animate-pulse rounded-xl border border-border bg-card" aria-busy="true" aria-label="Carregando o TCC" />}

      {loaded && (
        <>
          <Steps phase={phase} />

          <section className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[minmax(0,1fr)_400px]">
            <div className="flex min-w-0 flex-col gap-5">
              {error && (
                <p role="alert" className="m-0 rounded-[10px] bg-destructive-soft px-4 py-3.5 text-sm leading-normal text-destructive">
                  {error}
                </p>
              )}

              {/* Ainda não dá para enviar */}
              {phase === "none" && !canSend && (
                <article className="flex flex-col gap-3 rounded-xl border border-border bg-card px-6 py-7 sm:px-8">
                  <span className="flex items-center gap-2.5">
                    <Lock className="h-[18px] w-[18px] text-muted-foreground" />
                    <span className="text-lg font-semibold">
                      {beforeOpen ? "O envio ainda não abriu" : afterDeadline ? "O prazo de envio encerrou" : "As datas de envio ainda não foram definidas"}
                    </span>
                  </span>
                  <p className="m-0 text-sm leading-normal text-ink-3">
                    {beforeOpen
                      ? `Você pode enviar a partir de ${when(settings!.accept_from!)}. Enquanto isso, baixe o modelo e leia as orientações ao lado.`
                      : afterDeadline
                        ? "O período terminou sem um arquivo seu. Se você acha que houve um engano, fale com a coordenação."
                        : "A coordenação publica as datas aqui. Enquanto isso, baixe o modelo e leia as orientações."}
                  </p>
                </article>
              )}

              {/* Enviar / substituir */}
              {showUploader && (
                <article className="flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 pb-8 pt-7 sm:px-8">
                  <div className="flex items-baseline justify-between">
                    <h2 className="m-0 text-[21px] font-semibold tracking-[-0.01em]">{replacing ? "Enviar nova versão" : "Enviar seu TCC"}</h2>
                    {replacing && !uploading && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplacing(false);
                          setFile(null);
                          setError(null);
                        }}
                        className="h-9 rounded-lg px-2.5 text-[13.5px] text-ink-3 hover:bg-secondary"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                  <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = "";
                  }} />
                  {!file ? (
                    <button
                      type="button"
                      onClick={() => input.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDrag(true);
                      }}
                      onDragLeave={() => setDrag(false)}
                      onDrop={onDrop}
                      className={cn(
                        "flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-xl border-[1.5px] border-dashed px-4 text-ink-2 transition-colors sm:min-h-[220px]",
                        drag ? "border-primary bg-[#F3F5F9]" : "border-[#C9C3B5] bg-[#FBFAF7] hover:bg-secondary",
                      )}
                    >
                      <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-secondary text-primary">
                        <Upload className="h-6 w-6" />
                      </span>
                      <span className="text-center text-base font-semibold">
                        <span className="hidden sm:inline">Arraste o PDF para cá ou clique para escolher</span>
                        <span className="sm:hidden">Toque para escolher o PDF</span>
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">Somente PDF · até 20 MB</span>
                    </button>
                  ) : (
                    <div className="flex animate-in fade-in flex-col gap-4">
                      <div className="flex items-center gap-3.5 rounded-[10px] border border-border py-4 pl-[18px] pr-4">
                        <span className="flex h-12 w-10 shrink-0 items-end justify-center rounded border border-input bg-[#FBFAF7] pb-1.5 font-mono text-[9.5px] text-gold-ink">PDF</span>
                        <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
                          <span className="truncate text-[14.5px] font-medium">{file.name}</span>
                          <span className="font-mono text-[11.5px] text-muted-foreground">{fileSizeLabel(file.size)} · pronto para enviar</span>
                        </span>
                        {!uploading && (
                          <button type="button" onClick={() => setFile(null)} aria-label="Remover arquivo" className="flex h-10 w-10 items-center justify-center rounded-lg text-ink-3 hover:bg-secondary">
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      <p className="m-0 text-[13.5px] leading-[1.55] text-ink-3">
                        {replacing
                          ? "A nova versão substitui o arquivo anterior e o status volta para “Aguardando aprovação”. As versões anteriores ficam guardadas."
                          : "Você pode substituir o arquivo enquanto ele estiver aguardando aprovação."}
                      </p>
                      {uploading ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex h-[50px] items-center justify-center gap-2.5 rounded-[10px] bg-secondary text-[15px] text-[#3A4458]">
                            <Loader2 className="h-[17px] w-[17px] animate-spin text-primary" />
                            Enviando…
                          </div>
                          <span className="text-center text-[12.5px] text-muted-foreground">Não feche esta página até terminar.</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void send()}
                          className="h-[50px] rounded-[10px] bg-primary text-[15.5px] font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
                        >
                          {replacing ? "Enviar nova versão" : "Enviar TCC"}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              )}

              {/* Aguardando aprovação */}
              {phase === "pending" && !replacing && sub && (
                <article className="flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 pb-8 pt-7 sm:px-8">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-gold" />
                    <h2 className="m-0 text-[21px] font-semibold tracking-[-0.01em]">Aguardando aprovação</h2>
                  </div>
                  <p className="m-0 text-sm leading-normal text-ink-3">
                    O professor vai ler seu trabalho. Você recebe uma notificação quando ele aprovar ou pedir ajustes.
                  </p>
                  <FileRow s={sub} action={viewMine} />
                  {canSend && (
                    <button
                      type="button"
                      onClick={() => setReplacing(true)}
                      className="h-11 self-start rounded-lg border border-input bg-card px-4 text-sm text-ink-2 transition-colors hover:bg-secondary"
                    >
                      Substituir por nova versão
                    </button>
                  )}
                </article>
              )}

              {/* Ajustes pedidos */}
              {phase === "changes" && !replacing && sub && (
                <article className="flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 pb-8 pt-7 sm:px-8">
                  <div className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-destructive-mid font-mono text-[13px] font-semibold text-destructive">!</span>
                    <h2 className="m-0 text-[21px] font-semibold tracking-[-0.01em]">O professor pediu ajustes</h2>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    {sentLine(sub)}
                    {reviewedLine}
                  </span>
                  {sub.feedback && <Feedback text={sub.feedback} />}
                  <FileRow s={sub} action={viewMine} />
                  {canSend ? (
                    <button
                      type="button"
                      onClick={() => setReplacing(true)}
                      className="flex h-12 items-center justify-center gap-2 rounded-[10px] bg-primary text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
                    >
                      <Upload className="h-4 w-4" />
                      Enviar nova versão
                    </button>
                  ) : (
                    <p className="m-0 text-sm text-ink-3">O prazo de envio encerrou. Se precisar de mais tempo, fale com a coordenação.</p>
                  )}
                </article>
              )}

              {/* Não aprovado (definitivo) */}
              {phase === "final" && sub && (
                <article className="flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 pb-8 pt-7 sm:px-8">
                  <div className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-destructive-mid font-mono text-[13px] font-semibold text-destructive">!</span>
                    <h2 className="m-0 text-[21px] font-semibold tracking-[-0.01em]">TCC não aprovado</h2>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    {sentLine(sub)}
                    {reviewedLine}
                  </span>
                  {sub.feedback && <Feedback text={sub.feedback} />}
                  <p className="m-0 text-sm leading-normal text-ink-3">
                    O envio de novas versões está fechado. Se você acha que houve um engano, fale com a coordenação.
                  </p>
                </article>
              )}

              {/* Aprovado */}
              {phase === "approved" && sub && (
                <article className="flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 pb-8 pt-7 sm:px-8">
                  <div className="flex items-center gap-4 rounded-xl bg-primary p-5 text-[#E9E4D8]">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold text-sidebar">
                      <Check className="h-[22px] w-[22px]" strokeWidth={2.6} />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-base font-semibold text-white">TCC aprovado</span>
                      <span className="text-[13px] text-[#B9C0CE]">
                        {sentLine(sub)}
                        {sub.reviewed_at ? ` · aprovado em ${ddmm(new Date(sub.reviewed_at))}` : ""}
                      </span>
                    </span>
                  </div>
                  {sub.feedback && <Feedback text={sub.feedback} />}
                  <FileRow s={sub} action={viewMine} />
                </article>
              )}
            </div>

            <aside className="flex min-w-0 flex-col gap-5">
              {plantoes.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-6 py-5">
                  <span className="text-[15px] font-semibold">Plantão de dúvidas do TCC</span>
                  <span className="text-[13.5px] leading-normal text-ink-3">
                    {plantoes
                      .map((p) => {
                        const d = new Date(`${p.event_date}T12:00:00`);
                        return `${ddmm(d)}${p.start_time ? `, às ${hm(p.start_time)}` : ""}${p.location ? ` · ${p.location}` : ""}`;
                      })
                      .join("  ·  ")}
                  </span>
                  <Link to="/dashboard/calendario" className="pt-0.5 text-[13.5px] font-medium text-primary hover:text-gold-dark">
                    Ver no calendário →
                  </Link>
                </div>
              )}
              <div className="flex flex-col gap-4 rounded-xl border border-border bg-card px-6 py-6">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Orientações</span>
                {instructions.length > 1 ? (
                  <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                    {instructions.map((t, i) => (
                      <li key={i} className="flex gap-3 text-sm leading-[1.5] text-ink-2">
                        <span className="w-5 shrink-0 font-mono text-xs text-gold-dark">{String(i + 1).padStart(2, "0")}</span>
                        {t}
                      </li>
                    ))}
                  </ol>
                ) : instructions.length === 1 ? (
                  <p className="m-0 text-sm leading-[1.55] text-ink-2">{instructions[0]}</p>
                ) : (
                  <p className="m-0 text-sm text-ink-4">A coordenação ainda não publicou as orientações.</p>
                )}
                <div className="h-px bg-line-soft" />
                <span className="text-[15px] font-semibold">Modelo de TCC</span>
                {settings?.template_path ? (
                  <a
                    href={fileDownloadUrl(settings.template_path, settings.template_name || undefined)}
                    download={settings.template_name || undefined}
                    className="flex items-center gap-3 rounded-[10px] border border-border px-4 py-3 transition-colors hover:bg-subtle"
                  >
                    <FileText className="h-5 w-5 shrink-0 text-gold-ink" />
                    <span className="min-w-0 flex-grow truncate text-sm font-medium">{settings.template_name || "Modelo de TCC"}</span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-primary">
                      <Download className="h-3.5 w-3.5" />
                      Baixar modelo
                    </span>
                  </a>
                ) : (
                  <p className="m-0 text-sm text-ink-4">O modelo ainda não foi publicado.</p>
                )}
                <p className="m-0 text-[12.5px] leading-normal text-muted-foreground">
                  Enquanto estiver aguardando aprovação, você pode substituir o arquivo. Depois de aprovado, o envio é fechado.
                </p>
              </div>
            </aside>
          </section>
        </>
      )}
    </PageBody>
  );
}
