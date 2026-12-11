import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Clock, Loader2, Lock, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import { PageBody } from "@/components/layout/PageHeader";
import {
  fetchQuizContent,
  grade,
  isBlank,
  useQuestionarios,
  type Answer,
  type Answers,
  type Question,
  type QuestionType,
  type QuizContent,
  type QuizItem,
  type QuizStatus,
} from "@/hooks/useQuestionarios";
import { flushAttemptQueue, friendlyError, logActivityAttempt, newAttemptId } from "@/lib/attemptLog";
import { clock, dateOnly, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<QuestionType, string> = {
  objetiva: "Objetiva",
  verdadeiro_falso: "Verdadeiro ou falso",
  ligar_colunas: "Ligar colunas",
  dissertativa: "Dissertativa",
};

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)}, ${clock(d)}`;
};

function timeLeft(until: string | null) {
  if (!until) return "sem prazo";
  const ms = new Date(until).getTime() - Date.now();
  const h = Math.floor(ms / 3600000);
  if (h < 1) return `encerra em ${Math.max(1, Math.round(ms / 60000))} min`;
  if (h < 24) return `encerra em ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? "encerra amanhã" : `encerra em ${days} dias`;
}

const lessonLine = (q: QuizItem) =>
  [q.moduleN ? `M${q.moduleN}${q.moduleName ? ` · ${q.moduleName}` : ""}` : null, q.lessonDate ? `aula de ${ddmm(dateOnly(q.lessonDate))}` : "sem aula vinculada"]
    .filter(Boolean)
    .join(" · ");

/* ── Lista ────────────────────────────────────────────────────────── */

type Filter = "todos" | QuizStatus;
const FILTERS: [Filter, string][] = [
  ["todos", "Todos"],
  ["open", "Abertos"],
  ["answered", "Respondidos"],
  ["closed", "Perdidos"],
  ["pending", "A liberar"],
];

function StatusIcon({ s }: { s: QuizStatus }) {
  if (s === "answered")
    return (
      <span aria-label="Respondido" className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-primary">
        <Check className="h-[11px] w-[11px] text-white" strokeWidth={3} />
      </span>
    );
  if (s === "open") return <span aria-label="Aberto" className="h-[18px] w-[18px] rounded-full border-2 border-gold-dark" />;
  if (s === "closed")
    return (
      <span aria-label="Perdido" className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] border-destructive-mid">
        <X className="h-[10px] w-[10px] text-destructive-mid" strokeWidth={3} />
      </span>
    );
  return <Lock aria-label="A liberar" className="h-4 w-4 text-[#9097A5]" />;
}

function rowRight(q: QuizItem): { text: string; cls: string; meta: string } {
  switch (q.status) {
    case "answered":
      return { text: "✓ respondido", cls: "font-medium text-primary", meta: q.submittedAt ? `Respondido em ${ddmm(new Date(q.submittedAt))}` : "Respondido" };
    case "open":
      return { text: timeLeft(q.until), cls: "font-medium text-gold-ink", meta: `${q.until ? `Até ${fmt(q.until)}` : "Sem prazo"}${q.draft ? " · rascunho salvo" : ""}` };
    case "closed":
      return { text: "Perdido", cls: "text-destructive", meta: `Prazo encerrado em ${q.until ? ddmm(new Date(q.until)) : "—"}` };
    default:
      return { text: q.from ? ddmm(new Date(q.from)) : "—", cls: "text-muted-foreground", meta: q.from ? `Disponível a partir de ${fmt(q.from)}` : "Ainda não liberado" };
  }
}

