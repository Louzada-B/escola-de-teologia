import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, Clock, Download, Loader2, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { flushAttemptQueue, logActivityAttempt } from "@/lib/attemptLog";
import { PageBody } from "@/components/layout/PageHeader";
import { useAulas, type Aula } from "@/hooks/useAulas";
import { useReadingConfirm } from "@/hooks/useReadingConfirm";
import { fileDownloadUrl, fileExt, fileSizeLabel } from "@/lib/fileUrl";
import { clock, dateOnly, ddmm, hm, relativeDays, shortDay } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Leituras obrigatórias. Só a leitura da próxima aula pode ser confirmada (ou
 * desmarcada) e só até o início dela — a mesma regra da tela antiga.
 * O percentual conta apenas aulas que já começaram.
 */

type Bucket = "next" | "confirmed" | "missed" | "upcoming";
type Filter = "todas" | Bucket;
const FILTERS: [Filter, string][] = [
  ["todas", "Todas"],
  ["next", "A confirmar"],
  ["confirmed", "Confirmadas"],
  ["missed", "Não confirmadas"],
  ["upcoming", "Próximas"],
];

const bucketOf = (a: Aula): Bucket =>
  a.reading.state === "confirmed" ? "confirmed" : a.reading.state === "closed" ? "missed" : a.reading.state === "open" ? "next" : "upcoming";

const startOf = (a: Aula) => new Date(`${a.date}T${a.start || "23:59"}`);
const deadline = (a: Aula) => {
  const d = dateOnly(a.date);
  return `${shortDay(d).split(",")[0].toLowerCase()}, ${ddmm(d)}${a.start ? `, ${hm(a.start)}` : ""}`;
};

function Mark({ b }: { b: Bucket }) {
  if (b === "confirmed")
    return (
      <span aria-label="Confirmada" className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-primary">
        <Check className="h-[11px] w-[11px] text-white" strokeWidth={3} />
      </span>
    );
  if (b === "missed")
    return (
      <span aria-label="Não confirmada" className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] border-destructive-mid">
        <X className="h-[10px] w-[10px] text-destructive-mid" strokeWidth={3} />
      </span>
    );
  if (b === "next") return <span aria-label="A confirmar" className="h-[18px] w-[18px] rounded-full border-2 border-gold-dark" />;
  return <span aria-label="Próxima" className="h-[18px] w-[18px] rounded-full border-[1.5px] border-dashed border-[#C9C3B5]" />;
}

