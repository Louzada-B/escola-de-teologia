import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, Bell, Check, ChevronDown, Copy, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import SidePanel from "@/components/layout/SidePanel";
import { clock, dateOnly, ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/fetchAll";

/**
 * Gestão · Questionários. Lista à esquerda; à direita a configuração, as perguntas
 * (rascunho com Salvar/Descartar) e quem respondeu. Os gráficos ficam em Análises.
 * Formato das perguntas igual ao que o banco corrige (submit_quiz):
 *   objetiva: options string[] + correct_option
 *   verdadeiro_falso: options string[] + expected_text JSON {"0":"verdadeiro"}
 *   ligar_colunas: options {left,right}[]
 *   dissertativa: expected_text (resposta esperada, só para o gabarito)
 */

type QType = "objetiva" | "verdadeiro_falso" | "ligar_colunas" | "dissertativa";
type Quiz = {
  id: string;
  title: string;
  lesson_id: string | null;
  available_from: string | null;
  available_until: string | null;
  counts_for_completion: boolean;
  created_at: string;
};
type Lesson = { id: string; title: string; scheduled_date: string | null; end_time: string | null; module_id: string; modules: { title: string; order_index: number } | null };
type QRow = {
  id: string;
  quiz_id: string;
  question: string;
  question_type: string | null;
  options: Json;
  correct_option: number | null;
  expected_text: string | null;
  complement: string | null;
  order_index: number;
};
type QDraft = {
  key: string;
  id?: string;
  type: QType;
  text: string;
  complement: string;
  options: string[];
  correct: number;
  phrases: { text: string; v: boolean }[];
  pairs: { left: string; right: string }[];
  expected: string;
};
type Meta = { title: string; lesson_id: string; from: string; until: string; counts: boolean };
type Resp = { quiz_id: string; user_id: string; score: number | null; submitted_at: string; answers: Json };

const NEW = "novo";
const TYPES: [QType, string][] = [
  ["objetiva", "Objetiva"],
  ["verdadeiro_falso", "V ou F"],
  ["ligar_colunas", "Ligar colunas"],
  ["dissertativa", "Dissertativa"],
];
const TYPE_LABEL: Record<QType, string> = { objetiva: "Objetiva", verdadeiro_falso: "Verdadeiro ou falso", ligar_colunas: "Ligar colunas", dissertativa: "Dissertativa" };
const LETTERS = "ABCDEFGHIJ";

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const shortWhen = (iso: string) => {
  const d = new Date(iso);
  return `${ddmm(d)} ${clock(d)}`;
};
const cleanTitle = (t: string) => t.replace(/^Questionário:\s*/i, "");
let keySeq = 0;
const nk = () => `k${++keySeq}`;

function blankQuestion(type: QType = "objetiva"): QDraft {
  return { key: nk(), type, text: "", complement: "", options: ["", "", "", ""], correct: 0, phrases: [{ text: "", v: true }], pairs: [{ left: "", right: "" }, { left: "", right: "" }], expected: "" };
}

function toDraftQ(r: QRow): QDraft {
  const d = blankQuestion((r.question_type as QType) || "objetiva");
  d.id = r.id;
  d.key = r.id;
  d.text = r.question;
  d.complement = r.complement ?? "";
  const opts = Array.isArray(r.options) ? r.options : [];
  if (d.type === "objetiva") {
    d.options = (opts as string[]).map(String);
    while (d.options.length < 2) d.options.push("");
    d.correct = r.correct_option ?? 0;
  } else if (d.type === "verdadeiro_falso") {
    let ans: Record<string, string> = {};
    try {
      ans = r.expected_text ? JSON.parse(r.expected_text) : {};
    } catch {
      ans = {};
    }
    d.phrases = (opts as string[]).map((t, i) => ({ text: String(t), v: ans[String(i)] !== "falso" }));
    if (!d.phrases.length) d.phrases = [{ text: "", v: true }];
  } else if (d.type === "ligar_colunas") {
    d.pairs = (opts as { left: string; right: string }[]).map((p) => ({ left: p.left ?? "", right: p.right ?? "" }));
    if (!d.pairs.length) d.pairs = [{ left: "", right: "" }];
  } else {
    d.expected = r.expected_text ?? "";
  }
  return d;
}

function toRow(q: QDraft, order: number) {
  const base = { question: q.text.trim(), question_type: q.type, order_index: order, complement: q.complement.trim() || null };
  if (q.type === "objetiva") {
    const kept = q.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
    const correct = Math.max(0, kept.findIndex((x) => x.i === q.correct));
    return { ...base, options: kept.map((x) => x.o) as Json, correct_option: correct, expected_text: null };
  }
  if (q.type === "verdadeiro_falso") {
    const kept = q.phrases.filter((p) => p.text.trim());
    const ans: Record<string, string> = {};
    kept.forEach((p, i) => (ans[String(i)] = p.v ? "verdadeiro" : "falso"));
    return { ...base, options: kept.map((p) => p.text.trim()) as Json, correct_option: null, expected_text: JSON.stringify(ans) };
  }
  if (q.type === "ligar_colunas") {
    const kept = q.pairs.filter((p) => p.left.trim() && p.right.trim()).map((p) => ({ left: p.left.trim(), right: p.right.trim() }));
    return { ...base, options: kept as Json, correct_option: null, expected_text: null };
  }
  return { ...base, options: [] as Json, correct_option: null, expected_text: q.expected.trim() || null };
}

function problemOf(q: QDraft): string | null {
  if (!q.text.trim()) return "falta o enunciado";
  if (q.type === "objetiva") {
    const filled = q.options.filter((o) => o.trim()).length;
    if (filled < 2) return "precisa de pelo menos 2 alternativas";
    if (!q.options[q.correct]?.trim()) return "marque a alternativa correta";
  }
  if (q.type === "verdadeiro_falso" && !q.phrases.some((p) => p.text.trim())) return "precisa de pelo menos 1 afirmação";
  if (q.type === "ligar_colunas" && q.pairs.filter((p) => p.left.trim() && p.right.trim()).length < 2) return "precisa de pelo menos 2 pares";
  return null;
}

function summary(q: QDraft) {
  if (q.type === "objetiva") return `${q.options.filter((o) => o.trim()).length} alternativas · correta ${LETTERS[q.correct] ?? "—"}`;
  if (q.type === "verdadeiro_falso") return `${q.phrases.filter((p) => p.text.trim()).length} afirmações`;
  if (q.type === "ligar_colunas") return `${q.pairs.filter((p) => p.left.trim() && p.right.trim()).length} pares`;
  return q.expected.trim() ? "com resposta esperada" : "sem resposta esperada";
}

function status(q: Quiz, nQuestions: number, now = new Date()) {
  if (nQuestions === 0) return { label: "Sem perguntas", cls: "bg-[#F6E5DD] text-[#8A3517]" };
  if (q.available_from && new Date(q.available_from) > now) return { label: "Agendado", cls: "bg-[#F1EEE7] text-ink-2" };
  if (!q.available_until || new Date(q.available_until) > now) return { label: "Aberto", cls: "bg-[#E6EAF2] text-primary" };
  return { label: "Encerrado", cls: "bg-[#F1EEE7] text-muted-foreground" };
}

/** Resposta do aluno em texto, por tipo (para a gaveta de respostas). */
function answerText(q: QRow, a: Json | undefined): { mine: string; right: string; ok: boolean | null }[] {
  const t = (q.question_type as QType) || "objetiva";
  const opts = Array.isArray(q.options) ? q.options : [];
  if (t === "objetiva") {
    const i = a == null || a === "" ? null : Number(a);
    return [{ mine: i == null ? "Em branco" : `${LETTERS[i]}) ${String(opts[i] ?? "")}`, right: `${LETTERS[q.correct_option ?? 0]}) ${String(opts[q.correct_option ?? 0] ?? "")}`, ok: i == null ? false : i === q.correct_option }];
  }
  if (t === "verdadeiro_falso") {
    let key: Record<string, string> = {};
    try {
      key = q.expected_text ? JSON.parse(q.expected_text) : {};
    } catch {
      key = {};
    }
    const mine = (a && typeof a === "object" ? a : {}) as Record<string, string>;
    return (opts as string[]).map((p, i) => ({
      mine: `${p} → ${mine[String(i)] ? (mine[String(i)] === "verdadeiro" ? "V" : "F") : "em branco"}`,
      right: key[String(i)] === "verdadeiro" ? "V" : "F",
      ok: mine[String(i)] ? mine[String(i)] === key[String(i)] : false,
    }));
  }
  if (t === "ligar_colunas") {
    const mine = (a && typeof a === "object" ? a : {}) as Record<string, string>;
    return (opts as { left: string; right: string }[]).map((p, i) => ({
      mine: `${p.left} → ${mine[String(i)] || "em branco"}`,
      right: p.right,
      ok: mine[String(i)] ? mine[String(i)] === p.right : false,
    }));
  }
  return [{ mine: typeof a === "string" && a.trim() ? a : "Em branco", right: q.expected_text || "", ok: null }];
}

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";
const ghost = "flex h-[38px] items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary disabled:opacity-50";

export default function GestaoQuestionarios() {
  const { user } = useAuth();
  const { selectedCohort, selectedCohortStudentIds } = useCohort();
  const [params, setParams] = useSearchParams();
  const selId = params.get("quiz") ?? (params.get("novo") ? NEW : null);
  const tab = params.get("aba") === "respostas" ? "respostas" : "perguntas";

  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [resps, setResps] = useState<Resp[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [questions, setQuestions] = useState<QRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [qLoading, setQLoading] = useState(false);
  const [meta, setMeta] = useState<Meta>({ title: "", lesson_id: "", from: "", until: "", counts: true });
  const [qs, setQs] = useState<QDraft[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const [reminded, setReminded] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [q, l, c] = await Promise.all([
      supabase.from("quizzes").select("id, title, lesson_id, available_from, available_until, counts_for_completion, created_at").order("available_from", { nullsFirst: false }),
      supabase.from("lessons").select("id, title, scheduled_date, end_time, module_id, modules(title, order_index)").order("scheduled_date"),
      supabase.from("quiz_questions").select("quiz_id"),
    ]);
    setQuizzes((q.data || []) as Quiz[]);
    setLessons((l.data || []) as unknown as Lesson[]);
    const m = new Map<string, number>();
    ((c.data || []) as { quiz_id: string }[]).forEach((r) => m.set(r.quiz_id, (m.get(r.quiz_id) ?? 0) + 1));
    setCounts(m);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const ids = selectedCohortStudentIds;
  useEffect(() => {
    if (!ids.length) {
      setResps([]);
      setNames(new Map());
      return;
    }
    void (async () => {
      const [r, p] = await Promise.all([
        fetchAll(() => supabase.from("quiz_responses").select("quiz_id, user_id, score, submitted_at, answers").in("user_id", ids).order("id")),
        supabase.from("profiles").select("id, full_name, role").in("id", ids),
      ]);
      setResps((r.data || []) as Resp[]);
      setNames(new Map(((p.data || []) as { id: string; full_name: string | null; role: string }[]).filter((x) => x.role === "aluno").map((x) => [x.id, x.full_name || "Sem nome"])));
    })();
  }, [ids]);

  const lessonById = useMemo(() => new Map(lessons.map((l) => [l.id, l])), [lessons]);

  // Questionários da turma (pela data da aula ou da abertura); sem data entram sempre.
  const visible = useMemo(() => {
    const c = selectedCohort;
    const inCohort = (q: Quiz) => {
      if (!c) return true;
      const d = (q.lesson_id && lessonById.get(q.lesson_id)?.scheduled_date) || (q.available_from ? q.available_from.slice(0, 10) : null);
      return !d || (d >= c.start_date && d <= c.end_date);
    };
    return quizzes
      .filter(inCohort)
      .sort((a, b) => {
        const da = (a.lesson_id && lessonById.get(a.lesson_id)?.scheduled_date) || a.available_from || "9";
        const db = (b.lesson_id && lessonById.get(b.lesson_id)?.scheduled_date) || b.available_from || "9";
        return da < db ? -1 : da > db ? 1 : 0;
      });
  }, [quizzes, selectedCohort, lessonById]);

  const isNew = selId === NEW;
  const current = isNew ? null : (visible.find((q) => q.id === selId) ?? (selId ? null : (visible.find((q) => status(q, counts.get(q.id) ?? 0).label === "Aberto") ?? visible.at(-1) ?? null)));

  // Carrega perguntas do questionário aberto e monta o rascunho.
  useEffect(() => {
    setConfirmDelete(false);
    setOpenKey(null);
    if (isNew) {
      const l = lessonById.get(params.get("aula") || "");
      let from = "";
      let until = "";
      if (l?.scheduled_date) {
        from = `${l.scheduled_date}T${(l.end_time || "21:30").slice(0, 5)}`;
        const d = dateOnly(l.scheduled_date);
        d.setDate(d.getDate() + 6);
        until = `${d.toLocaleDateString("en-CA")}T23:59`;
      }
      setMeta({ title: l ? `Questionário: ${l.title}` : "", lesson_id: l?.id ?? "", from, until, counts: true });
      const first = blankQuestion();
      setQs([first]);
      setOpenKey(first.key);
      setQuestions([]);
      return;
    }
    if (!current) return;
    setMeta({
      title: current.title,
      lesson_id: current.lesson_id ?? "",
      from: toLocalInput(current.available_from),
      until: toLocalInput(current.available_until),
      counts: current.counts_for_completion !== false,
    });
    setQLoading(true);
    void supabase
      .from("quiz_questions")
      .select("id, quiz_id, question, question_type, options, correct_option, expected_text, complement, order_index")
      .eq("quiz_id", current.id)
      .order("order_index")
      .then(({ data }) => {
        const rows = (data || []) as QRow[];
        setQuestions(rows);
        setQs(rows.map(toDraftQ));
        setQLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, isNew, lessons.length]);

  const originalMeta: Meta | null = current
    ? {
        title: current.title,
        lesson_id: current.lesson_id ?? "",
        from: toLocalInput(current.available_from),
        until: toLocalInput(current.available_until),
        counts: current.counts_for_completion !== false,
      }
    : null;
  const dirty =
    isNew || (!!originalMeta && (JSON.stringify(meta) !== JSON.stringify(originalMeta) || JSON.stringify(qs.map((q) => toRow(q, 0))) !== JSON.stringify(questions.map((r) => toRow(toDraftQ(r), 0)))));

  function go(next: Record<string, string | null>) {
    const p = new URLSearchParams(params);
    Object.entries(next).forEach(([k, v]) => (v == null ? p.delete(k) : p.set(k, v)));
    setParams(p);
  }
  function pick(id: string) {
    if (dirty && !isNew && !window.confirm("Você tem alterações não salvas. Descartar?")) return;
    if (isNew && meta.title.trim() && !window.confirm("O questionário novo não foi salvo. Descartar?")) return;
    go({ quiz: id, novo: null, aula: null });
  }

  const quizResps = current ? resps.filter((r) => r.quiz_id === current.id && names.has(r.user_id)) : [];
  const studentsN = names.size;
  const missing = current ? [...names.entries()].filter(([id]) => !quizResps.some((r) => r.user_id === id)).sort((a, b) => a[1].localeCompare(b[1], "pt-BR")) : [];
  const problems = qs.map(problemOf);

  async function save() {
    if (!user) return;
    if (!meta.title.trim()) return toast.error("Dê um título ao questionário.");
    if (meta.from && meta.until && meta.until <= meta.from) return toast.error("O encerramento precisa ser depois da abertura.");
    const bad = problems.findIndex(Boolean);
    if (bad >= 0) {
      setOpenKey(qs[bad].key);
      return toast.error(`Pergunta ${bad + 1}: ${problems[bad]}`);
    }
    setSaving(true);
    const row = {
      title: meta.title.trim(),
      lesson_id: meta.lesson_id || null,
      available_from: fromLocalInput(meta.from),
      available_until: fromLocalInput(meta.until),
      counts_for_completion: meta.counts,
    };
    let quizId = current?.id;
    if (isNew) {
      const { data, error } = await supabase.from("quizzes").insert({ ...row, created_by: user.id }).select("id").single();
      if (error || !data) {
        setSaving(false);
        return toast.error("Não foi possível criar", { description: error?.message });
      }
      quizId = data.id;
    } else if (quizId) {
      // Mudou a abertura para o futuro: o aviso de "questionário liberado" volta a valer.
      const reopen = current?.available_from !== row.available_from && row.available_from && new Date(row.available_from) > new Date();
      const { error } = await supabase
        .from("quizzes")
        .update({ ...row, ...(reopen ? { open_notified_at: null } : {}) })
        .eq("id", quizId);
      if (error) {
        setSaving(false);
        return toast.error("Não foi possível salvar", { description: error.message });
      }
    }
    if (!quizId) return setSaving(false);
    const keep = new Set(qs.map((q) => q.id).filter(Boolean));
    const removed = questions.filter((r) => !keep.has(r.id)).map((r) => r.id);
    const errors: string[] = [];
    if (removed.length) {
      const { error } = await supabase.from("quiz_questions").delete().in("id", removed);
      if (error) errors.push(error.message);
    }
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      const r = toRow(q, i);
      const { error } = q.id ? await supabase.from("quiz_questions").update(r).eq("id", q.id) : await supabase.from("quiz_questions").insert({ ...r, quiz_id: quizId });
      if (error) errors.push(error.message);
    }
    await load();
    setSaving(false);
    if (errors.length) toast.error("Algumas perguntas não foram salvas", { description: errors[0] });
    else toast.success(isNew ? "Questionário criado" : "Questionário salvo");
    if (isNew) go({ quiz: quizId, novo: null, aula: null });
    else {
      const { data } = await supabase
        .from("quiz_questions")
        .select("id, quiz_id, question, question_type, options, correct_option, expected_text, complement, order_index")
        .eq("quiz_id", quizId)
        .order("order_index");
      setQuestions((data || []) as QRow[]);
      setQs(((data || []) as QRow[]).map(toDraftQ));
    }
  }

  async function duplicate() {
    if (!current || !user) return;
    const { data, error } = await supabase
      .from("quizzes")
      .insert({ title: `${current.title} (cópia)`, lesson_id: null, available_from: null, available_until: null, counts_for_completion: current.counts_for_completion, created_by: user.id })
      .select("id")
      .single();
    if (error || !data) return toast.error("Não foi possível duplicar", { description: error?.message });
    if (questions.length) await supabase.from("quiz_questions").insert(questions.map((q, i) => ({ ...toRow(toDraftQ(q), i), quiz_id: data.id })));
    toast.success("Cópia criada", { description: "Sem aula e sem datas. Ajuste antes de liberar." });
    await load();
    go({ quiz: data.id });
  }

  async function remove() {
    if (!current) return;
    const { count } = await supabase.from("quiz_responses").select("id", { count: "exact", head: true }).eq("quiz_id", current.id);
    if ((count ?? 0) > 0) {
      setConfirmDelete(false);
      return toast.error("Este questionário já tem respostas", { description: "Excluir apagaria as notas dos alunos. Feche o prazo em vez de excluir." });
    }
    await supabase.from("quiz_drafts").delete().eq("quiz_id", current.id);
    await supabase.from("quiz_questions").delete().eq("quiz_id", current.id);
    const { error } = await supabase.from("quizzes").delete().eq("id", current.id);
    if (error) return toast.error("Não foi possível excluir", { description: error.message });
    toast.success("Questionário excluído");
    await load();
    go({ quiz: null });
  }

  async function remind() {
    if (!current || !missing.length) return;
    setReminding(true);
    const { error } = await supabase.functions.invoke("send-reminders", {
      body: { type: "nudge", subject: "quiz", ref_id: current.id, user_ids: missing.map(([id]) => id) },
    });
    setReminding(false);
    if (error) return toast.error("Não foi possível enviar o lembrete", { description: error.message });
    setReminded(current.id);
    toast.success("Lembrete enviado", { description: `${missing.length} ${missing.length === 1 ? "aluno recebe" : "alunos recebem"} notificação e e-mail.` });
  }

  const upd = (key: string, patch: Partial<QDraft>) => setQs((list) => list.map((q) => (q.key === key ? { ...q, ...patch } : q)));
  const move = (i: number, d: number) =>
    setQs((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const c = [...list];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });

  if (loading) {
    return (
      <div className="flex justify-center py-24 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  /* ── Lista ── */
  let lastMod = "";
  const list = (
    <nav aria-label="Questionários" className={cn("min-w-0 px-4 py-6 lg:border-r lg:border-border", selId && "hidden lg:block")}>
      <div className="rounded-xl border border-border bg-card p-1.5">
        {visible.length === 0 && <p className="m-0 p-4 text-sm text-muted-foreground">Nenhum questionário nesta turma.</p>}
        {visible.map((q) => {
          const l = q.lesson_id ? lessonById.get(q.lesson_id) : undefined;
          const mod = l?.modules?.title ?? "Avulsos";
          const showMod = mod !== lastMod;
          lastMod = mod;
          const n = counts.get(q.id) ?? 0;
          const st = status(q, n);
          const r = resps.filter((x) => x.quiz_id === q.id && names.has(x.user_id)).length;
          const on = current?.id === q.id && !isNew;
          return (
            <div key={q.id}>
              {showMod && <div className="px-2.5 pb-1.5 pt-3 font-mono text-[10.5px] uppercase tracking-[0.08em] text-gold-ink">{mod}</div>}
              <button
                type="button"
                aria-current={on ? "true" : undefined}
                onClick={() => pick(q.id)}
                className={cn("flex w-full flex-col gap-1.5 rounded-lg p-2.5 text-left transition-colors", on ? "bg-[#F1EEE7]" : "hover:bg-[#FBFAF7]")}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium leading-[1.3]">{cleanTitle(q.title)}</span>
                  <span className={cn("shrink-0 rounded-full px-[7px] py-[3px] font-mono text-[10.5px]", st.cls)}>{st.label}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-1 flex-grow overflow-hidden rounded-sm bg-[#ECE9E1]">
                    <span className="block h-1 bg-primary" style={{ width: `${studentsN ? (r / studentsN) * 100 : 0}%` }} />
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {r}/{studentsN}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {q.available_from && new Date(q.available_from) > new Date()
                    ? `abre ${shortWhen(q.available_from)}`
                    : q.available_until
                      ? `${new Date(q.available_until) > new Date() ? "encerra" : "encerrou"} ${shortWhen(q.available_until)}`
                      : "sem prazo"}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );

  /* ── Editor ── */
  const lesson = meta.lesson_id ? lessonById.get(meta.lesson_id) : undefined;
  const cohortLessons = lessons.filter(
    (l) => l.id === meta.lesson_id || !selectedCohort || !l.scheduled_date || (l.scheduled_date >= selectedCohort.start_date && l.scheduled_date <= selectedCohort.end_date),
  );
  const viewingResp = viewing ? quizResps.find((r) => r.user_id === viewing) : undefined;

  const editor =
    current || isNew ? (
      <section className={cn("relative flex min-w-0 flex-col gap-5 px-5 pb-28 pt-6 sm:px-8 lg:px-11 lg:pt-7", !selId && "hidden lg:flex")}>
        <button type="button" onClick={() => go({ quiz: null, novo: null, aula: null })} className="flex items-center gap-1.5 self-start text-sm text-ink-3 lg:hidden">
          <ArrowLeft className="h-4 w-4" />
          Questionários
        </button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-5">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">
              {lesson ? `${lesson.modules?.title ?? ""} · aula de ${lesson.scheduled_date ? ddmm(dateOnly(lesson.scheduled_date)) : "sem data"}` : "Questionário avulso"}
            </span>
            <textarea
              rows={1}
              value={meta.title}
              onChange={(e) => setMeta({ ...meta, title: e.target.value.replace(/\n/g, " ") })}
              aria-label="Título do questionário"
              placeholder="Título do questionário"
              className="w-full resize-none border-0 border-b border-dashed border-transparent bg-transparent p-0 text-[28px] font-light leading-[1.1] tracking-[-0.025em] outline-none [field-sizing:content] placeholder:text-ink-4 hover:border-input focus:border-input sm:text-[38px]"
            />
          </div>
          {!isNew && (
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => void duplicate()} className={ghost}>
                <Copy className="h-3.5 w-3.5" />
                Duplicar
              </button>
            </div>
          )}
        </div>

        {!isNew && (
          <div role="tablist" className="flex gap-6 border-b border-border">
            {(
              [
                ["perguntas", `Perguntas · ${qs.length}`],
                ["respostas", `Respostas · ${quizResps.length} de ${studentsN}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => go({ aba: k === "perguntas" ? null : k })}
                className={cn("-mb-px h-11 border-b-2 text-[14.5px]", tab === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {(tab === "perguntas" || isNew) && (
          <>
            <fieldset className="m-0 flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card px-5 py-[22px] sm:px-6">
              <legend className="-ml-1.5 px-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Configuração</legend>
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <label className={labelCls}>
                  Aula vinculada
                  <select value={meta.lesson_id} onChange={(e) => setMeta({ ...meta, lesson_id: e.target.value })} className={field}>
                    <option value="">Sem aula (questionário avulso)</option>
                    {cohortLessons.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.scheduled_date ? `${ddmm(dateOnly(l.scheduled_date))} · ` : ""}
                        {l.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelCls}>
                  Abre em
                  <input type="datetime-local" value={meta.from} onChange={(e) => setMeta({ ...meta, from: e.target.value })} className={field} />
                </label>
                <label className={labelCls}>
                  Encerra em
                  <input type="datetime-local" value={meta.until} onChange={(e) => setMeta({ ...meta, until: e.target.value })} className={field} />
                </label>
              </div>
              <button type="button" role="switch" aria-checked={meta.counts} onClick={() => setMeta({ ...meta, counts: !meta.counts })} className="flex items-center gap-3 self-start py-1 text-left">
                <span className={cn("h-6 w-11 rounded-full p-0.5 transition-colors", meta.counts ? "bg-primary" : "bg-[#C9C3B5]")}>
                  <span className={cn("block h-5 w-5 rounded-full bg-white transition-transform", meta.counts && "translate-x-5")} />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm font-medium">Conta para a conclusão</span>
                  <span className="text-xs text-muted-foreground">{meta.counts ? "Entra no mínimo de 75% de questionários" : "Não entra no mínimo de 75%"}</span>
                </span>
              </button>
              {!meta.from && <span className="text-[12.5px] text-gold-ink">Sem data de abertura, o questionário não aparece para os alunos.</span>}
            </fieldset>

            {qLoading ? (
              <div className="flex justify-center py-10 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : (
              qs.map((q, i) => {
                const open = openKey === q.key;
                const prob = problems[i];
                return (
                  <div key={q.key} className={cn("rounded-xl bg-card", open ? "border-[1.5px] border-primary" : "border border-border")}>
                    <div className="flex items-center gap-2 py-3.5 pl-4 pr-2 sm:gap-3 sm:pl-5 sm:pr-4">
                      <span className="w-5 shrink-0 font-mono text-[13px] text-[#A07A32]">{i + 1}</span>
                      <button type="button" onClick={() => setOpenKey(open ? null : q.key)} className="flex min-w-0 flex-1 flex-col gap-[3px] text-left">
                        <span className="truncate text-[15px] font-semibold">{q.text.trim() || "Pergunta sem enunciado"}</span>
                        <span className={cn("font-mono text-[11px]", prob ? "text-[#8A3517]" : "text-muted-foreground")}>
                          {TYPE_LABEL[q.type]} · {prob ?? summary(q)}
                        </span>
                      </button>
                      <button type="button" aria-label="Mover para cima" disabled={i === 0} onClick={() => move(i, -1)} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary disabled:opacity-30">
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="Mover para baixo" disabled={i === qs.length - 1} onClick={() => move(i, 1)} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary disabled:opacity-30">
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Excluir pergunta"
                        onClick={() => (q.text.trim() && !window.confirm("Excluir esta pergunta?") ? null : setQs((l) => l.filter((x) => x.key !== q.key)))}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <ChevronDown className={cn("hidden h-4 w-4 text-ink-4 transition-transform sm:block", open && "rotate-180")} />
                    </div>
                    {open && (
                      <div className="flex flex-col gap-3.5 border-t border-line-soft px-4 pb-5 pt-1 sm:pl-[52px] sm:pr-5">
                        <div role="group" aria-label="Tipo de pergunta" className="mt-3.5 flex flex-wrap self-start rounded-[10px] border border-input p-[3px]">
                          {TYPES.map(([t, label]) => (
                            <button
                              key={t}
                              type="button"
                              aria-pressed={q.type === t}
                              onClick={() => upd(q.key, { type: t })}
                              className={cn("h-8 rounded-[7px] px-3 text-[12.5px] font-medium", q.type === t ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <label className={labelCls}>
                          Enunciado
                          <textarea rows={2} value={q.text} onChange={(e) => upd(q.key, { text: e.target.value })} className={cn(field, "h-auto resize-y py-2.5 leading-normal")} />
                        </label>
                        <label className={labelCls}>
                          <span>
                            Complemento <span className="font-normal text-muted-foreground">(opcional, aparece abaixo do enunciado)</span>
                          </span>
                          <textarea rows={1} value={q.complement} onChange={(e) => upd(q.key, { complement: e.target.value })} className={cn(field, "h-auto resize-y py-2.5 leading-normal")} />
                        </label>

                        {q.type === "objetiva" && (
                          <div className="flex flex-col gap-2">
                            <span className="text-[13px] font-medium">
                              Alternativas <span className="font-normal text-muted-foreground">· marque a correta</span>
                            </span>
                            {q.options.map((o, oi) => (
                              <div key={oi} className="flex items-center gap-2.5">
                                <input
                                  type="radio"
                                  name={`c-${q.key}`}
                                  checked={q.correct === oi}
                                  onChange={() => upd(q.key, { correct: oi })}
                                  aria-label={`Alternativa ${LETTERS[oi]} é a correta`}
                                  className="h-4 w-4 accent-[#1F3051]"
                                />
                                <span className="w-4 font-mono text-xs text-muted-foreground">{LETTERS[oi]}</span>
                                <input
                                  value={o}
                                  onChange={(e) => upd(q.key, { options: q.options.map((x, xi) => (xi === oi ? e.target.value : x)) })}
                                  placeholder="Texto da alternativa"
                                  className={cn(field, "h-10", q.correct === oi && "border-primary")}
                                />
                                <button
                                  type="button"
                                  aria-label="Remover alternativa"
                                  disabled={q.options.length <= 2}
                                  onClick={() =>
                                    upd(q.key, {
                                      options: q.options.filter((_, xi) => xi !== oi),
                                      correct: q.correct === oi ? 0 : q.correct > oi ? q.correct - 1 : q.correct,
                                    })
                                  }
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary disabled:opacity-30"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                            {q.options.length < 8 && (
                              <button type="button" onClick={() => upd(q.key, { options: [...q.options, ""] })} className="self-start text-[13px] font-medium text-primary hover:underline">
                                + Alternativa
                              </button>
                            )}
                          </div>
                        )}

                        {q.type === "verdadeiro_falso" && (
                          <div className="flex flex-col gap-2">
                            <span className="text-[13px] font-medium">
                              Afirmações <span className="font-normal text-muted-foreground">· marque a resposta certa de cada uma</span>
                            </span>
                            {q.phrases.map((p, pi) => (
                              <div key={pi} className="flex items-center gap-2">
                                <input
                                  value={p.text}
                                  onChange={(e) => upd(q.key, { phrases: q.phrases.map((x, xi) => (xi === pi ? { ...x, text: e.target.value } : x)) })}
                                  placeholder="Afirmação"
                                  className={cn(field, "h-10")}
                                />
                                <div className="flex shrink-0 rounded-lg border border-input p-[2px]">
                                  {[true, false].map((v) => (
                                    <button
                                      key={String(v)}
                                      type="button"
                                      aria-pressed={p.v === v}
                                      onClick={() => upd(q.key, { phrases: q.phrases.map((x, xi) => (xi === pi ? { ...x, v } : x)) })}
                                      className={cn("h-8 w-9 rounded-md text-[13px] font-semibold", p.v === v ? "bg-primary text-white" : "text-ink-3")}
                                    >
                                      {v ? "V" : "F"}
                                    </button>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  aria-label="Remover afirmação"
                                  disabled={q.phrases.length <= 1}
                                  onClick={() => upd(q.key, { phrases: q.phrases.filter((_, xi) => xi !== pi) })}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary disabled:opacity-30"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                            <button type="button" onClick={() => upd(q.key, { phrases: [...q.phrases, { text: "", v: true }] })} className="self-start text-[13px] font-medium text-primary hover:underline">
                              + Afirmação
                            </button>
                          </div>
                        )}

                        {q.type === "ligar_colunas" && (
                          <div className="flex flex-col gap-2">
                            <span className="text-[13px] font-medium">
                              Pares <span className="font-normal text-muted-foreground">· a coluna da direita aparece embaralhada para o aluno</span>
                            </span>
                            {q.pairs.map((p, pi) => (
                              <div key={pi} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
                                <input
                                  value={p.left}
                                  onChange={(e) => upd(q.key, { pairs: q.pairs.map((x, xi) => (xi === pi ? { ...x, left: e.target.value } : x)) })}
                                  placeholder="Termo"
                                  className={cn(field, "h-10")}
                                />
                                <span className="text-muted-foreground">→</span>
                                <input
                                  value={p.right}
                                  onChange={(e) => upd(q.key, { pairs: q.pairs.map((x, xi) => (xi === pi ? { ...x, right: e.target.value } : x)) })}
                                  placeholder="Correspondência"
                                  className={cn(field, "h-10")}
                                />
                                <button
                                  type="button"
                                  aria-label="Remover par"
                                  disabled={q.pairs.length <= 1}
                                  onClick={() => upd(q.key, { pairs: q.pairs.filter((_, xi) => xi !== pi) })}
                                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary disabled:opacity-30"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                            <button type="button" onClick={() => upd(q.key, { pairs: [...q.pairs, { left: "", right: "" }] })} className="self-start text-[13px] font-medium text-primary hover:underline">
                              + Par
                            </button>
                          </div>
                        )}

                        {q.type === "dissertativa" && (
                          <label className={labelCls}>
                            <span>
                              Resposta esperada <span className="font-normal text-muted-foreground">(aparece no gabarito depois do envio)</span>
                            </span>
                            <textarea rows={3} value={q.expected} onChange={(e) => upd(q.key, { expected: e.target.value })} className={cn(field, "h-auto resize-y py-2.5 leading-normal")} />
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <button
              type="button"
              onClick={() => {
                const n = blankQuestion(qs.at(-1)?.type ?? "objetiva");
                setQs((l) => [...l, n]);
                setOpenKey(n.key);
              }}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#C9C3B5] bg-[#FBFAF7] text-sm text-ink-2 hover:bg-secondary"
            >
              <Plus className="h-4 w-4" />
              Adicionar pergunta
            </button>

            {!isNew && current && (
              <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
                {confirmDelete ? (
                  <span className="flex flex-wrap items-center gap-2.5 text-[13.5px]">
                    Excluir o questionário e as perguntas?
                    <button type="button" onClick={() => void remove()} className="h-9 rounded-lg bg-destructive px-3.5 text-[13px] font-medium text-white">
                      Excluir
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className="h-9 rounded-lg border border-input bg-card px-3.5 text-[13px] text-ink-2">
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-[13px] text-destructive hover:underline">
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir questionário
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {tab === "respostas" && !isNew && current && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <div className="flex flex-col rounded-xl border border-border bg-card px-5 pb-2 pt-5">
              <div className="flex items-baseline justify-between pb-2">
                <span className="text-[15px] font-semibold">Responderam</span>
                <span className="font-mono text-[13px] text-muted-foreground">
                  {quizResps.length} de {studentsN}
                </span>
              </div>
              {quizResps.length === 0 && <p className="m-0 border-t border-line-soft py-4 text-sm text-muted-foreground">Ninguém respondeu ainda.</p>}
              {[...quizResps]
                .sort((a, b) => (a.submitted_at < b.submitted_at ? 1 : -1))
                .map((r) => (
                  <button
                    key={r.user_id}
                    type="button"
                    onClick={() => setViewing(r.user_id)}
                    className="flex items-center justify-between gap-3 border-t border-line-soft py-3 text-left hover:bg-[#FBFAF7]"
                  >
                    <span className="min-w-0 truncate text-sm font-medium">{names.get(r.user_id)}</span>
                    <span className="flex shrink-0 items-center gap-3 font-mono text-[11.5px] text-muted-foreground">
                      {r.score != null && questions.length ? `${r.score} de ${questions.filter((x) => x.question_type !== "dissertativa").length}` : ""}
                      <span>{shortWhen(r.submitted_at)}</span>
                      <span className="font-sans text-[12.5px] font-medium text-primary">Ver →</span>
                    </span>
                  </button>
                ))}
            </div>
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-5">
              <span className="text-[15px] font-semibold">
                {status(current, counts.get(current.id) ?? 0).label === "Encerrado" ? "Não responderam" : "Ainda não responderam"} ({missing.length})
              </span>
              {missing.length ? (
                <span className="text-[13.5px] leading-normal text-ink-2">{missing.map(([, n]) => n).join(", ")}</span>
              ) : (
                <span className="text-[13.5px] text-muted-foreground">Todos responderam.</span>
              )}
              {status(current, counts.get(current.id) ?? 0).label === "Aberto" && missing.length > 0 && (
                reminded === current.id ? (
                  <span className="flex items-center gap-1.5 text-[13px] text-primary">
                    <Check className="h-4 w-4" />
                    Lembrete enviado agora
                  </span>
                ) : (
                  <button type="button" onClick={() => void remind()} disabled={reminding} className={cn(ghost, "self-start")}>
                    {reminding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />}
                    Enviar lembrete
                  </button>
                )
              )}
              {status(current, counts.get(current.id) ?? 0).label === "Encerrado" && (
                <span className="text-[12.5px] text-muted-foreground">O prazo encerrou. Para dar mais tempo a alguém, mude a data de encerramento em Perguntas.</span>
              )}
              <Link to="/gestao/analises?aba=questionarios" className="pt-1 text-[13px] font-medium text-primary hover:underline">
                Acerto médio e comparação entre questionários em Análises →
              </Link>
            </div>
          </div>
        )}

        {dirty && (tab === "perguntas" || isNew) && (
          <div className="sticky bottom-[84px] z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sidebar px-5 py-3.5 text-[#E9E4D8] shadow-lg lg:bottom-6">
            <span className="text-sm">
              {isNew ? "Questionário novo, ainda não salvo." : quizResps.length ? "Alterações não salvas. Quem já respondeu mantém a nota da versão anterior." : "Alterações não salvas."}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isNew) go({ novo: null, aula: null });
                  else if (originalMeta) {
                    setMeta(originalMeta);
                    setQs(questions.map(toDraftQ));
                  }
                }}
                className="h-10 rounded-lg border border-[#3C4F78] px-3.5 text-[13.5px] hover:bg-white/5"
              >
                Descartar
              </button>
              <button type="button" onClick={() => void save()} disabled={saving} className="flex h-10 items-center gap-2 rounded-lg bg-gold px-[18px] text-[13.5px] font-semibold text-sidebar hover:bg-[#D3A757] disabled:opacity-70">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {isNew ? "Criar questionário" : "Salvar"}
              </button>
            </span>
          </div>
        )}
      </section>
    ) : (
      <section className="hidden items-center justify-center p-12 text-sm text-muted-foreground lg:flex">Escolha um questionário na lista ou crie um novo.</section>
    );

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-8 lg:pl-5 lg:pr-11">
        <div className="flex flex-col">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{selectedCohort ? selectedCohort.name : "Todas as turmas"}</span>
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.01em]">Questionários</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/gestao/importar?tipo=quiz_questions" className="hidden h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary sm:flex">
            <Upload className="h-4 w-4" />
            Importar planilha
          </Link>
          <button
            type="button"
            onClick={() => {
              if (dirty && !isNew && !window.confirm("Você tem alterações não salvas. Descartar?")) return;
              go({ quiz: null, novo: "1", aula: null, aba: null });
            }}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440]"
          >
            <Plus className="h-4 w-4" />
            Novo questionário
          </button>
        </div>
      </div>
      <div className="grid flex-grow grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)]">
        {list}
        {editor}
      </div>

      <SidePanel open={!!viewingResp} onOpenChange={(o) => !o && setViewing(null)} width={560} label="Respostas do aluno">
        {viewingResp && (
          <div className="flex flex-col gap-5 px-5 pb-8 sm:px-8">
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-2xl font-medium tracking-[-0.02em]">{names.get(viewingResp.user_id)}</h2>
              <span className="font-mono text-xs text-muted-foreground">
                Enviado em {shortWhen(viewingResp.submitted_at)}
                {viewingResp.score != null ? ` · ${viewingResp.score} de ${questions.filter((x) => x.question_type !== "dissertativa").length} nas objetivas` : ""}
              </span>
            </div>
            {questions.map((q, i) => {
              const ans = (viewingResp.answers && typeof viewingResp.answers === "object" && !Array.isArray(viewingResp.answers) ? (viewingResp.answers as Record<string, Json>)[q.id] : undefined) as Json | undefined;
              const lines = answerText(q, ans);
              return (
                <div key={q.id} className="flex flex-col gap-2 border-t border-border pt-4">
                  <span className="text-[14.5px] font-semibold">
                    <span className="mr-2 font-mono text-[12px] text-[#A07A32]">{i + 1}</span>
                    {q.question}
                  </span>
                  {lines.map((ln, li) => (
                    <div key={li} className="flex flex-col gap-0.5 pl-6 text-[13.5px]">
                      <span className={cn(ln.ok === false ? "text-[#8A3517]" : ln.ok ? "text-primary" : "text-ink-2")}>
                        {ln.ok === true ? "✓ " : ln.ok === false ? "✗ " : ""}
                        {ln.mine}
                      </span>
                      {ln.ok === false && ln.right && <span className="text-xs text-muted-foreground">Certa: {ln.right}</span>}
                      {ln.ok === null && ln.right && <span className="text-xs text-muted-foreground">Esperada: {ln.right}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </SidePanel>
    </div>
  );
}
