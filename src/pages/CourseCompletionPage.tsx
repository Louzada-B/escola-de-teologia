import { useState } from "react";
import { toast } from "sonner";
import { CalendarPlus, Download, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { supabase } from "@/integrations/supabase/client";
import EndShell from "@/components/layout/EndShell";
import { CertificatePreview, generateCertificatePdf } from "@/components/certificate/Certificate";
import { useCourseEnd, type CourseEnd, type Graduation } from "@/hooks/useCourseEnd";
import { MIN_PCT, MIN_SPECIAL } from "@/lib/completion";
import { dateOnly, daysFromToday, ddmm, hm } from "@/lib/ptDates";
import { downloadIcs } from "@/lib/ics";
import { cn } from "@/lib/utils";

const WEEK = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const WEEK_LONG = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const br = (d: string) => d.split("-").reverse().join("/");
const firstName = (n?: string | null) => (n || "").trim().split(/\s+/)[0] || "";

export default function CourseCompletionPage() {
  const { data, loading, setData } = useCourseEnd();
  return (
    <EndShell>
      {loading || !data ? (
        <div className="flex flex-grow items-center justify-center text-sm text-muted-foreground">
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Não encontramos a sua turma. Fale com a coordenação."}
        </div>
      ) : data.evaluationSent ? (
        <Conclusion data={data} />
      ) : (
        <EvaluationGate data={data} onSent={() => setData({ ...data, evaluationSent: true })} />
      )}
    </EndShell>
  );
}

/* ── Avaliação do curso (obrigatória, uma vez) ───────────────────── */

const LABELS = ["Ruim", "Fraco", "Bom", "Muito bom", "Excelente"];
const CONSENT = [
  ["name", "Sim, com meu primeiro nome"],
  ["anonymous", "Sim, sem o meu nome"],
  ["none", "Não"],
] as const;

function Scale({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1.5 sm:gap-2">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === value}
          onClick={() => onChange(n)}
          className={cn(
            "flex h-16 flex-col items-center justify-center gap-0.5 rounded-[10px] border transition-colors",
            n === value
              ? "border-[1.5px] border-primary bg-primary text-white"
              : n < value
                ? "border-primary bg-[#E6EAF2] text-primary"
                : "border-input bg-card text-ink-2 hover:bg-secondary",
          )}
        >
          <span className="text-xl font-medium">{n}</span>
          <span className="text-[10.5px] leading-tight sm:text-[11.5px]">{LABELS[n - 1]}</span>
        </button>
      ))}
    </div>
  );
}

function Block({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3.5 rounded-xl border border-border bg-card px-5 py-6 sm:px-[30px] sm:py-[26px]">
      <legend className="-ml-2 px-2 font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">{n}</legend>
      {children}
    </fieldset>
  );
}

const area =
  "w-full resize-y rounded-[10px] border border-input bg-card px-4 py-3.5 text-[15px] leading-[1.55] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";

