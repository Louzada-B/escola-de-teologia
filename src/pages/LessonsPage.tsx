import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronDown,
  Download,
  FileText,
  Loader2,
  MapPin,
  Play,
  PlayCircle,
  X,
} from "lucide-react";
import { useCohort } from "@/contexts/CohortContext";
import { PageBody } from "@/components/layout/PageHeader";
import ReadingDrawer from "@/components/painel/ReadingDrawer";
import { useAulas, type Aula, type AulaModule } from "@/hooks/useAulas";
import { presenceWindow, usePresenceCheckIn } from "@/hooks/usePresenceCheckIn";
import { useReadingConfirm } from "@/hooks/useReadingConfirm";
import type { Lesson } from "@/hooks/useStudentPainel";
import { fileDownloadUrl, fileExt, fileSizeLabel } from "@/lib/fileUrl";
import { downloadIcs } from "@/lib/ics";
import { clock, dateOnly, daysFromToday, ddmm, hm, timeRange } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

const MES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const DIA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const dateShort = (d: string) => {
  const x = dateOnly(d);
  return `${String(x.getDate()).padStart(2, "0")} ${MES[x.getMonth()]}`;
};
const whenLabel = (a: Aula) => {
  const x = dateOnly(a.date);
  return `${DIA[x.getDay()]}, ${ddmm(x)}${a.start ? ` · ${timeRange(a.start, a.end)}` : ""}`;
};
const minsToHm = (m: number) => hm(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

type Filter = "todas" | "materiais" | "faltas";
const FILTERS: [Filter, string, (a: Aula) => boolean][] = [
  ["todas", "Todas", () => true],
  ["materiais", "Com materiais", (a) => a.files.length > 0 || !!a.videoUrl],
  ["faltas", "Aulas que perdi", (a) => a.absent],
];

/* ── Estado de presença de uma aula (marcador, quadradinho, etiqueta) ── */

type PresenceLook = "present" | "absent" | "today" | "future" | "done";
const lookOf = (a: Aula): PresenceLook =>
  a.present ? "present" : a.absent ? "absent" : a.kind === "today" ? "today" : a.passed ? "done" : "future";

const TICK: Record<PresenceLook, string> = {
  present: "bg-primary",
  absent: "bg-card border-[1.5px] border-destructive-mid",
  today: "bg-gold",
  future: "bg-border",
  done: "bg-[#B9C0CE]",
};

function chipOf(a: Aula): { text: string; cls: string } {
  const look = lookOf(a);
  if (look === "present") return { text: "Presença registrada", cls: "bg-[#E6EAF2] text-primary" };
  if (look === "absent") return { text: "Falta registrada", cls: "bg-destructive-soft text-destructive" };
  if (look === "today") return { text: "Hoje · presença aberta", cls: "bg-gold-soft text-[#6B4E17]" };
  if (look === "done") return { text: "Presença opcional", cls: "bg-[#EDEBE5] text-ink-3" };
  const n = daysFromToday(dateOnly(a.date));
  return { text: n === 1 ? "Amanhã" : `Em ${n} dias`, cls: "bg-[#EDEBE5] text-ink-3" };
}

function RowMark({ a }: { a: Aula }) {
  const look = lookOf(a);
  return (
    <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
      {look === "present" && (
        <span aria-label="Presente" className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-primary">
          <Check className="h-[11px] w-[11px] text-white" strokeWidth={3} />
        </span>
      )}
      {look === "absent" && (
        <span aria-label="Falta" className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] border-destructive-mid">
          <X className="h-[10px] w-[10px] text-destructive-mid" strokeWidth={3} />
        </span>
      )}
      {look === "today" && <span aria-label="Hoje" className="h-2.5 w-2.5 animate-pulse rounded-full bg-gold" />}
      {look === "done" && <span aria-label="Realizada" className="h-[18px] w-[18px] rounded-full border-[1.5px] border-[#B9C0CE]" />}
      {look === "future" && <span aria-label="A seguir" className="h-[18px] w-[18px] rounded-full border-[1.5px] border-dashed border-[#C9C3B5]" />}
    </span>
  );
}

/* ── Coluna de módulos ────────────────────────────────────────────── */