function QuizList({ items, filter, selectedId, onSelect }: { items: QuizItem[]; filter: Filter; selectedId: string | null; onSelect: (id: string) => void }) {
  const shown = items.filter((q) => filter === "todos" || q.status === filter);
  const groups: { key: string; name: string; rows: QuizItem[] }[] = [];
  for (const q of shown) {
    const key = q.moduleId || "sem-modulo";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: q.moduleN ? `M${q.moduleN} · ${q.moduleName}` : q.moduleName || "Outros questionários", rows: [] };
      groups.push(g);
    }
    g.rows.push(q);
  }
  return (
    <nav aria-label="Lista de questionários" className="overflow-hidden rounded-xl border border-border bg-card">
      {groups.map((g, i) => (
        <div key={g.key} className={cn(i > 0 && "border-t border-line-soft")}>
          <div className="flex items-baseline justify-between px-5 pb-2 pt-4">
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">{g.name}</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {g.rows.length} {g.rows.length === 1 ? "questionário" : "questionários"}
            </span>
          </div>
          <div className="px-2 pb-2.5">
            {g.rows.map((q) => {
              const r = rowRight(q);
              const on = q.id === selectedId;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelect(q.id)}
                  aria-current={on ? "true" : undefined}
                  className={cn("flex min-h-[60px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors", on ? "bg-secondary" : "hover:bg-subtle")}
                >
                  <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                    <StatusIcon s={q.status} />
                  </span>
                  <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
                    <span className="text-sm font-medium leading-tight">{q.title}</span>
                    <span className="text-[12.5px] text-muted-foreground">
                      {r.meta}
                      {!q.required && " · não obrigatório"}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-right font-mono text-[11.5px]", r.cls)}>{r.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {groups.length === 0 && <p className="m-0 px-5 py-7 text-sm text-ink-4">Nenhum questionário neste filtro.</p>}
    </nav>
  );
}

/* ── Cabeçalho do painel direito ──────────────────────────────────── */

function QuizHead({ q, size = "lg" }: { q: QuizItem; size?: "lg" | "md" }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">{lessonLine(q)}</span>
      <h2
        className={cn(
          "m-0 tracking-[-0.025em]",
          size === "lg" ? "text-[28px] font-light leading-[1.12] md:text-[34px]" : "text-[24px] font-medium leading-[1.15] md:text-[28px]",
        )}
      >
        {q.title}
      </h2>
    </div>
  );
}

/* ── Uma pergunta ─────────────────────────────────────────────────── */

function QuestionInput({ q, value, onChange }: { q: Question; value: Answer | undefined; onChange: (a: Answer) => void }) {
  const obj = value && typeof value === "object" ? value : {};
  if (q.type === "objetiva") {
    return (
      <div role="radiogroup" aria-label="Alternativas" className="flex flex-col gap-2">
        {q.options.map((o, i) => {
          const on = value === String(i);
          return (
            <label
              key={i}
              className={cn(
                "flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-[10px] px-4 py-2.5 text-[15px] transition-colors",
                on ? "border-[1.5px] border-primary bg-[#F3F5F9]" : "border border-border bg-card hover:bg-subtle",
              )}
            >
              <input
                type="radio"
                name={`q-${q.id}`}
                checked={on}
                onChange={() => onChange(String(i))}
                className="m-0 h-[18px] w-[18px] shrink-0 accent-[#1F3051]"
              />
              <span className="w-3.5 shrink-0 font-mono text-xs text-muted-foreground">{"ABCDEFGH".charAt(i)}</span>
              <span>{o}</span>
            </label>
          );
        })}
      </div>
    );
  }
  if (q.type === "verdadeiro_falso") {
    return (
      <div className="flex flex-col gap-2">
        {q.options.map((p, i) => {
          const v = obj[String(i)];
          const set = (x: string) => onChange({ ...obj, [String(i)]: x });
          return (
            <div key={i} className="flex flex-col gap-3 rounded-[10px] border border-border py-3 pl-4 pr-3 sm:flex-row sm:items-center sm:gap-3.5">
              <span className="flex-grow text-[14.5px] leading-[1.45]">{p}</span>
              <div role="group" aria-label={`Verdadeiro ou falso: ${p}`} className="flex shrink-0 self-end overflow-hidden rounded-lg border border-input sm:self-auto">
                {(
                  [
                    ["verdadeiro", "V", "Verdadeiro"],
                    ["falso", "F", "Falso"],
                  ] as const
                ).map(([val, letter, label], k) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => set(val)}
                    aria-pressed={v === val}
                    aria-label={label}
                    className={cn(
                      "h-10 w-12 text-sm font-semibold transition-colors",
                      k === 1 && "border-l border-input",
                      v === val ? "bg-primary text-primary-foreground" : "bg-card text-ink-3 hover:bg-secondary",
                    )}
                  >
                    {letter}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  if (q.type === "ligar_colunas") {
    return (
      <div className="flex flex-col gap-2.5">
        {q.lefts.map((left, i) => {
          const v = obj[String(i)] || "";
          const id = `m-${q.id}-${i}`;
          return (
            <div key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center sm:gap-2.5">
              <label htmlFor={id} className="rounded-lg bg-[#F6F4EF] px-3.5 py-3 text-[14.5px] font-medium">
                {left}
              </label>
              <select
                id={id}
                value={v}
                onChange={(e) => onChange({ ...obj, [String(i)]: e.target.value })}
                className={cn(
                  "h-[46px] rounded-lg bg-card px-3 text-sm",
                  v ? "border-[1.5px] border-primary text-foreground" : "border border-input text-muted-foreground",
                )}
              >
                <option value="">Escolha…</option>
                {q.rights.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    );
  }
  const text = typeof value === "string" ? value : "";
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        rows={7}
        aria-label="Sua resposta"
        placeholder="Escreva sua resposta…"
        className="resize-y rounded-[10px] border border-input px-4 py-3.5 text-[15px] leading-[1.55] text-foreground outline-none focus:border-primary"
      />
      <span className="self-end font-mono text-[11px] text-muted-foreground">
        {text.length} {text.length === 1 ? "caractere" : "caracteres"}
      </span>
    </div>
  );
}

/* ── Responder (uma pergunta por vez) + revisão ───────────────────── */

type SaveState = "idle" | "saving" | "saved" | "error";

function Runner({
  q,
  content,
  initial,
  startAt,
  onExit,
  onSubmitted,
  onDraftChange,
}: {
  q: QuizItem;
  content: QuizContent;
  initial: Answers;
  startAt: number;
  onExit: () => void;
  onSubmitted: () => Promise<void>;
  onDraftChange: (a: Answers | null) => void;
}) {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const qs = content.questions;
  const [answers, setAnswers] = useState<Answers>(initial);
  const [idx, setIdx] = useState(startAt);
  const [stage, setStage] = useState<"answer" | "review">("answer");
  const [save, setSave] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [askExit, setAskExit] = useState(false);
  const [askBlank, setAskBlank] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<Answers | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const answeredN = qs.filter((x) => !isBlank(x, answers[x.id])).length;
  const blanks = qs.length - answeredN;

  const persist = useCallback(
    async (a: Answers) => {
      if (!user) return;
      setSave("saving");
      const { error } = await supabase
        .from("quiz_drafts")
        .upsert({ user_id: user.id, quiz_id: q.id, answers: a, updated_at: new Date().toISOString() }, { onConflict: "user_id,quiz_id" });
      if (error) {
        setSave("error");
        return;
      }
      pending.current = null;
      setSave("saved");
      setSavedAt(new Date());
    },
    [user, q.id],
  );

  // Grava o rascunho 700 ms depois da última mudança; ao sair, grava o que faltou.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current) void persist(pending.current);
    },
    [persist],
  );

  const setAnswer = (qid: string, a: Answer) => {
    const next = { ...answers, [qid]: a };
    setAnswers(next);
    onDraftChange(next);
    setAskBlank(false);
    pending.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(next), 700);
  };

  const go = (i: number) => {
    setStage("answer");
    setIdx(i);
    setAskExit(false);
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const exit = () => {
    if (answeredN > 0 && !askExit) {
      setAskExit(true);
      return;
    }
    logActivityAttempt({ userId: user?.id, kind: "quiz", refId: q.id, cohortId: selectedCohort?.id, outcome: "exit_with_draft" });
    onExit();
  };

  async function submit() {
    if (blanks > 0 && !askBlank) {
      setAskBlank(true);
      return;
    }
    setAskBlank(false);
    setSendError(null);
    setSending(true);
    clearTimeout(timer.current);
    const attemptId = newAttemptId();
    const log = (outcome: string, msg?: string) =>
      logActivityAttempt({ userId: user?.id, kind: "quiz", refId: q.id, cohortId: selectedCohort?.id, attemptId, outcome, errorMessage: msg ?? null });
    log("started");
    const { error } = await supabase.rpc("submit_quiz", { p_quiz_id: q.id, p_answers: answers });
    if (error) {
      setSending(false);
      if (error.code === "23505") {
        log("duplicate");
        await onSubmitted();
        return;
      }
      log("server_error", `${error.code ?? ""} ${error.message}`);
      setSendError(
        error.message.includes("quiz_closed")
          ? "O prazo deste questionário encerrou antes do envio. Suas respostas continuam salvas como rascunho, mas não contam mais."
          : `${friendlyError(error)} Suas respostas continuam salvas; tente enviar de novo.`,
      );
      return;
    }
    log("success");
    pending.current = null;
    await onSubmitted();
    setSending(false);
  }

  const cur = qs[Math.min(idx, qs.length - 1)];

  const savedLabel =
    save === "saving"
      ? "Salvando…"
      : save === "error"
        ? "Não foi possível salvar o rascunho"
        : savedAt
          ? `Rascunho salvo às ${clock(savedAt)}`
          : "Salvamento automático";

  if (stage === "review") {
    return (
      <div ref={topRef} className="flex scroll-mt-24 flex-col gap-5">
        <button
          type="button"
          onClick={() => go(qs.length - 1)}
          className="-ml-1.5 -mt-2 flex h-9 items-center gap-1.5 self-start rounded-lg pl-1.5 pr-2.5 text-[13.5px] text-ink-3 transition-colors hover:bg-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar às perguntas
        </button>
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">{q.title}</span>
          <h2 className="m-0 text-[24px] font-medium leading-[1.15] tracking-[-0.02em] md:text-[28px]">Revise antes de enviar</h2>
        </div>
        <div className="rounded-[10px] border border-border">
          {qs.map((x, i) => {
            const b = isBlank(x, answers[x.id]);
            return (
              <div key={x.id} className={cn("flex items-center gap-3.5 px-4 py-3.5", i > 0 && "border-t border-line-soft")}>
                <span className="w-[18px] shrink-0 font-mono text-xs text-gold-dark">{i + 1}</span>
                <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{x.question}</span>
                  <span className={cn("font-mono text-[11px]", b ? "text-gold-ink" : "text-muted-foreground")}>
                    {b ? "Em branco" : "Respondida"} · {TYPE_LABEL[x.type]}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => go(i)}
                  className="h-9 shrink-0 rounded-lg border border-border bg-card px-3 text-[13px] text-ink-2 transition-colors hover:bg-secondary"
                >
                  {b ? "Responder" : "Editar"}
                </button>
              </div>
            );
          })}
        </div>
        {askBlank && (
          <p role="alert" className="m-0 animate-in fade-in rounded-lg border border-gold-line bg-gold-tint px-4 py-3.5 text-[13.5px] leading-normal text-[#5B4312]">
            Você deixou {blanks} {blanks === 1 ? "pergunta" : "perguntas"} em branco. Depois de enviar, não dá para voltar e responder.
          </p>
        )}
        {sendError && (
          <p role="alert" className="m-0 rounded-lg bg-destructive-soft px-4 py-3.5 text-[13.5px] leading-normal text-destructive">
            {sendError}
          </p>
        )}
        {sending ? (
          <div className="flex h-12 items-center justify-center gap-2.5 rounded-lg bg-secondary text-[15px] text-[#3A4458]">
            <Loader2 className="h-[17px] w-[17px] animate-spin text-primary" />
            Enviando respostas…
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void submit()}
            className="h-12 rounded-lg bg-primary text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
          >
            {askBlank ? "Enviar mesmo assim" : "Enviar respostas"}
          </button>
        )}
        <p className="m-0 text-[12.5px] leading-normal text-muted-foreground">Depois de enviado, não é possível alterar as respostas.</p>
      </div>
    );
  }

  return (
    <div ref={topRef} className="flex scroll-mt-24 flex-col gap-[22px]">
      <div className="-mt-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={exit}
          className="-ml-1.5 flex h-9 items-center gap-1.5 rounded-lg pl-1.5 pr-2.5 text-[13.5px] text-ink-3 transition-colors hover:bg-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </button>
        <span aria-live="polite" className={cn("flex items-center gap-1.5 font-mono text-[11px]", save === "error" ? "text-destructive" : "text-muted-foreground")}>
          {save === "saving" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Clock className="h-[13px] w-[13px]" />}
          {savedLabel}
        </span>
      </div>
      <QuizHead q={q} size="md" />
      <nav aria-label="Perguntas" className="flex flex-wrap gap-2">
        {qs.map((x, i) => {
          const done = !isBlank(x, answers[x.id]);
          const on = i === idx;
          return (
            <button
              key={x.id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Pergunta ${i + 1}, ${done ? "respondida" : "em branco"}`}
              aria-current={on ? "step" : undefined}
              className={cn(
                "flex h-10 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg border font-mono text-[13px] transition-colors",
                on ? "border-primary bg-primary text-white" : done ? "border-primary bg-card text-primary" : "border-input bg-card text-muted-foreground",
              )}
            >
              {i + 1}
              {done && !on && <Check className="h-3 w-3" strokeWidth={3} />}
            </button>
          );
        })}
      </nav>
      <div className="flex flex-col gap-4 pt-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-gold-ink">
          Pergunta {idx + 1} de {qs.length} · {TYPE_LABEL[cur.type]}
        </span>
        <p className="m-0 whitespace-pre-line text-[17px] font-medium leading-[1.4] md:text-[19px]">{cur.question}</p>
        <QuestionInput key={cur.id} q={cur} value={answers[cur.id]} onChange={(a) => setAnswer(cur.id, a)} />
      </div>
      <div className="flex gap-2.5 pt-1.5">
        <button
          type="button"
          onClick={() => go(idx - 1)}
          disabled={idx === 0}
          className="h-12 rounded-lg border border-input bg-card px-[18px] text-[15px] text-ink-2 transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:text-[#B0B5BF] disabled:hover:bg-card"
        >
          Anterior
        </button>
        <button
          type="button"
          onClick={() => (idx < qs.length - 1 ? go(idx + 1) : setStage("review"))}
          className="flex h-12 flex-grow items-center justify-center gap-2 rounded-lg bg-primary text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
        >
          {idx === qs.length - 1 ? "Revisar e enviar" : "Próxima"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
      {askExit && (
        <div role="alertdialog" aria-label="Sair do questionário" className="flex animate-in fade-in flex-col gap-3 rounded-[10px] bg-sidebar p-[18px] text-[#E9E4D8]">
          <span className="text-[15px] font-semibold text-white">Sair do questionário?</span>
          <span className="text-[13.5px] leading-normal text-[#B9C0CE]">
            Você respondeu {answeredN} de {qs.length} perguntas. O rascunho fica salvo e você continua de onde parou, até em outro aparelho.
          </span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setAskExit(false)}
              className="h-[42px] flex-grow rounded-lg bg-gold text-sm font-semibold text-accent-foreground transition-colors hover:bg-[#D6AA5A]"
            >
              Continuar respondendo
            </button>
            <button
              type="button"
              onClick={exit}
              className="h-[42px] rounded-lg border border-[#3C4F78] px-3.5 text-sm text-[#E9E4D8] transition-colors hover:bg-[#25365E]"
            >
              Sair e continuar depois
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Gabarito ─────────────────────────────────────────────────────── */

type Line = { mark: string; good?: boolean; text: string };

function answerKeyLines(x: Question, a: Answer | undefined): Line[] {
  const obj = a && typeof a === "object" ? a : {};
  const ok = grade(x, a);
  if (x.type === "objetiva") {
    const mine = typeof a === "string" && a !== "" ? x.options[Number(a)] : null;
    const lines: Line[] = [{ mark: ok ? "✓" : "✕", good: !!ok, text: `Sua resposta: ${mine ?? "(em branco)"}` }];
    if (!ok && x.correctOption != null) lines.push({ mark: "→", text: `Correta: ${x.options[x.correctOption]}` });
    return lines;
  }
  if (x.type === "verdadeiro_falso") {
    let key: Record<string, string> = {};
    try {
      key = x.expected ? JSON.parse(x.expected) : {};
    } catch {
      /* sem gabarito */
    }
    const L = (v?: string) => (v === "verdadeiro" ? "V" : v === "falso" ? "F" : "—");
    return x.options.map((p, i) => {
      const mine = obj[String(i)];
      const right = key[String(i)];
      return { mark: mine === right ? "✓" : "✕", good: mine === right, text: `${p}\nVocê: ${L(mine)} · Correta: ${L(right)}` };
    });
  }
  if (x.type === "ligar_colunas") {
    return x.pairs.map((p, i) => {
      const mine = obj[String(i)];
      const good = mine === p.right;
      return { mark: good ? "✓" : "✕", good, text: `${p.left} → ${mine || "(em branco)"}${good ? "" : `\nCorreta: ${p.right}`}` };
    });
  }
  const lines: Line[] = [{ mark: "·", text: `Sua resposta: ${typeof a === "string" && a.trim() ? a : "(em branco)"}` }];
  if (x.expected) lines.push({ mark: "→", text: `Resposta esperada: ${x.expected}` });
  return lines;
}

function Result({ q, content, justSent }: { q: QuizItem; content: QuizContent; justSent: boolean }) {
  const hasText = content.questions.some((x) => x.type === "dissertativa");
  return (
    <div className="flex flex-col gap-[22px]">
      <div className="flex animate-in fade-in items-center gap-4 rounded-xl bg-primary p-5 text-[#E9E4D8]">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold text-sidebar">
          <Check className="h-[22px] w-[22px]" strokeWidth={2.6} />
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-base font-semibold text-white">
            {justSent ? "Respostas enviadas agora" : content.submittedAt ? `Respondido em ${ddmm(new Date(content.submittedAt))} às ${clock(new Date(content.submittedAt))}` : "Respondido"}
          </span>
          <span className="text-[13px] text-[#B9C0CE]">{q.title}</span>
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Gabarito</span>
        {hasText && <span className="text-[13.5px] text-ink-3">Na dissertativa, compare a sua resposta com a resposta esperada.</span>}
      </div>
      <div className="flex flex-col gap-3">
        {content.questions.map((x, i) => {
          const ok = grade(x, content.answers[x.id]);
          return (
            <div key={x.id} className="flex flex-col gap-2.5 rounded-[10px] border border-border px-[18px] py-4">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[14.5px] font-medium leading-[1.45]">
                  <span className="mr-2 font-mono text-xs text-gold-dark">{i + 1}</span>
                  {x.question}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-1 font-mono text-[11px]",
                    ok === null ? "bg-secondary text-ink-3" : ok ? "bg-[#E6EAF2] text-primary" : "bg-destructive-soft text-destructive",
                  )}
                >
                  {ok === null ? "Dissertativa" : ok ? "Correta" : "Incorreta"}
                </span>
              </div>
              {answerKeyLines(x, content.answers[x.id]).map((ln, k) => (
                <div key={k} className="flex gap-2.5 text-[13.5px] leading-[1.45] text-[#3A4458]">
                  <span
                    className={cn(
                      "w-3.5 shrink-0 font-mono font-semibold",
                      ln.mark === "✓" ? "text-primary" : ln.mark === "✕" ? "text-destructive-mid" : "font-normal text-muted-foreground",
                    )}
                  >
                    {ln.mark}
                  </span>
                  <span className="whitespace-pre-line">{ln.text}</span>
                </div>
              ))}
              {x.complement && (
                <p className="m-0 whitespace-pre-line rounded-lg bg-[#F6F4EF] px-3.5 py-2.5 text-[13px] leading-normal text-ink-2">
                  <span className="mb-0.5 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-ink">Comentário do professor</span>
                  {x.complement}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Painel direito ───────────────────────────────────────────────── */

function Detail({
  q,
  nextOpen,
  onSelect,
  onChanged,
  onDraftChange,
}: {
  q: QuizItem;
  nextOpen: QuizItem | null;
  onSelect: (id: string) => void;
  onChanged: (patch: Partial<QuizItem>) => void;
  onDraftChange: (a: Answers | null) => void;
}) {
  const [content, setContent] = useState<QuizContent | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [stage, setStage] = useState<"info" | "run">("info");
  const [justSent, setJustSent] = useState(false);
  const needsContent = q.status === "open" || q.status === "answered";

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setContent(await fetchQuizContent(q.id));
    } catch {
      setLoadError(true);
    }
  }, [q.id]);

  useEffect(() => {
    setContent(null);
    setStage("info");
    setJustSent(false);
    if (needsContent) void load();
  }, [q.id, needsContent, load]);

  const footer = nextOpen && (stage === "info" || q.status === "answered") && (
    <div className="flex items-center justify-between gap-4 border-t border-line-soft pt-[18px]">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-mono text-[11px] text-muted-foreground">Ainda aberto</span>
        <span className="truncate text-[14.5px] font-medium">{nextOpen.title}</span>
      </span>
      <button
        type="button"
        onClick={() => onSelect(nextOpen.id)}
        className="h-10 shrink-0 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
      >
        Ir para ele
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (q.status === "pending") {
    body = (
      <div className="flex flex-col gap-5">
        <QuizHead q={q} />
        <div className="flex items-center gap-4 rounded-[10px] border border-dashed border-[#D2CCBE] p-6">
          <Lock className="h-[22px] w-[22px] shrink-0 text-muted-foreground" />
          <span className="flex flex-col gap-1">
            <span className="text-base font-semibold">{q.from ? `Disponível a partir de ${fmt(q.from)}` : "Ainda não liberado"}</span>
            <span className="text-sm text-ink-3">Você recebe uma notificação quando ele abrir.</span>
          </span>
        </div>
      </div>
    );
  } else if (q.status === "closed") {
    body = (
      <div className="flex flex-col gap-5">
        <QuizHead q={q} />
        <div className="flex flex-col gap-1.5 rounded-[10px] bg-destructive-soft px-5 py-[18px] text-[#6E2A10]">
          <span className="text-[15px] font-semibold">Prazo encerrado sem resposta</span>
          <span className="text-sm leading-normal">
            O questionário fechou em {q.until ? fmt(q.until) : "—"}.{" "}
            {q.required ? "Ele entra no seu percentual de questionários como não respondido." : "Ele não era obrigatório, então não afeta o seu percentual."}
          </span>
        </div>
        <p className="m-0 text-sm leading-[1.55] text-ink-3">O gabarito fica disponível só para quem respondeu.</p>
        {q.lessonId && (
          <Link
            to={`/dashboard/aulas?aula=${q.lessonId}`}
            className="flex h-11 items-center self-start rounded-lg border border-input bg-card px-4 text-sm text-ink-2 transition-colors hover:bg-secondary"
          >
            Rever a aula “{q.lessonTitle}”
          </Link>
        )}
      </div>
    );
  } else if (loadError) {
    body = (
      <div className="flex flex-col gap-4">
        <QuizHead q={q} />
        <p className="m-0 rounded-lg bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          Não foi possível abrir o questionário.{" "}
          <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </p>
      </div>
    );
  } else if (!content) {
    body = (
      <div className="flex flex-col gap-5" aria-busy="true">
        <QuizHead q={q} />
        <div className="h-[72px] animate-pulse rounded-[10px] bg-secondary" />
        <div className="h-12 w-56 animate-pulse rounded-lg bg-secondary" />
      </div>
    );
  } else if (q.status === "answered" && content.answered) {
    body = <Result q={q} content={content} justSent={justSent} />;
  } else if (stage === "run" && content.questions.length > 0) {
    const draft = q.draft || {};
    const first = content.questions.findIndex((x) => isBlank(x, draft[x.id]));
    body = (
      <Runner
        q={q}
        content={content}
        initial={draft}
        startAt={first < 0 ? 0 : first}
        onExit={() => setStage("info")}
        onDraftChange={onDraftChange}
        onSubmitted={async () => {
          const c = await fetchQuizContent(q.id).catch(() => null);
          if (c) setContent(c);
          setJustSent(true);
          onChanged({ status: "answered", submittedAt: c?.submittedAt ?? new Date().toISOString(), draft: null });
          toast.success("Respostas enviadas", { description: "O gabarito já está liberado." });
        }}
      />
    );
  } else {
    const draft = q.draft || {};
    const done = content.questions.filter((x) => !isBlank(x, draft[x.id])).length;
    const tot = content.questions.length;
    const types = (Object.keys(TYPE_LABEL) as QuestionType[])
      .map((t) => [t, content.questions.filter((x) => x.type === t).length] as const)
      .filter(([, n]) => n > 0)
      .map(([t, n]) => `${n} ${TYPE_LABEL[t].toLowerCase()}`)
      .join(" · ");
    body = (
      <div className="flex flex-col gap-[22px]">
        <QuizHead q={q} />
        <dl className="m-0 grid grid-cols-1 gap-px overflow-hidden rounded-[10px] border border-border bg-border sm:grid-cols-3">
          {(
            [
              ["Prazo", q.until ? fmt(q.until) : "Sem prazo", ""],
              ["Situação", `Aberto · ${timeLeft(q.until)}`, "text-gold-ink"],
              ["Tamanho", `${tot} ${tot === 1 ? "pergunta" : "perguntas"}`, ""],
            ] as const
          ).map(([dt, dd, cls]) => (
            <div key={dt} className="flex flex-col gap-1 bg-card px-4 py-3.5">
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{dt}</dt>
              <dd className={cn("m-0 text-[15px] font-medium", cls)}>{dd}</dd>
            </div>
          ))}
        </dl>
        {types && <span className="text-sm text-ink-3">{types}{!q.required && " · não obrigatório"}</span>}
        {done > 0 && (
          <div className="flex items-center gap-3">
            <div className="h-1 flex-grow overflow-hidden rounded-sm bg-[#ECE9E1]">
              <div className="h-1 bg-gold" style={{ width: `${Math.round((done / tot) * 100)}%` }} />
            </div>
            <span className="font-mono text-[11.5px] text-muted-foreground">
              Rascunho · {done} de {tot} respondidas
            </span>
          </div>
        )}
        <p className="m-0 rounded-lg bg-[#F6F4EF] px-4 py-3.5 text-[13.5px] leading-[1.55] text-[#3A4458]">
          Você responde uma pergunta por vez e pode sair quando quiser: o rascunho fica salvo e você continua até em outro aparelho. O gabarito aparece aqui logo depois do envio.
        </p>
        {tot === 0 ? (
          <p className="m-0 text-sm text-ink-4">Este questionário ainda não tem perguntas. Fale com a coordenação.</p>
        ) : (
          <button
            type="button"
            onClick={() => setStage("run")}
            className="flex h-12 items-center gap-2 self-start rounded-lg bg-primary px-[22px] text-[15px] font-medium text-primary-foreground transition-colors hover:bg-[#172440]"
          >
            {done > 0 ? "Continuar de onde parei" : "Começar questionário"}
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <article className="flex flex-col gap-5 rounded-xl border border-border bg-card px-5 pb-7 pt-6 sm:px-9 sm:pb-9 sm:pt-8">
      {body}
      {footer}
    </article>
  );
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function QuizzesPage() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const { items, error, reload, setItems } = useQuestionarios();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>("todos");

  useEffect(() => {
    if (!user) return;
    void flushAttemptQueue(user.id);
    logActivityAttempt({ userId: user.id, kind: "view", cohortId: selectedCohort?.id, outcome: "quiz_page" });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const paramId = params.get("quiz");
  const defaultId = useMemo(() => {
    if (!items?.length) return null;
    return (
      items.find((q) => q.status === "open")?.id ||
      [...items].filter((q) => q.status === "answered").sort((a, b) => ((a.submittedAt || "") < (b.submittedAt || "") ? 1 : -1))[0]?.id ||
      items[0].id
    );
  }, [items]);
  const selectedId = paramId && items?.some((q) => q.id === paramId) ? paramId : defaultId;
  const sel = items?.find((q) => q.id === selectedId) || null;
  const nextOpen = items?.find((q) => q.status === "open" && q.id !== selectedId) || null;
  const mobileDetail = !!paramId && !!sel;

  const select = (id: string) => {
    setParams({ quiz: id }, { replace: !!paramId });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const patch = (id: string, p: Partial<QuizItem>) => setItems((list) => list && list.map((q) => (q.id === id ? { ...q, ...p } : q)));

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { todos: 0, open: 0, answered: 0, closed: 0, pending: 0 };
    for (const q of items || []) {
      c.todos++;
      c[q.status]++;
    }
    return c;
  }, [items]);

  return (
    <PageBody>
      <section className={cn("flex flex-col gap-2.5", mobileDetail && "hidden lg:flex")}>
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
          {selectedCohort ? `${selectedCohort.name} · ` : ""}todos os questionários
        </span>
        <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">Questionários</h1>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive-soft px-5 py-4 text-sm text-destructive">
          {error}
          <button type="button" onClick={() => void reload()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </div>
      )}

      {!items && !error && (
        <div className="flex flex-col gap-7" aria-busy="true" aria-label="Carregando os questionários">
          <div className="h-[84px] animate-pulse rounded-xl border border-border bg-card" />
          <div className="grid gap-8 lg:grid-cols-[400px_minmax(0,1fr)]">
            <div className="h-[420px] animate-pulse rounded-xl border border-border bg-card" />
            <div className="hidden h-[420px] animate-pulse rounded-xl border border-border bg-card lg:block" />
          </div>
        </div>
      )}

      {items && items.length === 0 && (
        <p className="m-0 rounded-xl border border-dashed border-[#D2CCBE] px-6 py-8 text-[15px] text-ink-3">
          Ainda não há questionários para a sua turma. Eles aparecem aqui depois das aulas.
        </p>
      )}

      {items && items.length > 0 && (
        <>
          <div
            role="tablist"
            aria-label="Filtrar questionários"
            className={cn("grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-5", mobileDetail && "hidden lg:grid")}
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
                    i === 0 && "max-sm:hidden",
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

          <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[400px_minmax(0,1fr)]">
            <div className={cn("min-w-0", mobileDetail && "hidden lg:block")}>
              <QuizList items={items} filter={filter} selectedId={selectedId} onSelect={select} />
            </div>
            {sel && (
              <div className={cn("min-w-0", !mobileDetail && "hidden lg:block")}>
                <Link to="/dashboard/questionarios" className="-ml-1.5 mb-4 flex h-9 items-center gap-1.5 self-start pl-1.5 pr-2.5 text-[13.5px] text-ink-3 lg:hidden">
                  <ArrowLeft className="h-4 w-4" />
                  Todos os questionários
                </Link>
                <Detail
                  key={sel.id}
                  q={sel}
                  nextOpen={nextOpen}
                  onSelect={select}
                  onChanged={(p) => patch(sel.id, p)}
                  onDraftChange={(a) => patch(sel.id, { draft: a })}
                />
              </div>
            )}
          </section>
        </>
      )}
    </PageBody>
  );
}