function EvaluationGate({ data, onSent }: { data: CourseEnd; onSent: () => void }) {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const [overall, setOverall] = useState(0);
  const [profs, setProfs] = useState(0);
  const [liked, setLiked] = useState("");
  const [improve, setImprove] = useState("");
  const [rec, setRec] = useState<"" | "sim" | "nao">("");
  const [extra, setExtra] = useState("");
  const [consent, setConsent] = useState<(typeof CONSENT)[number][0]>("name");
  const [sending, setSending] = useState(false);

  const missing = [
    !overall && "nota geral",
    !profs && "nota dos professores",
    !liked.trim() && "o que mais gostou",
    !improve.trim() && "o que poderia melhorar",
    !rec && "se recomendaria",
  ].filter(Boolean) as string[];
  const done = 5 - missing.length;

  async function send() {
    if (!user || missing.length || isImpersonating) return;
    setSending(true);
    const { error } = await supabase.from("course_evaluations").insert({
      user_id: user.id,
      cohort_id: data.cohort.id,
      overall_rating: overall,
      professors_rating: profs,
      liked_most: liked.trim(),
      improvements: improve.trim(),
      would_recommend: rec === "sim",
      additional_comments: extra.trim() || null,
      publicity_consent: consent,
    });
    setSending(false);
    if (error && error.code !== "23505") {
      toast.error("Não foi possível enviar", { description: "Tente de novo. Se continuar, fale com a coordenação." });
      return;
    }
    window.scrollTo({ top: 0 });
    onSent();
  }

  return (
    <div className="flex flex-grow justify-center px-5 pb-[72px] pt-10 sm:px-8 sm:pt-14">
      <div className="flex w-[760px] max-w-full flex-col gap-7">
        <section className="flex flex-col gap-2.5">
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-gold-ink">Último passo da formação</span>
          <h1 className="m-0 text-[38px] font-light leading-[1.05] tracking-[-0.03em] sm:text-[52px]">Avaliação do curso</h1>
          <p className="m-0 text-base leading-relaxed text-ink-2">
            Antes de ver sua conclusão e o certificado, conte como foi o curso. Leva uns 5 minutos, é respondida uma única vez e ajuda a
            coordenação a preparar a próxima turma.
          </p>
          <div className="flex items-center gap-3 pt-1.5">
            <div className="h-1 flex-grow overflow-hidden rounded-sm bg-[#ECE9E1]">
              <div className="h-1 bg-gold transition-[width] duration-300" style={{ width: `${(done / 5) * 100}%` }} />
            </div>
            <span className="font-mono text-[11.5px] text-muted-foreground">{done} de 5 respostas</span>
          </div>
        </section>

        <Block n="01">
          <span className="text-lg font-semibold">Como você avalia o curso de forma geral?</span>
          <Scale value={overall} onChange={setOverall} label="Nota geral" />
        </Block>
        <Block n="02">
          <span className="text-lg font-semibold">E os professores?</span>
          <Scale value={profs} onChange={setProfs} label="Nota dos professores" />
        </Block>
        <Block n="03">
          <div className="flex flex-col gap-2">
            <label htmlFor="av-liked" className="text-lg font-semibold">
              O que você mais gostou?
            </label>
            <textarea id="av-liked" rows={4} value={liked} onChange={(e) => setLiked(e.target.value)} placeholder="Uma aula, um professor, a turma, um momento…" className={area} />
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <label htmlFor="av-improve" className="text-lg font-semibold">
              O que poderia melhorar?
            </label>
            <textarea id="av-improve" rows={4} value={improve} onChange={(e) => setImprove(e.target.value)} placeholder="Horários, conteúdo, o portal, a organização…" className={area} />
          </div>
        </Block>
        <Block n="04">
          <span className="text-lg font-semibold">Você recomendaria o curso a alguém da igreja?</span>
          <div className="flex gap-2.5">
            {(["sim", "nao"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={rec === v}
                onClick={() => setRec(v)}
                className={cn(
                  "h-12 rounded-[10px] border px-7 text-[15px] font-medium transition-colors",
                  rec === v ? "border-[1.5px] border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary",
                )}
              >
                {v === "sim" ? "Sim" : "Não"}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <label htmlFor="av-extra" className="text-[15px] font-semibold">
              Algo mais que queira dizer? <span className="font-normal text-muted-foreground">(opcional)</span>
            </label>
            <textarea id="av-extra" rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} className={area} />
          </div>
        </Block>
        <Block n="05 · opcional">
          <span className="flex flex-col gap-1.5">
            <span className="text-lg font-semibold">A Escola pode usar o seu comentário na divulgação do curso?</span>
            <span className="text-sm leading-normal text-ink-3">
              Por exemplo, num post no Instagram da Escola de Teologia com um trecho do que você escreveu em “O que você mais gostou” ou em “Algo
              mais”. Nunca usamos as notas nem o que poderia melhorar.
            </span>
          </span>
          <div role="radiogroup" aria-label="Autorização de divulgação" className="flex flex-col gap-2">
            {CONSENT.map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={consent === v}
                onClick={() => setConsent(v)}
                className={cn(
                  "flex min-h-12 items-center gap-3 rounded-[10px] border px-3.5 py-2.5 text-left text-[15px] transition-colors",
                  consent === v ? "border-[1.5px] border-primary bg-[#F4F6FA]" : "border-input bg-card text-ink-2 hover:bg-secondary",
                )}
              >
                <span
                  className={cn(
                    "h-[18px] w-[18px] shrink-0 rounded-full bg-white",
                    consent === v ? "border-[5px] border-primary" : "border-[1.5px] border-[#B8B3A7]",
                  )}
                />
                {label}
              </button>
            ))}
          </div>
          <span className="text-[13px] text-muted-foreground">Você pode mudar isso depois, falando com a coordenação.</span>
        </Block>

        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end sm:gap-4">
          <span aria-live="polite" className="text-[13.5px] text-ink-3">
            {missing.length ? `Falta: ${missing.join(", ")}.` : isImpersonating ? "Visualização da gestão: o envio fica desligado." : ""}
          </span>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!!missing.length || sending || isImpersonating}
            className="flex h-[52px] items-center justify-center gap-2 rounded-[10px] bg-primary px-6 text-base font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-45"
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}
            {sending ? "Enviando…" : "Enviar e ver minha conclusão"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Conclusão ───────────────────────────────────────────────────── */

function gradPhase(g: Graduation) {
  const n = daysFromToday(dateOnly(g.date));
  return n > 0 ? "antes" : n === 0 ? "hoje" : "passou";
}

/** "19h · Templo principal" (o que houver). */
function gradTime(g: Graduation) {
  return [g.start && `às ${hm(g.start).replace(/h00$/, "h")}`, g.location && (/^https?:/i.test(g.location) ? "online" : g.location)]
    .filter(Boolean)
    .join(" · ");
}

function gradWhen(g: Graduation) {
  const d = dateOnly(g.date);
  const day = `${WEEK_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
  const t = gradTime(g);
  return t ? `${day}, ${t}` : day;
}

function addToCalendar(g: Graduation) {
  downloadIcs({ uid: `ev-${g.id}`, title: g.title || "Formatura", date: g.date, start: g.start, location: g.location, description: g.description });
}

function GraduationCard({ g, name }: { g: Graduation; name: string }) {
  const d = dateOnly(g.date);
  const phase = gradPhase(g);
  const n = daysFromToday(d);
  const tips = (g.description || "")
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const list = tips.length ? tips : ["Vá bonito. É o seu dia, e ele vai ficar nas fotos.", "Leve quem caminhou com você. Família e amigos são bem-vindos."];

  if (phase === "hoje") {
    return (
      <section aria-label="Formatura hoje" className="flex flex-col gap-4 rounded-xl bg-sidebar px-6 py-7 text-[#E9E4D8] sm:px-[34px] sm:py-[30px]">
        <span className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.12em] text-[#D9B26A]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-gold" />
          Formatura · {WEEK_LONG[d.getDay()].toLowerCase()}, {d.getDate()} de {MONTHS[d.getMonth()]}
        </span>
        <span className="text-[40px] font-light leading-none tracking-[-0.03em] text-white sm:text-[54px]">É hoje, {name}.</span>
        {gradTime(g) && <span className="text-lg leading-normal text-white">{gradTime(g).replace(/^./, (c) => c.toUpperCase())}.</span>}
        <span className="max-w-[560px] text-[15px] leading-[1.55] text-[#B9C0CE]">
          {tips[0] || "Vá bonito, leve quem você ama e aproveite cada minuto."} Você chegou até aqui.
        </span>
      </section>
    );
  }
  if (phase === "passou") return null;
  return (
    <section aria-label="Formatura" className="grid grid-cols-[84px_minmax(0,1fr)] overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-[112px_minmax(0,1fr)]">
      <div className="flex flex-col items-center justify-center gap-0.5 border-r border-border bg-[#F1EEE7] py-5">
        <span className="font-mono text-[11px] tracking-[0.12em] text-muted-foreground">{WEEK[d.getDay()]}</span>
        <span className="text-[40px] font-light leading-none tracking-[-0.03em] sm:text-5xl">{d.getDate()}</span>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">{MONTHS[d.getMonth()].slice(0, 3)}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-3.5 px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-col gap-1.5">
          <span className="font-mono text-[11.5px] uppercase tracking-[0.1em] text-gold-ink">
            Formatura · {n === 1 ? "amanhã" : `faltam ${n} dias`}
          </span>
          <span className="text-lg font-semibold tracking-[-0.01em] sm:text-[22px]">{gradWhen(g)}</span>
        </div>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[15px] leading-normal text-ink-2">
          {list.map((t) => (
            <li key={t} className="flex gap-2.5">
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
              {t}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => addToCalendar(g)}
          className="flex items-center gap-2 self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <CalendarPlus className="h-4 w-4" />
          Adicionar à minha agenda
        </button>
      </div>
    </section>
  );
}

function Conclusion({ data }: { data: CourseEnd }) {
  const { profile } = useAuth();
  const { cohort, stats, graduation } = data;
  const name = firstName(profile?.full_name);
  const [downloading, setDownloading] = useState(false);
  const phase = graduation ? gradPhase(graduation) : null;

  const pct = (label: string, v: number, min = MIN_PCT) => {
    const r = Math.round(v);
    const ok = v >= min;
    return { label, value: `${r}%`, bar: r, ok, min, note: ok ? "acima do mínimo" : "abaixo do mínimo" };
  };
  const cells = [
    pct("Presença", stats.attendance),
    ...(stats.specialTotal ? [pct("Aulas especiais", stats.special, MIN_SPECIAL)] : []),
    pct("Questionários", stats.quizzes),
    pct("Leituras", stats.readings),
  ];

  const counts = [data.modules && `${data.modules} ${data.modules === 1 ? "módulo" : "módulos"}`, data.lessons && `${data.lessons} aulas`].filter(Boolean);

  async function download() {
    if (!data.certificateIssuedAt) return;
    setDownloading(true);
    try {
      const full = profile?.full_name || "";
      const doc = await generateCertificatePdf({ fullName: full }, cohort, data.certificateIssuedAt);
      doc.save(`Certificado - ${full} - Formação Teológica.pdf`);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="grid flex-grow grid-cols-1 items-start gap-10 px-5 pb-[72px] pt-10 sm:px-16 sm:pt-16 xl:grid-cols-[minmax(0,1fr)_520px] xl:gap-16">
      <section className="flex min-w-0 flex-col gap-8">
        <div className="flex flex-col gap-3.5">
          <span className="font-mono text-xs uppercase tracking-[0.1em] text-gold-ink">
            {cohort.name} · {br(cohort.start_date)} a {br(cohort.end_date)}
          </span>
          <h1 className="m-0 text-[48px] font-light leading-none tracking-[-0.03em] sm:text-[76px]">
            Parabéns,
            <br />
            {name}.
          </h1>
          <p className="m-0 max-w-[560px] text-[17px] leading-[1.55] text-ink-2 sm:text-[19px]">
            Você concluiu a Formação Teológica.
            {counts.length ? ` Foram ${counts.join(", ")} e muitas leituras até aqui.` : ""}
          </p>
        </div>

        {graduation && <GraduationCard g={graduation} name={name} />}

        <div className="flex flex-col gap-2">
          <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border", cells.length > 3 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
            {cells.map((c) => (
              <div key={c.label} className="flex flex-col gap-3 bg-card px-5 pb-6 pt-[22px]">
                <span className="text-[13.5px] font-semibold text-ink-2">{c.label}</span>
                <span className={cn("text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums", cells.length > 3 ? "sm:text-[30px]" : "sm:text-[40px]")}>{c.value}</span>
                <div className="relative h-1.5 rounded-[3px] bg-[#ECE9E1]">
                  <div className={cn("h-1.5 rounded-[3px]", c.ok ? "bg-primary" : "bg-destructive-mid")} style={{ width: `${Math.min(100, c.bar)}%` }} />
                  <span title={`Mínimo de ${c.min}%`} className="absolute -top-1 h-3.5 w-0.5 bg-foreground" style={{ left: `${c.min}%` }} />
                </div>
                <span className={cn("font-mono text-[11.5px]", c.ok ? "text-primary" : "text-destructive")}>{c.note}</span>
              </div>
            ))}
            <div className={cn("flex flex-col gap-3 bg-card px-5 pb-6 pt-[22px]", cells.length > 3 && "col-span-2 sm:col-span-1")}>
              <span className="text-[13.5px] font-semibold text-ink-2">TCC</span>
              <span className={cn("text-[34px] font-medium leading-none tracking-[-0.03em]", cells.length > 3 ? "sm:text-[30px]" : "sm:text-[40px]")}>✓</span>
              <span className="mt-auto font-mono text-[11.5px] text-primary">
                {stats.tccApprovedAt ? `aprovado em ${ddmm(new Date(stats.tccApprovedAt))}` : "aprovado"}
              </span>
            </div>
          </div>
          <span className="font-mono text-[11.5px] text-muted-foreground">{stats.specialTotal ? "O traço marca o mínimo: 75%, ou 20% nas aulas especiais." : "O traço marca o mínimo de 75%."}</span>
        </div>

        <Blessing className="hidden xl:flex" />
      </section>

      <aside className="flex min-w-0 flex-col gap-5">
        {data.certificateIssuedAt ? (
          <div className="flex flex-col gap-4">
            <CertificatePreview student={{ fullName: profile?.full_name || "" }} cohort={cohort} issuedAt={data.certificateIssuedAt} shadow={false} />
            <button
              type="button"
              onClick={() => void download()}
              disabled={downloading}
              className="flex h-[52px] items-center justify-center gap-2.5 rounded-[10px] bg-primary text-base font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-70"
            >
              {downloading ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Download className="h-[18px] w-[18px]" />}
              Baixar certificado (PDF)
            </button>
            <span className="text-[13.5px] leading-[1.55] text-ink-3">
              {phase === "passou"
                ? "A versão impressa foi entregue na formatura. Esta é a mesma, em PDF, para guardar e compartilhar."
                : phase
                  ? "A versão impressa é entregue na formatura. Esta é a mesma, em PDF, para guardar e compartilhar."
                  : "Esta é a versão em PDF, para guardar e compartilhar."}
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl border border-dashed border-[#D2CCBE] p-7">
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Certificado</span>
            <span className="text-lg font-semibold">Em preparação pela coordenação</span>
            <span className="text-[14.5px] leading-[1.55] text-ink-3">Quando ele estiver pronto, você baixa por aqui.</span>
          </div>
        )}
      </aside>
      <Blessing className="xl:hidden" />
    </div>
  );
}

/** No celular vem depois do certificado; no computador, embaixo dos números. */
function Blessing({ className }: { className: string }) {
  return (
        <figure className={cn("m-0 flex-col gap-2.5 border-t border-border pt-7", className)}>
      <blockquote className="m-0 text-[21px] font-light leading-[1.45] tracking-[-0.01em] sm:text-[26px]">
        “Que o conhecimento adquirido aqui floresça em cada área da sua vida, do seu ministério e da sua comunidade.”
      </blockquote>
      <figcaption className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">Coordenação da Formação Teológica</figcaption>
    </figure>
  );
}