function ModuleNav({
  modules,
  filter,
  open,
  onToggle,
  selectedId,
  onSelect,
}: {
  modules: AulaModule[];
  filter: Filter;
  open: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const test = FILTERS.find((f) => f[0] === filter)![2];
  const shown = modules
    .map((m) => ({ m, rows: m.aulas.filter(test) }))
    .filter(({ rows }) => filter === "todas" || rows.length > 0);

  return (
    <nav aria-label="Módulos e aulas" className="overflow-hidden rounded-xl border border-border bg-card">
      {shown.map(({ m, rows }, i) => {
        const isOpen = filter === "todas" ? open.has(m.id) : true;
        const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
        return (
          <div key={m.id} className={cn(i > 0 && "border-t border-line-soft")}>
            <button
              type="button"
              onClick={() => onToggle(m.id)}
              aria-expanded={isOpen}
              className="flex w-full flex-col gap-2.5 bg-card px-5 pb-3.5 pt-4 text-left transition-colors hover:bg-subtle"
            >
              <span className="flex w-full items-center gap-3">
                <span className="w-[22px] font-mono text-[11px] text-gold-ink">M{m.aulas[0].moduleIdx + 1}</span>
                <span className="flex-grow text-[15px] font-semibold">{m.name}</span>
                <span className="font-mono text-[11.5px] text-muted-foreground">
                  {m.done}/{m.total}
                </span>
                <ChevronDown className={cn("h-4 w-4 text-ink-4 transition-transform", isOpen && "rotate-180")} />
              </span>
              <span className="block h-[3px] w-full overflow-hidden rounded-sm bg-[#ECE9E1]">
                <span className={cn("block h-[3px]", pct === 100 ? "bg-primary" : "bg-gold")} style={{ width: `${pct}%` }} />
              </span>
            </button>
            {isOpen && (
              <div className="px-2 pb-2.5">
                {rows.map((a) => {
                  const on = a.id === selectedId;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelect(a.id)}
                      aria-current={on ? "true" : undefined}
                      className={cn(
                        "flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                        on ? "bg-secondary" : "hover:bg-subtle",
                      )}
                    >
                      <RowMark a={a} />
                      <span className="w-11 shrink-0 font-mono text-[11px] leading-tight text-muted-foreground">{dateShort(a.date)}</span>
                      <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
                        <span className={cn("text-sm font-medium leading-tight", a.kind === "future" ? "text-ink-4" : "text-foreground")}>
                          {a.title}
                        </span>
                        {(a.special || a.videoUrl || a.files.length > 0) && (
                          <span className="flex items-center gap-2 text-[#7A8292]">
                            {a.special && (
                              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-gold-ink">Especial</span>
                            )}
                            {a.videoUrl && <PlayCircle aria-label="Com vídeo complementar" className="h-[13px] w-[13px]" />}
                            {a.files.length > 0 && <FileText aria-label="Com materiais" className="h-[13px] w-[13px]" />}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {shown.length === 0 && (
        <p className="m-0 px-5 py-7 text-sm text-ink-4">
          {filter === "faltas" ? "Nenhuma falta no período. Continue assim." : "Nenhuma aula neste filtro."}
        </p>
      )}
    </nav>
  );
}

/* ── Detalhe da aula ──────────────────────────────────────────────── */

function InfoCard({ eyebrow, title, status, statusCls, children }: { eyebrow: string; title: ReactNode; status: string; statusCls: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-card px-5 py-[18px]">
      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-ink">{eyebrow}</span>
      <span className="text-[15px] font-semibold leading-snug">{title}</span>
      <span className={cn("text-[13px]", statusCls)}>{status}</span>
      {children}
    </div>
  );
}

const fmtUntil = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)}, ${clock(d)}`;
};

/** Endereço do player embutido (YouTube ou Vimeo); null quando o link é de outro site. */
function embedUrl(url: string): string | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0`;
  const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

function hostLabel(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^(www|m)\./, "");
    if (/youtube\.com$|youtu\.be$/.test(host)) return "YouTube";
    if (/vimeo\.com$/.test(host)) return "Vimeo";
    return host;
  } catch {
    return "o site do vídeo";
  }
}

function VideoBlock({ url, title }: { url: string; title: string }) {
  const src = embedUrl(url);
  if (!src) {
    // Link de outro site: não dá para embutir com segurança, então abre em outra aba.
    return (
      <div className="flex items-center gap-4 rounded-xl border border-border bg-card px-[18px] py-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-primary text-gold-light">
          <Play className="h-[18px] w-[18px]" fill="currentColor" />
        </span>
        <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
          <span className="text-[15px] font-semibold">Vídeo da aula</span>
          <span className="truncate font-mono text-[11.5px] text-muted-foreground">{hostLabel(url)} · abre em outra aba</span>
        </span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 shrink-0 items-center rounded-lg border border-input bg-card px-3.5 text-sm text-ink-2 transition-colors hover:bg-secondary"
        >
          Assistir ↗
        </a>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="aspect-video overflow-hidden rounded-xl border border-border bg-[#0F1A30]">
        <iframe
          key={src}
          src={src}
          title={`Vídeo: ${title}`}
          className="h-full w-full"
          loading="lazy"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="self-end font-mono text-[11.5px] text-muted-foreground hover:text-primary"
      >
        Abrir no {hostLabel(url)} ↗
      </a>
    </div>
  );
}

function LessonDetail({
  a,
  prev,
  next,
  onSelect,
  onRegister,
  registering,
  presenceAt,
  onOpenReading,
}: {
  a: Aula;
  prev: Aula | null;
  next: Aula | null;
  onSelect: (id: string) => void;
  onRegister: () => void;
  registering: boolean;
  presenceAt: Date | null;
  onOpenReading: () => void;
}) {
  const chip = chipOf(a);
  const eyebrow = `Módulo ${a.moduleIdx + 1}${a.special ? " · Aula especial" : ` · Aula ${a.numberInModule} de ${a.regularInModule}`}`;
  const w = presenceWindow({ start_time: a.start, end_time: a.end });
  const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
  const beforeOpen = !!w && nowMins < w.open;
  const closed = !!w && nowMins > w.close;
  const days = daysFromToday(dateOnly(a.date));
  const readingFile = a.files.find((f) => f.is_reading);

  const reading = (() => {
    switch (a.reading.state) {
      case "none":
        return { status: "Sem leitura obrigatória nesta aula", cls: "text-muted-foreground" };
      case "confirmed":
        return { status: "✓ Confirmada", cls: "font-medium text-primary" };
      case "closed":
        return { status: "Não confirmada · prazo encerrado", cls: "text-destructive" };
      case "open":
        return { status: "Confirme até o início da aula", cls: "font-medium text-gold-ink" };
      default:
        return { status: "Confirmação abre depois da aula anterior", cls: "text-muted-foreground" };
    }
  })();

  const q = a.quiz;
  const quiz =
    q.state === "none"
      ? { title: "Sem questionário", status: a.kind === "past" ? "Esta aula não tem questionário" : "Se houver, é liberado depois da aula", cls: "text-muted-foreground" }
      : q.state === "soon"
        ? { title: "Questionário da aula", status: q.opensAt ? `Liberado em ${fmtUntil(q.opensAt)}` : "Liberado depois da aula", cls: "text-muted-foreground" }
        : q.state === "open"
          ? { title: "Questionário da aula", status: q.until ? `Aberto até ${fmtUntil(q.until)}` : "Aberto", cls: "font-medium text-gold-ink" }
          : q.state === "done"
            ? { title: "Questionário da aula", status: "✓ Respondido", cls: "font-medium text-primary" }
            : { title: "Questionário da aula", status: "Encerrado sem resposta", cls: "font-medium text-destructive" };

  return (
    <article className="flex min-w-0 flex-col gap-7">
      <div className="flex flex-col gap-3">
        <span className="font-mono text-xs uppercase tracking-[0.06em] text-muted-foreground">{eyebrow}</span>
        <h2 className="m-0 text-[30px] font-light leading-[1.1] tracking-[-0.025em] md:text-[40px]">{a.title}</h2>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          {a.professor && (
            <>
              <span className="text-[15px] text-ink-3">{a.professor}</span>
              <span className="h-1 w-1 rounded-full bg-[#C9C3B5]" />
            </>
          )}
          <span className="font-mono text-[13px] text-ink-3">{whenLabel(a)}</span>
          <span className={cn("rounded-full px-2.5 py-[5px] font-mono text-[11.5px]", chip.cls)}>
            {a.kind === "today" && a.present ? "Presença registrada" : chip.text}
          </span>
        </div>
      </div>

      {a.kind !== "past" && (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-[#D2CCBE] px-6 py-8 sm:px-8 sm:py-9">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">
            {a.kind === "today" ? `Hoje${a.start ? `, ${hm(a.start)}` : ""}` : "Ainda não aconteceu"}
          </span>
          <span className="text-lg font-semibold">
            {a.kind === "today"
              ? `Aula presencial hoje${a.start ? `, ${hm(a.start)}` : ""}`
              : `Esta aula acontece ${days === 1 ? "amanhã" : `em ${days} dias`}`}
          </span>
          <span className="text-sm leading-normal text-ink-3">
            {a.kind === "today"
              ? `${a.files.length ? "Os materiais já estão liberados abaixo. " : ""}${
                  w ? `O registro de presença fica aberto das ${minsToHm(w.open)} às ${minsToHm(w.close)}.` : "O registro de presença fica aberto o dia todo."
                }`
              : "Quando o professor publicar os materiais da aula, eles aparecem aqui."}
          </span>
          {a.kind === "today" && (
            <div className="mt-2">
              {a.present ? (
                <span className="flex h-12 animate-in zoom-in-90 items-center gap-2.5 rounded-lg bg-[#E6EAF2] px-[18px] text-[15px] font-medium text-primary duration-300">
                  <Check className="h-[18px] w-[18px]" strokeWidth={2.4} />
                  Presença registrada{presenceAt ? ` às ${clock(presenceAt)}` : ""}
                </span>
              ) : registering ? (
                <span className="flex h-12 items-center gap-2.5 rounded-lg bg-secondary px-[18px] text-[15px] text-[#3A4458]">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  Registrando…
                </span>
              ) : closed ? (
                <span className="text-sm text-destructive">O registro de presença desta aula já fechou.</span>
              ) : (
                <button
                  type="button"
                  onClick={onRegister}
                  disabled={beforeOpen}
                  className="flex h-12 items-center gap-2 rounded-lg bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-60"
                >
                  <MapPin className="h-4 w-4" />
                  {beforeOpen && w ? `Registro abre às ${minsToHm(w.open)}` : "Registrar presença"}
                </button>
              )}
            </div>
          )}
          {a.kind === "future" && (
            <button
              type="button"
              onClick={() => {
                downloadIcs({
                  uid: `lesson:${a.id}`,
                  title: a.title,
                  date: a.date,
                  start: a.start,
                  end: a.end,
                  description: a.readingTitle ? `Leitura obrigatória: ${a.readingTitle}` : null,
                });
                toast("Arquivo de agenda baixado", { description: `${a.title} · ${ddmm(dateOnly(a.date))}. Lembrete 2 h antes.` });
              }}
              className="mt-2 flex h-11 items-center gap-2 rounded-lg border border-primary bg-card px-[18px] text-sm font-medium text-primary transition-colors hover:bg-secondary"
            >
              <CalendarPlus className="h-4 w-4" />
              Adicionar à minha agenda
            </button>
          )}
        </div>
      )}

      {a.videoUrl && <VideoBlock url={a.videoUrl} title={a.title} />}

      {a.description && <p className="m-0 max-w-[640px] whitespace-pre-line text-base leading-[1.65] text-ink-2">{a.description}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <InfoCard eyebrow="Leitura obrigatória" title={a.readingTitle || "—"} status={reading.status} statusCls={reading.cls}>
          {a.reading.state === "open" ? (
            <button
              type="button"
              onClick={onOpenReading}
              className="mt-1 flex h-10 items-center self-start rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
            >
              Confirmar leitura →
            </button>
          ) : (
            readingFile && (
              <a
                href={fileDownloadUrl(readingFile.file_path, readingFile.file_name)}
                download={readingFile.file_name}
                className="mt-1 flex h-9 items-center gap-1.5 self-start rounded-lg border border-border bg-card px-3 text-[13px] text-ink-2 transition-colors hover:bg-secondary"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar texto
              </a>
            )
          )}
        </InfoCard>
        <InfoCard eyebrow="Questionário" title={quiz.title} status={quiz.status} statusCls={quiz.cls}>
          {q.state === "open" && (
            <Link
              to={`/dashboard/questionarios?quiz=${q.id}`}
              className="mt-1 flex h-10 items-center self-start rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
            >
              Responder agora →
            </Link>
          )}
          {(q.state === "done" || q.state === "missed") && (
            <Link to={`/dashboard/questionarios?quiz=${q.id}`} className="mt-0.5 text-[13px] font-medium text-primary hover:text-gold-dark">
              {q.state === "done" ? "Ver gabarito →" : "Ver o questionário →"}
            </Link>
          )}
        </InfoCard>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h3 className="m-0 text-[17px] font-semibold">Materiais da aula</h3>
          {a.files.length > 0 && (
            <span className="font-mono text-[11.5px] text-muted-foreground">
              {a.files.length} {a.files.length === 1 ? "arquivo" : "arquivos"}
            </span>
          )}
        </div>
        {a.files.length > 0 ? (
          <div className="rounded-[10px] border border-border bg-card">
            {a.files.map((f, i) => (
              <div key={f.id} className={cn("flex items-center gap-3.5 py-3 pl-[18px] pr-3", i > 0 && "border-t border-line-soft")}>
                <span className="w-11 shrink-0 font-mono text-[10.5px] tracking-[0.04em] text-gold-ink">{fileExt(f.file_name)}</span>
                <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate text-sm font-medium" title={f.file_name}>
                      {f.file_name}
                    </span>
                    {f.is_reading && (
                      <span className="shrink-0 rounded-full bg-gold-soft px-[7px] py-[3px] font-mono text-[10px] uppercase tracking-[0.06em] text-[#6B4E17]">
                        Leitura
                      </span>
                    )}
                  </span>
                  {f.file_size ? <span className="font-mono text-[11px] text-muted-foreground">{fileSizeLabel(f.file_size)}</span> : null}
                </span>
                <a
                  href={fileDownloadUrl(f.file_path, f.file_name)}
                  download={f.file_name}
                  aria-label={`Baixar ${f.file_name}`}
                  className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
                >
                  <Download className="h-[15px] w-[15px]" />
                  <span className="hidden sm:inline">Baixar</span>
                </a>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 rounded-[10px] border border-dashed border-[#D2CCBE] px-5 py-[18px] text-sm text-ink-4">
            {a.kind === "future" ? "Os materiais aparecem aqui quando o professor publicar." : "O professor ainda não publicou materiais para esta aula."}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 border-t border-border pt-2">
        {prev ? (
          <button
            type="button"
            onClick={() => onSelect(prev.id)}
            className="col-start-1 flex flex-col gap-1 rounded-lg py-3.5 pr-3 text-left transition-colors hover:bg-secondary"
          >
            <span className="font-mono text-[11px] text-muted-foreground">← Aula anterior</span>
            <span className="text-[14.5px] font-medium">{prev.title}</span>
          </button>
        ) : (
          <span />
        )}
        {next && (
          <button
            type="button"
            onClick={() => onSelect(next.id)}
            className="col-start-2 flex flex-col items-end gap-1 rounded-lg py-3.5 pl-3 text-right transition-colors hover:bg-secondary"
          >
            <span className="font-mono text-[11px] text-muted-foreground">Próxima aula →</span>
            <span className="text-[14.5px] font-medium">{next.title}</span>
          </button>
        )}
      </div>
    </article>
  );
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function LessonsPage() {
  const { selectedCohort } = useCohort();
  const { modules, error, reload, setModules } = useAulas();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>("todas");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [hoverTick, setHoverTick] = useState<string | null>(null);
  const [presenceAt, setPresenceAt] = useState<Date | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const { checkIn, busy } = usePresenceCheckIn();
  const { save: saveReading, saving: readingSaving } = useReadingConfirm();

  const all = useMemo(() => (modules || []).flatMap((m) => m.aulas), [modules]);
  const paramId = params.get("aula");
  // Sem ?aula: a aula de hoje, senão a próxima, senão a última que aconteceu.
  const defaultId = useMemo(
    () => (all.find((a) => a.kind === "today") || all.find((a) => a.kind === "future") || all[all.length - 1])?.id ?? null,
    [all],
  );
  const selectedId = paramId && all.some((a) => a.id === paramId) ? paramId : defaultId;
  const selIdx = all.findIndex((a) => a.id === selectedId);
  const sel = selIdx >= 0 ? all[selIdx] : null;

  // Abre o módulo da aula selecionada (inclusive ao chegar por link do Painel).
  useEffect(() => {
    if (sel) setOpen((o) => (o.has(sel.moduleId) ? o : new Set(o).add(sel.moduleId)));
  }, [sel?.moduleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string) => {
    setParams({ aula: id }, { replace: !!paramId });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const patchAula = (id: string, patch: Partial<Aula>) =>
    setModules((ms) => ms && ms.map((m) => ({ ...m, aulas: m.aulas.map((a) => (a.id === id ? { ...a, ...patch } : a)) })));

  async function register() {
    if (!sel) return;
    const res = await checkIn({ id: sel.id, title: sel.title, start_time: sel.start, end_time: sel.end });
    if (res.ok === true) {
      setPresenceAt(res.at);
      patchAula(sel.id, { present: true, absent: false });
      toast.success("Presença registrada", { description: `${sel.title} · já conta no seu percentual.` });
    } else {
      toast.error("Não foi possível registrar a presença", { description: "message" in res ? res.message : "", duration: 8000 });
    }
  }

  async function setReading(confirm: boolean) {
    if (!sel || !(await saveReading(sel.id, confirm))) return;
    patchAula(sel.id, { reading: { state: confirm ? "confirmed" : "open" } });
    setReadingOpen(false);
    if (confirm) {
      const id = sel.id;
      toast.success("Leitura confirmada", {
        description: `Ela entra no seu percentual depois da aula de ${ddmm(dateOnly(sel.date))}.`,
        action: {
          label: "Desfazer",
          onClick: () =>
            void saveReading(id, false).then((ok) => ok && patchAula(id, { reading: { state: "open" } })),
        },
      });
    }
  }

  // Presença no período: mesma regra do Painel (a aula de hoje só conta quando registrada).
  const presLine = useMemo(() => {
    const part = (special: boolean) => {
      const rel = all.filter((a) => a.special === special && a.mandatory && (a.kind === "past" || (a.kind === "today" && a.present)));
      const p = rel.filter((a) => a.present).length;
      return rel.length ? `${p} de ${rel.length} (${Math.round((p / rel.length) * 100)}%)` : null;
    };
    const r = part(false);
    const s = part(true);
    return [r && `Presença nas aulas: ${r}`, s && `Aulas especiais: ${s}`].filter(Boolean).join(" · ");
  }, [all]);

  const regular = all.filter((a) => !a.special);
  const realized = regular.filter((a) => a.passed).length;
  const mobileDetail = !!paramId && !!sel;

  const readingLesson: Lesson | null = sel
    ? {
        id: sel.id,
        title: sel.title,
        scheduled_date: sel.date,
        start_time: sel.start,
        end_time: sel.end,
        event_type: sel.special ? "aula_especial" : "aula",
        mandatory_attendance: sel.mandatory,
        required_reading: sel.readingTitle,
        professor_name: sel.professor,
        module_id: sel.moduleId,
        modules: null,
      }
    : null;

  return (
    <PageBody>
      {/* Cabeçalho + progresso (no celular, some quando uma aula está aberta) */}
      <section className={cn("flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-10", mobileDetail && "hidden lg:flex")}>
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
            {[selectedCohort?.name, modules && `${modules.length} ${modules.length === 1 ? "módulo" : "módulos"}`].filter(Boolean).join(" · ")}
          </span>
          <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">Aulas</h1>
          {presLine && <span className="font-mono text-xs leading-relaxed text-ink-3">{presLine}</span>}
        </div>

        {regular.length > 0 && (
          <div className="flex w-full flex-col gap-2.5 lg:w-[380px]">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold">Progresso geral</span>
              <span className="font-mono text-xs text-ink-4">
                {realized} de {regular.length} aulas já realizadas
              </span>
            </div>
            <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${regular.length}, minmax(0, 1fr))` }}>
              {regular.map((a) => {
                const look = lookOf(a);
                const st = { present: "Presente", absent: "Falta", today: a.present ? "Hoje · presente" : "Hoje · registro aberto", future: "A seguir", done: "Realizada" }[look];
                const label = `${ddmm(dateOnly(a.date))} · ${a.title} · ${st}`;
                return (
                  <button
                    key={a.id}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => select(a.id)}
                    onMouseEnter={() => setHoverTick(label)}
                    onFocus={() => setHoverTick(label)}
                    className={cn(
                      "h-4 rounded-[2px] p-0",
                      TICK[look],
                      a.id === selectedId && "outline outline-2 outline-offset-1 outline-foreground",
                    )}
                  />
                );
              })}
            </div>
            <span aria-live="polite" className="hidden min-h-[17px] truncate text-[12.5px] text-ink-2 lg:block">
              {hoverTick || "Passe o mouse num quadradinho para ver a aula."}
            </span>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
              {(
                [
                  ["bg-primary", "Presente"],
                  ["bg-card border-[1.5px] border-destructive-mid", "Falta"],
                  ["bg-gold", "Hoje"],
                  ["bg-border", "A seguir"],
                ] as const
              ).map(([c, l]) => (
                <span key={l} className="flex items-center gap-1.5">
                  <span className={cn("h-2 w-2 rounded-[2px]", c)} />
                  {l}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive-soft px-5 py-4 text-sm text-destructive">
          {error}
          <button type="button" onClick={() => void reload()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </div>
      )}

      {!modules && !error && (
        <div className="grid gap-8 lg:grid-cols-[380px_minmax(0,1fr)]" aria-busy="true" aria-label="Carregando as aulas">
          <div className="h-[420px] animate-pulse rounded-xl border border-border bg-card" />
          <div className="hidden h-[420px] animate-pulse rounded-xl bg-card/60 lg:block" />
        </div>
      )}

      {modules && modules.length === 0 && (
        <p className="m-0 rounded-xl border border-dashed border-[#D2CCBE] px-6 py-8 text-[15px] text-ink-3">
          Ainda não há aulas publicadas para a sua turma.
        </p>
      )}

      {modules && modules.length > 0 && (
        <>
          <div role="tablist" aria-label="Filtrar aulas" className={cn("flex flex-wrap items-center gap-2", mobileDetail && "hidden lg:flex")}>
            {FILTERS.map(([id, label, test]) => {
              const on = id === filter;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setFilter(id)}
                  className={cn(
                    "flex h-[38px] items-center gap-2 rounded-full border px-3.5 text-[13.5px] transition-colors",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-ink-2 hover:bg-secondary",
                  )}
                >
                  {label}
                  <span className={cn("font-mono text-[11px]", on ? "text-gold-light" : "text-muted-foreground")}>{all.filter(test).length}</span>
                </button>
              );
            })}
          </div>

          <section className="grid items-start gap-8 lg:grid-cols-[380px_minmax(0,1fr)]">
            <div className={cn("min-w-0", mobileDetail && "hidden lg:block")}>
              <ModuleNav
                modules={modules}
                filter={filter}
                open={open}
                onToggle={(id) => {
                  setFilter("todas");
                  setOpen((o) => {
                    const n = new Set(o);
                    if (n.has(id)) n.delete(id);
                    else n.add(id);
                    return n;
                  });
                }}
                selectedId={selectedId}
                onSelect={select}
              />
            </div>
            {sel && (
              <div className={cn("min-w-0", !mobileDetail && "hidden lg:block")}>
                <Link
                  to="/dashboard/aulas"
                  className="-ml-1.5 mb-5 flex h-9 items-center gap-1.5 self-start pl-1.5 pr-2.5 text-[13.5px] text-ink-3 lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Todas as aulas
                </Link>
                <LessonDetail
                  a={sel}
                  prev={all[selIdx - 1] || null}
                  next={all[selIdx + 1] || null}
                  onSelect={select}
                  onRegister={() => void register()}
                  registering={busy}
                  presenceAt={presenceAt}
                  onOpenReading={() => setReadingOpen(true)}
                />
              </div>
            )}
          </section>
        </>
      )}

      <ReadingDrawer
        lesson={readingLesson}
        open={readingOpen}
        onOpenChange={setReadingOpen}
        onConfirm={() => void setReading(true)}
        saving={readingSaving}
      />
    </PageBody>
  );
}