function Detail({ a, onToggle, saving }: { a: Aula; onToggle: (confirm: boolean) => void; saving: boolean }) {
  const files = a.files.filter((f) => f.is_reading);
  const canChange = a.readingIsNext && startOf(a) > new Date();
  const b = bucketOf(a);
  const confirmedAt = a.readingConfirmedAt ? new Date(a.readingConfirmedAt) : null;

  return (
    <article className="flex flex-col gap-[22px] rounded-xl border border-border bg-card px-5 pb-7 pt-6 sm:px-9 sm:pb-9 sm:pt-8">
      <div className="flex flex-col gap-2">
        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
          M{a.moduleIdx + 1} · aula de {ddmm(dateOnly(a.date))}
        </span>
        <h2 className="m-0 text-[28px] font-light leading-[1.12] tracking-[-0.025em] md:text-[34px]">{a.readingTitle}</h2>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F6F4EF] px-4 py-3">
        <span className="min-w-0 text-sm text-[#3A4458]">
          Para a aula <span className="font-semibold text-foreground">{a.title}</span>
        </span>
        <Link to={`/dashboard/aulas?aula=${a.id}`} className="shrink-0 text-[13.5px] font-medium text-primary hover:text-gold-dark">
          Ver aula →
        </Link>
      </div>

      {files.length > 0 ? (
        files.map((f) => (
          <div key={f.id} className="flex items-center gap-3.5 rounded-[10px] border border-border py-3.5 pl-[18px] pr-3.5">
            <span className="flex h-12 w-10 shrink-0 items-end justify-center rounded border border-input bg-[#FBFAF7] pb-1.5 font-mono text-[9.5px] text-gold-ink">
              {fileExt(f.file_name)}
            </span>
            <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
              <span className="truncate text-[14.5px] font-medium" title={f.file_name}>
                {f.file_name}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {[fileSizeLabel(f.file_size), "publicado na aula"].filter(Boolean).join(" · ")}
              </span>
            </span>
            <a
              href={fileDownloadUrl(f.file_path, f.file_name)}
              download={f.file_name}
              aria-label={`Baixar ${f.file_name}`}
              className="flex h-11 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
            >
              <Download className="h-[15px] w-[15px]" />
              <span className="hidden sm:inline">Baixar texto</span>
            </a>
          </div>
        ))
      ) : (
        <p className="m-0 rounded-[10px] border border-dashed border-[#D2CCBE] px-5 py-4 text-sm text-ink-4">
          O texto desta leitura ainda não foi publicado no portal. Se você já tem o livro, a referência está acima.
        </p>
      )}

      {b === "next" && (
        <div className="flex flex-col gap-3.5 pt-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold">Confirmação</span>
            <span className="font-mono text-xs text-gold-ink">
              prazo: {deadline(a)} · {relativeDays(dateOnly(a.date))}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onToggle(true)}
            disabled={saving}
            className="flex h-[52px] items-center justify-center gap-2.5 rounded-[10px] bg-primary text-[15.5px] font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-70"
          >
            {saving ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Check className="h-[18px] w-[18px]" strokeWidth={2.2} />}
            Confirmo que li
          </button>
          <p className="m-0 text-[13px] leading-[1.55] text-ink-3">
            Depois do início da aula não é mais possível confirmar. Confirmar antes é o ideal, mas o percentual só muda depois que a aula acontecer.
          </p>
        </div>
      )}

      {b === "confirmed" && canChange && (
        <div className="flex flex-col gap-3 pt-1">
          <div className="flex animate-in zoom-in-95 items-center gap-3.5 rounded-[10px] bg-primary px-[18px] py-4 text-[#E9E4D8] duration-300">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold text-sidebar">
              <Check className="h-[18px] w-[18px]" strokeWidth={2.6} />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold text-white">Leitura confirmada</span>
              {confirmedAt && (
                <span className="font-mono text-[11.5px] text-[#B9C0CE]">
                  Confirmada em {ddmm(confirmedAt)} às {clock(confirmedAt)}
                </span>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onToggle(false)}
            disabled={saving}
            className="h-10 self-start rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary disabled:opacity-60"
          >
            Desmarcar
          </button>
          <p className="m-0 text-[13px] leading-[1.55] text-ink-3">
            Você pode desmarcar até o início da aula. Ela entra no percentual depois de {ddmm(dateOnly(a.date))}.
          </p>
        </div>
      )}

      {b === "confirmed" && !canChange && (
        <div className="flex items-center gap-3 rounded-[10px] bg-[#E6EAF2] px-4 py-3.5 text-primary">
          <Check className="h-[18px] w-[18px] shrink-0" strokeWidth={2.4} />
          <span className="text-[14.5px] font-medium">
            Leitura confirmada{confirmedAt ? ` em ${ddmm(confirmedAt)}` : ""}
          </span>
        </div>
      )}

      {b === "missed" && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1 rounded-[10px] bg-destructive-soft px-4 py-3.5 text-[#6E2A10]">
            <span className="text-[14.5px] font-semibold">Não confirmada</span>
            <span className="text-[13.5px] leading-normal">O prazo encerrou no início da aula. Ela conta no seu percentual como não lida.</span>
          </div>
          <p className="m-0 text-[13px] leading-[1.55] text-ink-3">O texto continua disponível para você ler.</p>
        </div>
      )}

      {b === "upcoming" && (
        <div className="flex items-center gap-3.5 rounded-[10px] border border-dashed border-[#D2CCBE] px-[18px] py-4">
          <Clock className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="flex flex-col gap-0.5">
            <span className="text-[14.5px] font-semibold">A confirmação abre depois da aula anterior</span>
            <span className="text-[13.5px] text-ink-3">Você confirma uma leitura por vez: a da próxima aula. O texto já pode ser baixado.</span>
          </span>
        </div>
      )}
    </article>
  );
}

