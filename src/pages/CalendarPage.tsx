import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { PageBody } from "@/components/layout/PageHeader";
import { getLocalToday } from "@/lib/cohortDateUtils";
import { downloadIcs } from "@/lib/ics";
import { cleanQuizTitle } from "@/hooks/useQuestionarios";
import { hm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

/**
 * Calendário da turma: aulas e eventos (calendar_events) + prazos lidos das
 * tabelas de origem (questionários, leituras e TCC), sem copiar nada.
 */

type Kind = "aula" | "especial" | "sincrona" | "evento" | "prazo";
type Item = {
  key: string;
  date: string; // aaaa-mm-dd
  time: string | null; // HH:MM
  end?: string | null;
  kind: Kind;
  title: string;
  meta: string;
  link?: string;
  linkText?: string;
  status?: "done" | "missed" | "open" | "later";
  location?: string | null;
  description?: string | null;
};

const KINDS: Record<Kind, { label: string; dot: string; chip: string }> = {
  aula: { label: "Aulas", dot: "bg-primary", chip: "border-primary bg-primary text-white" },
  especial: { label: "Aulas especiais", dot: "bg-gold", chip: "border-[#E8D5AE] bg-[#F7EEDC] text-[#6B4E17]" },
  sincrona: { label: "Aulas síncronas", dot: "bg-[#4F6FA8]", chip: "border-[#C9D6EE] bg-[#EAF0FA] text-[#2C4A80]" },
  evento: { label: "Eventos", dot: "bg-[#5E7C6B]", chip: "border-[#CADBD0] bg-[#E9EFEB] text-[#3C5646]" },
  prazo: { label: "Prazos", dot: "bg-destructive-mid", chip: "border-[#E6C2B2] bg-card text-destructive" },
};
const BAR: Record<Kind, string> = {
  aula: "bg-primary",
  especial: "bg-gold",
  sincrona: "bg-[#4F6FA8]",
  evento: "bg-[#5E7C6B]",
  prazo: "bg-destructive-mid",
};
const STATUS_TEXT = { done: "✓ feito", missed: "perdido", open: "aberto", later: "ainda não liberado" } as const;
const ORDER: Record<Kind, number> = { prazo: 0, especial: 1, sincrona: 2, aula: 3, evento: 4 };

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MES3 = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const localDate = (iso: string) => keyOf(new Date(iso));
/** Hora local; meia-noite vira "sem horário" (prazos cadastrados só com a data). */
const localTime = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() === 0 && d.getMinutes() === 0 ? null : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const EVENT_LABEL: Record<string, string> = { evento: "Evento", formatura: "Formatura", prova: "Prova" };

function useCalendarItems() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!user) return;
    const c = selectedCohort;
    const inCohort = (d: string | null | undefined) => !c || (!!d && d >= c.start_date && d <= c.end_date);
    void (async () => {
      const nowIso = new Date().toISOString();
      const [evRes, lesRes, quizRes, respRes, readRes, tccRes, subRes] = await Promise.all([
        supabase.from("calendar_events").select("id, title, description, event_date, event_type, start_time, location, cohort_id, lesson_id"),
        supabase.from("lessons").select("id, title, scheduled_date, start_time, end_time, event_type, required_reading, professor_name"),
        supabase.from("quizzes").select("id, title, lesson_id, available_from, available_until, lessons(scheduled_date)"),
        supabase.from("quiz_responses").select("quiz_id").eq("user_id", user.id),
        supabase.from("reading_confirmations").select("lesson_id").eq("user_id", user.id),
        c ? supabase.from("tcc_settings").select("accept_from, deadline").eq("cohort_id", c.id).maybeSingle() : Promise.resolve({ data: null }),
        c ? supabase.from("tcc_submissions").select("status").eq("user_id", user.id).eq("cohort_id", c.id).maybeSingle() : Promise.resolve({ data: null }),
      ]);

      const out: Item[] = [];
      const lessons = (lesRes.data || []).filter((l) => inCohort(l.scheduled_date));

      // Aulas (com horário e professor da própria aula)
      for (const l of lessons) {
        const kind: Kind = l.event_type === "aula_especial" ? "especial" : l.event_type === "aula_sincrona" ? "sincrona" : "aula";
        out.push({
          key: `l:${l.id}`,
          date: l.scheduled_date!,
          time: l.start_time?.slice(0, 5) ?? null,
          end: l.end_time?.slice(0, 5) ?? null,
          kind,
          title: l.title,
          meta: [kind === "aula" ? "Aula" : kind === "especial" ? "Aula especial" : "Aula síncrona", l.professor_name].filter(Boolean).join(" · "),
          link: `/dashboard/aulas?aula=${l.id}`,
          linkText: "Abrir aula",
        });
      }

      // Eventos avulsos (os de aula já entraram acima)
      for (const e of evRes.data || []) {
        if (e.lesson_id) continue; // aulas já entraram acima, com horário e professor
        const mine = c && e.cohort_id === c.id;
        if (e.cohort_id && !mine) continue;
        if (!mine && !inCohort(e.event_date)) continue;
        const kind: Kind = e.event_type === "aula_especial" ? "especial" : e.event_type === "aula_sincrona" ? "sincrona" : "evento";
        out.push({
          key: `e:${e.id}`,
          date: e.event_date,
          time: e.start_time?.slice(0, 5) ?? null,
          kind,
          title: e.title,
          meta: [EVENT_LABEL[e.event_type] || (kind === "sincrona" ? "Aula síncrona" : kind === "especial" ? "Aula especial" : "Evento"), e.location].filter(Boolean).join(" · "),
          location: e.location,
          description: e.description,
        });
      }

      // Prazos de questionário
      const answered = new Set((respRes.data || []).map((r) => r.quiz_id));
      for (const q of (quizRes.data || []) as unknown as {
        id: string;
        title: string;
        available_from: string | null;
        available_until: string | null;
        lessons: { scheduled_date: string | null } | null;
      }[]) {
        if (!q.available_until) continue;
        const ref = q.lessons?.scheduled_date || (q.available_from || q.available_until).slice(0, 10);
        if (!inCohort(ref)) continue;
        const status = answered.has(q.id)
          ? "done"
          : q.available_until < nowIso
            ? "missed"
            : q.available_from && q.available_from > nowIso
              ? "later"
              : "open";
        out.push({
          key: `q:${q.id}`,
          date: localDate(q.available_until),
          time: localTime(q.available_until),
          kind: "prazo",
          title: `Questionário: ${cleanQuizTitle(q.title)}`,
          meta: "Prazo · questionário",
          status,
          link: `/dashboard/questionarios?quiz=${q.id}`,
          linkText: "Abrir questionário",
        });
      }

      // Prazos de leitura: só os que ainda vão vencer (o histórico fica na tela Leitura)
      const confirmed = new Set((readRes.data || []).map((r) => r.lesson_id));
      const now = new Date();
      const upcoming = lessons
        .filter((l) => l.required_reading && new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`) > now)
        .sort((a, b) => (a.scheduled_date! < b.scheduled_date! ? -1 : 1));
      upcoming.forEach((l, i) => {
        out.push({
          key: `r:${l.id}`,
          date: l.scheduled_date!,
          time: l.start_time?.slice(0, 5) ?? null,
          kind: "prazo",
          title: `Leitura: ${l.required_reading}`,
          meta: "Prazo · confirmar leitura",
          status: confirmed.has(l.id) ? "done" : i === 0 ? "open" : "later",
          link: `/dashboard/leitura?leitura=${l.id}`,
          linkText: "Abrir leitura",
        });
      });

      // TCC
      const t = tccRes.data as { accept_from: string | null; deadline: string | null } | null;
      if (t?.deadline && c) {
        const sub = subRes.data as { status: string } | null;
        if (t.accept_from && new Date(t.accept_from) > now) {
          out.push({ key: "tcc:abre", date: localDate(t.accept_from), time: localTime(t.accept_from), kind: "prazo", title: "Envio do TCC abre", meta: "Prazo · TCC", link: "/dashboard/tcc", linkText: "Ver TCC" });
        }
        out.push({
          key: "tcc:fecha",
          date: localDate(t.deadline),
          time: localTime(t.deadline),
          kind: "prazo",
          title: "Envio do TCC encerra",
          meta: "Prazo · TCC",
          status: sub ? "done" : new Date(t.deadline) < now ? "missed" : t.accept_from && new Date(t.accept_from) > now ? "later" : "open",
          link: "/dashboard/tcc",
          linkText: "Ver TCC",
        });
      }

      out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : (a.time || "") !== (b.time || "") ? ((a.time || "") < (b.time || "") ? -1 : 1) : ORDER[a.kind] - ORDER[b.kind]));
      setItems(out);
    })();
  }, [user, selectedCohort]);

  return items;
}

/* ── Um compromisso (painel do dia e lista) ───────────────────────── */

function DayItem({ it }: { it: Item }) {
  return (
    <div className="flex gap-3">
      <span className={cn("w-1 shrink-0 rounded-sm", BAR[it.kind])} />
      <div className="flex min-w-0 flex-grow flex-col gap-1 py-0.5">
        {it.time && <span className="font-mono text-xs text-ink-3">{it.end ? `${hm(it.time)}–${hm(it.end)}` : hm(it.time)}</span>}
        <span className="text-[15px] font-semibold leading-[1.35]">{it.title}</span>
        <span className="text-[13px] text-ink-3">{it.meta}</span>
        {it.status && <span className="font-mono text-[11.5px] text-gold-ink">{STATUS_TEXT[it.status]}</span>}
        {it.description && <span className="text-[13px] leading-normal text-ink-3">{it.description}</span>}
        {it.link ? (
          <Link to={it.link} className="pt-0.5 text-[13.5px] font-medium text-primary hover:text-gold-dark">
            {it.linkText} →
          </Link>
        ) : (
          it.kind === "evento" && (
            <button
              type="button"
              onClick={() =>
                downloadIcs({ uid: it.key, title: it.title, date: it.date, start: it.time, location: it.location, description: it.description })
              }
              className="flex items-center gap-1.5 self-start pt-0.5 text-[13.5px] font-medium text-primary hover:text-gold-dark"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Adicionar à minha agenda
            </button>
          )
        )}
      </div>
    </div>
  );
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function CalendarPage() {
  const { selectedCohort } = useCohort();
  const all = useCalendarItems();
  const today = getLocalToday();
  const [view, setView] = useState<"mes" | "lista">(() => (window.matchMedia?.("(max-width: 767px)").matches ? "lista" : "mes"));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const [on, setOn] = useState<Record<Kind, boolean>>({ aula: true, especial: true, sincrona: true, evento: true, prazo: true });
  const [showPast, setShowPast] = useState(false);

  const items = useMemo(() => (all || []).filter((i) => on[i.kind]), [all, on]);
  const present = useMemo(() => new Set((all || []).map((i) => i.kind)), [all]);

  // Limites de navegação: do início da turma até o último compromisso.
  const minMonth = (selectedCohort?.start_date || all?.[0]?.date || today).slice(0, 7);
  const maxMonth = [selectedCohort?.end_date, all?.[all.length - 1]?.date].filter(Boolean).sort().pop()?.slice(0, 7) || today.slice(0, 7);

  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const nWeeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7);
  const weeks: Date[][] = [];
  const cur = new Date(y, m - 1, 1 - first.getDay());
  for (let w = 0; w < nWeeks; w++) {
    const row: Date[] = [];
    for (let d = 0; d < 7; d++) {
      row.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    weeks.push(row);
  }
  const byDay = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of items) map.set(i.date, [...(map.get(i.date) || []), i]);
    return map;
  }, [items]);

  const shift = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    if (k >= minMonth && k <= maxMonth) setMonth(k);
  };

  const ahead = (k: Kind) => (all || []).filter((i) => i.kind === k && i.date >= today).length;
  const summary = all
    ? [
        ahead("aula") && `${ahead("aula")} ${ahead("aula") === 1 ? "aula" : "aulas"}`,
        ahead("especial") + ahead("sincrona") && `${ahead("especial") + ahead("sincrona")} ${ahead("especial") + ahead("sincrona") === 1 ? "aula especial ou síncrona" : "aulas especiais e síncronas"}`,
        ahead("evento") && `${ahead("evento")} ${ahead("evento") === 1 ? "evento" : "eventos"}`,
      ]
        .filter(Boolean)
        .join(", ")
    : "";

  // Lista agrupada
  const weekEnd = (s: string) => {
    const d = parse(s);
    d.setDate(d.getDate() + (6 - d.getDay()));
    return keyOf(d);
  };
  const thisWeekEnd = weekEnd(today);
  const nextWeekEnd = (() => {
    const d = parse(thisWeekEnd);
    d.setDate(d.getDate() + 7);
    return keyOf(d);
  })();
  const groups: { name: string; rows: Item[] }[] = [];
  for (const i of items) {
    if (!showPast && i.date < today) continue;
    const name =
      i.date < today
        ? "Já passou"
        : i.date <= thisWeekEnd
          ? "Esta semana"
          : i.date <= nextWeekEnd
            ? "Próxima semana"
            : `${cap(MESES[parse(i.date).getMonth()])} ${parse(i.date).getFullYear()}`;
    const last = groups[groups.length - 1];
    if (!last || last.name !== name) groups.push({ name, rows: [i] });
    else last.rows.push(i);
  }

  const sd = parse(sel);
  const dayItems = byDay.get(sel) || [];

  return (
    <PageBody>
      <section className="flex flex-col gap-2.5">
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
          {selectedCohort
            ? `${selectedCohort.name} · ${MESES[parse(selectedCohort.start_date).getMonth()]} de ${parse(selectedCohort.start_date).getFullYear()} a ${MESES[parse(selectedCohort.end_date).getMonth()]} de ${parse(selectedCohort.end_date).getFullYear()}`
            : "Calendário da turma"}
        </span>
        <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">Calendário</h1>
        {summary && <span className="text-sm text-ink-3">Pela frente: {summary}.</span>}
      </section>

      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <div role="group" aria-label="Modo de visualização" className="flex rounded-[10px] border border-input bg-card p-[3px]">
            {(
              [
                ["mes", "Mês"],
                ["lista", "Lista"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn("h-9 rounded-[7px] px-4 text-sm font-medium transition-colors", view === v ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
              >
                {label}
              </button>
            ))}
          </div>
          {view === "mes" ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shift(-1)}
                disabled={month <= minMonth}
                aria-label="Mês anterior"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-input bg-card text-ink-2 transition-colors hover:bg-secondary disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[150px] text-center text-xl font-medium tracking-[-0.02em] sm:min-w-[170px] sm:text-2xl">
                {cap(MESES[m - 1])} {y}
              </span>
              <button
                type="button"
                onClick={() => shift(1)}
                disabled={month >= maxMonth}
                aria-label="Próximo mês"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-input bg-card text-ink-2 transition-colors hover:bg-secondary disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMonth(today.slice(0, 7));
                  setSel(today);
                }}
                className="ml-1 h-10 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
              >
                Hoje
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowPast((s) => !s)}
              className="h-10 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
            >
              {showPast ? "Esconder o que já passou" : "Mostrar o que já passou"}
            </button>
          )}
        </div>
        <div role="group" aria-label="Mostrar tipos" className="flex flex-wrap gap-1.5 xl:justify-end">
          {(Object.keys(KINDS) as Kind[])
            .filter((k) => present.has(k) || k === "aula")
            .map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={on[k]}
                onClick={() => setOn((o) => ({ ...o, [k]: !o[k] }))}
                className={cn(
                  "flex h-[34px] items-center gap-2 rounded-full px-3 text-[13px] transition-colors",
                  on[k] ? "border border-[#C9C3B5] bg-card text-foreground" : "border border-dashed border-[#D2CCBE] bg-transparent text-ink-faint",
                )}
              >
                <span className={cn("h-2 w-2 rounded-[2px]", KINDS[k].dot, !on[k] && "opacity-35")} />
                {KINDS[k].label}
              </button>
            ))}
        </div>
      </div>

      {!all && <div className="h-[560px] animate-pulse rounded-xl border border-border bg-card" aria-busy="true" aria-label="Carregando o calendário" />}

      {all && view === "mes" && (
        <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-px overflow-hidden rounded-xl border border-border bg-border">
            <div className="grid grid-cols-7 gap-px">
              {DIAS.map((d) => (
                <span key={d} className="bg-[#FBFAF7] px-2 py-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground sm:px-3">
                  {d.slice(0, 3)}
                </span>
              ))}
            </div>
            {weeks.map((row, wi) => (
              <div key={wi} className="grid grid-cols-7 gap-px">
                {row.map((d) => {
                  const k = keyOf(d);
                  const inM = d.getMonth() === m - 1;
                  const its = byDay.get(k) || [];
                  const isSel = k === sel;
                  const isToday = k === today;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSel(k)}
                      aria-label={`${d.getDate()} de ${MESES[d.getMonth()]}${its.length ? `, ${its.length} ${its.length === 1 ? "compromisso" : "compromissos"}` : ""}`}
                      aria-pressed={isSel}
                      className={cn(
                        "flex min-h-[64px] flex-col items-stretch gap-1 p-1.5 text-left transition-colors sm:min-h-[124px] sm:p-2",
                        isSel ? "bg-secondary shadow-[inset_0_0_0_2px_hsl(var(--primary))]" : inM ? "bg-card hover:bg-subtle" : "bg-[#FAF8F4]",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-[26px] min-w-[26px] items-center justify-center self-start rounded-full px-1.5 text-[13px] tabular-nums",
                          isToday ? "bg-gold font-semibold text-sidebar" : inM ? "text-foreground" : "text-[#B0B5BF]",
                        )}
                      >
                        {d.getDate()}
                      </span>
                      {/* celular: só pontinhos; desktop: etiquetas */}
                      <span className="flex flex-wrap gap-1 px-1 sm:hidden">
                        {its.slice(0, 4).map((i) => (
                          <span key={i.key} className={cn("h-1.5 w-1.5 rounded-full", BAR[i.kind], k < today && "opacity-50")} />
                        ))}
                      </span>
                      {its.slice(0, 3).map((i) => (
                        <span
                          key={i.key}
                          className={cn(
                            "hidden truncate rounded border px-1.5 py-[3px] text-[11.5px] leading-[1.3] sm:block",
                            KINDS[i.kind].chip,
                            k < today && "opacity-60",
                          )}
                        >
                          {i.kind === "prazo" ? "◷ " : ""}
                          {i.title}
                        </span>
                      ))}
                      {its.length > 3 && <span className="hidden pl-1 font-mono text-[10.5px] text-muted-foreground sm:block">+{its.length - 3} mais</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <aside aria-label="Compromissos do dia" className="flex flex-col gap-4 rounded-xl border border-border bg-card px-[22px] pb-6 pt-[22px] lg:sticky lg:top-6">
            <div className="flex flex-col gap-1">
              {sel === today && <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Hoje</span>}
              <h2 className="m-0 text-[24px] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[26px]">
                {DIAS[sd.getDay()]}, {sd.getDate()} de {MESES[sd.getMonth()]}
              </h2>
            </div>
            {dayItems.map((it) => (
              <DayItem key={it.key} it={it} />
            ))}
            {dayItems.length === 0 && <p className="m-0 text-sm text-ink-3">Nada marcado para este dia.</p>}
          </aside>
        </section>
      )}

      {all && view === "lista" && (
        <section className="flex max-w-[880px] flex-col gap-5">
          {groups.map((g) => (
            <div key={g.name} className="flex flex-col gap-2">
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">{g.name}</span>
              <div className="rounded-xl border border-border bg-card px-4 sm:px-5">
                {g.rows.map((it, i) => {
                  const d = parse(it.date);
                  const body = (
                    <>
                      <div className={cn("flex w-12 shrink-0 flex-col items-center rounded-lg border py-1", it.date === today ? "border-gold bg-gold-tint" : "border-border")}>
                        <span className="font-mono text-[10px] tracking-[0.08em] text-gold-ink">{MES3[d.getMonth()]}</span>
                        <span className="text-xl font-medium leading-[1.1] tracking-[-0.02em]">{pad(d.getDate())}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{DIAS[d.getDay()].slice(0, 3)}</span>
                      </div>
                      <span className={cn("h-10 w-1 shrink-0 rounded-sm", BAR[it.kind])} />
                      <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
                        <span className="text-[15px] font-semibold leading-snug">{it.title}</span>
                        <span className="text-[13px] text-ink-3">{[it.time && hm(it.time), it.meta].filter(Boolean).join(" · ")}</span>
                        {it.status && <span className="font-mono text-[11.5px] text-gold-ink sm:hidden">{STATUS_TEXT[it.status]}</span>}
                      </span>
                      {it.status && <span className="hidden shrink-0 font-mono text-[11.5px] text-gold-ink sm:inline">{STATUS_TEXT[it.status]}</span>}
                    </>
                  );
                  const cls = cn("flex items-center gap-3.5 py-3.5 sm:gap-4", i > 0 && "border-t border-line-soft", it.date < today && "opacity-60");
                  return it.link ? (
                    <Link key={it.key} to={it.link} className={cn(cls, "-mx-2 rounded-lg px-2 text-foreground transition-colors hover:bg-subtle")}>
                      {body}
                    </Link>
                  ) : (
                    <div key={it.key} className={cls}>
                      {body}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {groups.length === 0 && <p className="m-0 text-sm text-ink-3">Nenhum compromisso com os filtros escolhidos.</p>}
        </section>
      )}
    </PageBody>
  );
}