export default function ReadingPage() {
  const { selectedCohort } = useCohort();
  const { modules, error, reload, setModules } = useAulas();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>("todas");
  const { save, saving } = useReadingConfirm();
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    void flushAttemptQueue(user.id);
    logActivityAttempt({ userId: user.id, kind: "view", cohortId: selectedCohort?.id, outcome: "reading_page" });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => (modules || []).flatMap((m) => m.aulas).filter((a) => !!a.readingTitle), [modules]);
  const next = list.find((a) => a.readingIsNext) || null;
  const paramId = params.get("leitura");
  const defaultId = next?.id || list[list.length - 1]?.id || null;
  const selectedId = paramId && list.some((a) => a.id === paramId) ? paramId : defaultId;
  const sel = list.find((a) => a.id === selectedId) || null;
  const mobileDetail = !!paramId && !!sel;

  const due = list.filter((a) => startOf(a) <= new Date());
  const dueOk = due.filter((a) => a.reading.state === "confirmed").length;
  const perc = due.length ? Math.round((dueOk / due.length) * 100) : null;

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { todas: list.length, next: 0, confirmed: 0, missed: 0, upcoming: 0 };
    for (const a of list) c[bucketOf(a)]++;
    return c;
  }, [list]);

  const select = (id: string) => {
    setParams({ leitura: id }, { replace: !!paramId });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const patch = (id: string, p: Partial<Aula>) =>
    setModules((ms) => ms && ms.map((m) => ({ ...m, aulas: m.aulas.map((a) => (a.id === id ? { ...a, ...p } : a)) })));

  async function toggle(a: Aula, confirm: boolean) {
    if (!(await save(a.id, confirm))) return;
    patch(a.id, { reading: { state: confirm ? "confirmed" : "open" }, readingConfirmedAt: confirm ? new Date().toISOString() : null });
    if (confirm) {
      toast.success("Leitura confirmada", {
        description: `Ela entra no seu percentual depois da aula de ${ddmm(dateOnly(a.date))}.`,
        action: { label: "Desfazer", onClick: () => void toggle(a, false) },
      });
    } else {
      toast("Confirmação desfeita", { description: "Você pode confirmar de novo até o início da aula." });
    }
  }

  // Lista por módulo, na ordem das aulas.
  const groups: { key: string; name: string; rows: Aula[] }[] = [];
  for (const a of list) {
    if (filter !== "todas" && bucketOf(a) !== filter) continue;
    let g = groups.find((x) => x.key === a.moduleId);
    if (!g) {
      const m = modules?.find((x) => x.id === a.moduleId);
      g = { key: a.moduleId, name: `M${a.moduleIdx + 1} · ${m?.name ?? ""}`, rows: [] };
      groups.push(g);
    }
    g.rows.push(a);
  }

  return (
    <PageBody>
      <section className={cn("flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between lg:gap-10", mobileDetail && "hidden lg:flex")}>
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
            {selectedCohort ? `${selectedCohort.name} · ` : ""}leituras obrigatórias
          </span>
          <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">Leitura</h1>
        </div>
        {modules && list.length > 0 && (
          <div className="flex w-full flex-col gap-2.5 lg:w-[360px]">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold">Progresso nas leituras</span>
              <span className="flex items-baseline gap-0.5">
                <span className="text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums">{perc ?? "—"}</span>
                {perc != null && <span className="text-base font-medium text-muted-foreground">%</span>}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-[3px] bg-[#ECE9E1]">
              <div className="h-1.5 rounded-[3px] bg-gold transition-[width] duration-700" style={{ width: `${perc ?? 0}%` }} />
            </div>
            <span className="font-mono text-[11.5px] text-ink-3">
              {due.length ? `${dueOk} de ${due.length} aulas que já começaram` : "Conta a partir da primeira aula com leitura"}
            </span>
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
        <div className="flex flex-col gap-7" aria-busy="true" aria-label="Carregando as leituras">
          <div className="h-[80px] animate-pulse rounded-xl bg-primary/90" />
          <div className="grid gap-8 lg:grid-cols-[420px_minmax(0,1fr)]">
            <div className="h-[420px] animate-pulse rounded-xl border border-border bg-card" />
            <div className="hidden h-[420px] animate-pulse rounded-xl border border-border bg-card lg:block" />
          </div>
        </div>
      )}

      {modules && list.length === 0 && (
        <p className="m-0 rounded-xl border border-dashed border-[#D2CCBE] px-6 py-8 text-[15px] text-ink-3">
          Ainda não há leituras obrigatórias para a sua turma.
        </p>
      )}

      {modules && list.length > 0 && (
        <>
          {next && next.reading.state === "open" && !mobileDetail && (
            <div className="flex flex-col gap-4 rounded-xl bg-primary px-[22px] py-[18px] text-[#E9E4D8] sm:flex-row sm:items-center sm:gap-5">
              <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.1em] text-gold-light">Próxima leitura</span>
              <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                <span className="text-base font-semibold text-white">{next.readingTitle}</span>
                <span className="text-[13.5px] text-[#B9C0CE]">
                  Para a aula “{next.title}” · confirme até {deadline(next)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => select(next.id)}
                className="h-11 shrink-0 rounded-lg bg-gold px-[18px] text-sm font-semibold text-accent-foreground transition-colors hover:bg-[#D6AA5A]"
              >
                Abrir leitura
              </button>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Filtrar leituras"
            className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-5", mobileDetail && "hidden lg:grid")}
          >
            {FILTERS.map(([id, label], i) => {
              const on = id === filter;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setFilter(id)}
                  className={cn(
                    "flex flex-col items-start gap-1 px-4 py-3.5 text-left transition-colors sm:px-5 sm:py-4",
                    on ? "bg-primary text-white" : "bg-card text-foreground hover:bg-subtle",
                    i === 0 && "max-sm:col-span-2",
                  )}
                >
                  <span className="text-[26px] font-medium leading-none tracking-[-0.02em] tabular-nums sm:text-[30px]">{counts[id]}</span>
                  <span className={cn("font-mono text-[10.5px] uppercase tracking-[0.08em] sm:text-[11px]", on ? "text-gold-light" : "text-muted-foreground")}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[420px_minmax(0,1fr)]">
            <nav aria-label="Lista de leituras" className={cn("min-w-0 overflow-hidden rounded-xl border border-border bg-card", mobileDetail && "hidden lg:block")}>
              {groups.map((g, i) => (
                <div key={g.key} className={cn(i > 0 && "border-t border-line-soft")}>
                  <div className="px-5 pb-2 pt-4 font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">{g.name}</div>
                  <div className="px-2 pb-2.5">
                    {g.rows.map((a) => {
                      const b = bucketOf(a);
                      const on = a.id === selectedId;
                      const right =
                        b === "confirmed"
                          ? { t: "confirmada", c: "text-primary" }
                          : b === "missed"
                            ? { t: "não confirmada", c: "text-destructive" }
                            : b === "next"
                              ? { t: `até ${ddmm(dateOnly(a.date))}`, c: "font-medium text-gold-ink" }
                              : { t: ddmm(dateOnly(a.date)), c: "text-muted-foreground" };
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => select(a.id)}
                          aria-current={on ? "true" : undefined}
                          className={cn("flex min-h-[60px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors", on ? "bg-secondary" : "hover:bg-subtle")}
                        >
                          <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                            <Mark b={b} />
                          </span>
                          <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
                            <span className="text-sm font-medium leading-tight">{a.readingTitle}</span>
                            <span className="truncate text-[12.5px] text-muted-foreground">
                              Aula de {ddmm(dateOnly(a.date))} · {a.title}
                            </span>
                          </span>
                          <span className={cn("shrink-0 text-right font-mono text-[11px]", right.c)}>{right.t}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {groups.length === 0 && <p className="m-0 px-5 py-7 text-sm text-ink-4">Nenhuma leitura neste filtro.</p>}
            </nav>
            {sel && (
              <div className={cn("min-w-0", !mobileDetail && "hidden lg:block")}>
                <Link to="/dashboard/leitura" className="-ml-1.5 mb-4 flex h-9 items-center gap-1.5 self-start pl-1.5 pr-2.5 text-[13.5px] text-ink-3 lg:hidden">
                  <ArrowLeft className="h-4 w-4" />
                  Todas as leituras
                </Link>
                <Detail a={sel} saving={saving} onToggle={(c) => void toggle(sel, c)} />
              </div>
            )}
          </section>
        </>
      )}
    </PageBody>
  );
}
