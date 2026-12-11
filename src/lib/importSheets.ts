import * as XLSX from "xlsx";
import type { Json } from "@/integrations/supabase/types";

/**
 * Importação por planilha (Gestão › Importar dados): módulos, aulas, questionários e
 * perguntas. Cada linha é conferida antes de gravar; quando dá para adivinhar a
 * correção (nome com erro de digitação, dia que não existe no mês, tipo parecido),
 * a tela oferece um botão "Usar …" que troca só aquela célula.
 *
 * Formatos gravados iguais aos das telas da gestão (e aos que o submit_quiz corrige):
 *   objetiva: options string[] + correct_option (índice a partir de 0)
 *   verdadeiro_falso: options string[] + expected_text {"0":"verdadeiro"|"falso"}
 *   ligar_colunas: options {left,right}[]
 *   dissertativa: expected_text
 */

export type Kind = "modulos" | "aulas" | "questionarios" | "perguntas";
export type Col = { key: string; label: string; required?: boolean; example: string; aliases?: string[] };
export type Fix = { col: string; value: string; label: string };
export type Row = { line: number; cells: Record<string, string>; error: string | null; fix: Fix | null };

export type Lookups = {
  modules: { id: string; title: string }[];
  lessons: { id: string; title: string; module_id: string; scheduled_date: string | null; end_time: string | null }[];
  quizzes: { id: string; title: string; answered: boolean; questions: number }[];
};

export const KINDS: Record<Kind, { label: string; what: string; cols: Col[]; preview: string[]; done: string; link: [string, string] }> = {
  modulos: {
    label: "Módulos",
    what: "módulos",
    cols: [
      { key: "title", label: "Título", required: true, example: "Módulo 4 - Eclesiologia" },
      { key: "description", label: "Descrição", example: "A igreja: natureza, marcas e missão." },
      { key: "order", label: "Ordem", example: "4" },
    ],
    preview: ["title", "description", "order"],
    done: "Eles já aparecem em Módulos e aulas, no fim da lista (ou na ordem da planilha).",
    link: ["/gestao/aulas", "Abrir Módulos e aulas"],
  },
  aulas: {
    label: "Aulas",
    what: "aulas",
    cols: [
      { key: "title", label: "Título", required: true, example: "A natureza da igreja" },
      { key: "module", label: "Título do módulo", required: true, example: "Módulo 4 - Eclesiologia", aliases: ["título do módulo", "modulo", "módulo", "module_title"] },
      { key: "date", label: "Data (DD/MM/AAAA)", example: "29/10/2026", aliases: ["data", "data (dd/mm/yyyy)", "scheduled_date"] },
      { key: "start", label: "Início (HH:MM)", example: "19:30", aliases: ["início", "inicio", "hora início"] },
      { key: "end", label: "Fim (HH:MM)", example: "21:30", aliases: ["fim", "hora fim"] },
      { key: "type", label: "Tipo (aula/aula_especial/aula_sincrona)", example: "aula", aliases: ["tipo", "event_type", "tipo (aula/aula_especial/aula_sincrona/evento)"] },
      { key: "professor", label: "Professor", example: "Pr. Samuel Costa", aliases: ["professor_name"] },
      { key: "reading", label: "Leitura", example: "Cap. 12 - A igreja", aliases: ["leitura obrigatória", "required_reading"] },
      { key: "description", label: "Descrição", example: "" },
      { key: "video", label: "Vídeo complementar", example: "https://youtube.com/...", aliases: ["url do vídeo", "video_url", "vídeo"] },
      { key: "mandatory", label: "Presença obrigatória (sim/não)", example: "sim", aliases: ["presença obrigatória (sim/não)", "mandatory_attendance", "presença obrigatória"] },
    ],
    preview: ["title", "module", "date", "type"],
    done: "Elas já aparecem em Módulos e aulas e no calendário dos alunos, cada uma na sua data.",
    link: ["/gestao/aulas", "Abrir Módulos e aulas"],
  },
  questionarios: {
    label: "Questionários",
    what: "questionários",
    cols: [
      { key: "title", label: "Título", required: true, example: "Questionário: A natureza da igreja" },
      { key: "lesson", label: "Título da aula", example: "A natureza da igreja", aliases: ["título da aula (opcional)", "lesson_title", "aula"] },
      { key: "from", label: "Abre em (DD/MM/AAAA HH:MM)", example: "29/10/2026 21:30", aliases: ["disponível de (dd/mm/yyyy)", "available_from", "abre em"] },
      { key: "until", label: "Fecha em (DD/MM/AAAA HH:MM)", example: "04/11/2026 23:59", aliases: ["disponível até (dd/mm/yyyy)", "available_until", "fecha em"] },
    ],
    preview: ["title", "lesson", "from", "until"],
    done: "Eles entram em Questionários ainda sem perguntas: importe as perguntas em seguida ou escreva na própria tela.",
    link: ["/gestao/questionarios", "Abrir Questionários"],
  },
  perguntas: {
    label: "Perguntas",
    what: "perguntas",
    cols: [
      { key: "quiz", label: "Título do questionário", required: true, example: "Questionário: A natureza da igreja", aliases: ["quiz_title", "questionário"] },
      { key: "question", label: "Pergunta", required: true, example: "Segundo Efésios 2.20, a igreja está edificada sobre…" },
      { key: "type", label: "Tipo (objetiva/verdadeiro_falso/ligar_colunas/dissertativa)", example: "objetiva", aliases: ["tipo", "question_type", "tipo (objetiva/dissertativa/verdadeiro_falso/ligar_colunas)"] },
      { key: "options", label: "Opções (separadas por ;)", example: "os apóstolos e profetas;a tradição;os concílios;os sacramentos", aliases: ["opções", "options"] },
      { key: "correct", label: "Correta", example: "A", aliases: ["opção correta (número, começando em 0)", "correct_option", "opção correta"] },
      { key: "expected", label: "Resposta esperada (dissertativa)", example: "", aliases: ["expected_text", "resposta esperada"] },
      { key: "complement", label: "Complemento", example: "", aliases: ["complemento (texto de contexto)"] },
    ],
    preview: ["quiz", "question", "type", "correct"],
    done: "Elas entram no fim de cada questionário, na ordem da planilha. Revise antes de o questionário abrir.",
    link: ["/gestao/questionarios", "Abrir Questionários"],
  },
};

export const TEMPLATE_NOTES: Record<Kind, string[]> = {
  modulos: ["Ordem vazia: o módulo entra no fim da lista."],
  aulas: [
    "O módulo precisa existir (importe os módulos antes, se forem novos).",
    "Tipo vazio vale como aula. Presença obrigatória vazia vale como sim.",
  ],
  questionarios: [
    "Com a aula e sem datas, o questionário abre no fim da aula e fecha 6 dias depois, às 23:59.",
    "Hora vazia: abre às 00:00 e fecha às 23:59.",
  ],
  perguntas: [
    "Objetiva: opções separadas por ; e a correta como letra (A, B, C…).",
    "Verdadeiro ou falso: as frases separadas por ; e a resposta de cada uma na mesma ordem (V;F;V).",
    "Ligar colunas: os pares separados por ;, cada um como esquerda = direita.",
    "Dissertativa: a resposta esperada é opcional e só aparece no gabarito da gestão.",
  ],
};

// ── Texto e datas ───────────────────────────────────────────────
export const fold = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");

function lev(a: string, b: string) {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** Nome mais parecido, se a diferença for pequena (erro de digitação ou acento). */
export function closest(name: string, options: string[]): string | null {
  const f = fold(name);
  let best: string | null = null;
  let bestD = Infinity;
  for (const o of options) {
    const d = lev(f, fold(o));
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best && bestD <= Math.max(2, Math.floor(f.length * 0.15)) ? best : null;
}

/** "29/10/2026" ou "29/10/26" → "2026-10-29". Devolve erro e sugestão se o dia não existe. */
function parseDate(v: string): { iso?: string; error?: string; fix?: string } {
  const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let d: number, mo: number, y: number;
  if (m) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3].length === 2 ? `20${m[3]}` : m[3])];
  else if (iso) [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else return { error: `Data “${v}” não está no formato DD/MM/AAAA.` };
  if (mo < 1 || mo > 12) return { error: `Data “${v}”: o mês ${mo} não existe.` };
  const last = new Date(y, mo, 0).getDate();
  if (d < 1 || d > last) {
    const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][mo - 1];
    return { error: `Data inválida: ${MES} tem ${last} dias.`, fix: `${pad(last)}/${pad(mo)}/${y}` };
  }
  return { iso: `${y}-${pad(mo)}-${pad(d)}` };
}
function parseTime(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})[:h.](\d{2})?$/i);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2] || 0);
  return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : null;
}
/** "29/10/2026 21:30" → ISO com o fuso de Brasília. */
function parseDateTime(v: string, defTime: string): { iso?: string; error?: string; fix?: string } {
  const [dPart, tPart] = v.trim().split(/\s+/, 2);
  const d = parseDate(dPart);
  if (!d.iso) return { error: d.error, fix: d.fix && (tPart ? `${d.fix} ${tPart}` : d.fix) };
  const t = tPart ? parseTime(tPart) : defTime;
  if (!t) return { error: `Hora “${tPart}” inválida. Use HH:MM.` };
  return { iso: `${d.iso}T${t}:00-03:00` };
}

// ── Leitura da planilha ─────────────────────────────────────────
/** Lê a primeira aba; casa os cabeçalhos com as colunas pelo nome (e pelos nomes do modelo antigo). */
export function readSheet(buf: ArrayBuffer, kind: Kind): { rows: Record<string, string>[]; missing: string[] } {
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "" });
  const [head = [], ...body] = raw;
  const cols = KINDS[kind].cols;
  const keyOf = (h: string) => {
    const f = fold(h);
    return cols.find((c) => fold(c.label) === f || fold(c.key) === f || c.aliases?.some((a) => fold(a) === f))?.key;
  };
  const keys = head.map((h) => keyOf(String(h ?? "")));
  const cell = (v: unknown) => {
    if (v instanceof Date) {
      const hasTime = v.getHours() || v.getMinutes();
      const d = `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()}`;
      return hasTime ? `${d} ${pad(v.getHours())}:${pad(v.getMinutes())}` : d;
    }
    return String(v ?? "").replace(/\r\n?/g, "\n").trim();
  };
  const rows = body
    .map((r) => {
      const o: Record<string, string> = {};
      keys.forEach((k, i) => {
        if (k) o[k] = cell(r[i]);
      });
      return o;
    })
    .filter((o) => Object.values(o).some(Boolean));
  const missing = cols.filter((c) => c.required && !keys.includes(c.key)).map((c) => c.label);
  return { rows, missing };
}

export function downloadTemplate(kind: Kind) {
  const cols = KINDS[kind].cols;
  const ws = XLSX.utils.aoa_to_sheet([cols.map((c) => c.label), cols.map((c) => c.example)]);
  ws["!cols"] = cols.map((c) => ({ wch: Math.min(Math.max(c.label.length, c.example.length) + 2, 48) }));
  const notes = XLSX.utils.aoa_to_sheet([["Como preencher"], ...TEMPLATE_NOTES[kind].map((n) => [n]), [""], ["Apague a linha de exemplo antes de importar."]]);
  notes["!cols"] = [{ wch: 100 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, KINDS[kind].label);
  XLSX.utils.book_append_sheet(wb, notes, "Como preencher");
  XLSX.writeFile(wb, `modelo_${kind}.xlsx`);
}

export function downloadErrors(kind: Kind, rows: Row[]) {
  const cols = KINDS[kind].cols;
  const ws = XLSX.utils.aoa_to_sheet([[...cols.map((c) => c.label), "Erro"], ...rows.map((r) => [...cols.map((c) => r.cells[c.key] ?? ""), r.error ?? ""])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Linhas com erro");
  XLSX.writeFile(wb, `linhas_com_erro_${kind}.xlsx`);
}

// ── Conferência de cada linha ───────────────────────────────────
const LESSON_TYPES = ["aula", "aula_especial", "aula_sincrona"];
const Q_TYPES = ["objetiva", "verdadeiro_falso", "ligar_colunas", "dissertativa"];
const split = (s: string) => s.split(";").map((x) => x.trim()).filter(Boolean);
const LETTERS = "ABCDEFGHIJ";

/** Confere uma linha. `batch` é a planilha inteira (para achar repetidos). */
export function validate(kind: Kind, cells: Record<string, string>, lk: Lookups, batch: Record<string, string>[]): { error: string | null; fix: Fix | null } {
  const ok = { error: null, fix: null };
  const err = (error: string, fix: Fix | null = null) => ({ error, fix });
  const req = KINDS[kind].cols.filter((c) => c.required && !cells[c.key]?.trim());
  if (req.length) return err(`Falta ${req.map((c) => `“${c.label}”`).join(" e ")}.`);

  if (kind === "modulos") {
    const t = cells.title.trim();
    if (lk.modules.some((m) => fold(m.title) === fold(t))) return err(`Já existe um módulo “${t}”.`);
    if (batch.filter((b) => fold(b.title || "") === fold(t)).length > 1) return err(`“${t}” aparece mais de uma vez na planilha.`);
    if (cells.order && !/^\d+$/.test(cells.order.trim())) return err(`Ordem “${cells.order}” precisa ser um número.`);
    return ok;
  }

  if (kind === "aulas") {
    const mod = lk.modules.find((m) => fold(m.title) === fold(cells.module));
    if (!mod) {
      const c = closest(cells.module, lk.modules.map((m) => m.title));
      return c
        ? err(`O módulo “${cells.module}” não existe. Você quis dizer “${c}”?`, { col: "module", value: c, label: `Usar “${c}”` })
        : err(`O módulo “${cells.module}” não existe. Importe os módulos antes ou crie em Módulos e aulas.`);
    }
    let iso: string | null = null;
    if (cells.date) {
      const d = parseDate(cells.date);
      if (!d.iso) return err(d.error!, d.fix ? { col: "date", value: d.fix, label: `Usar ${d.fix}` } : null);
      iso = d.iso;
    }
    for (const k of ["start", "end"] as const)
      if (cells[k] && !parseTime(cells[k])) return err(`Hora “${cells[k]}” inválida. Use HH:MM.`);
    if (cells.start && cells.end && parseTime(cells.end)! <= parseTime(cells.start)!) return err("O fim da aula precisa ser depois do início.");
    const t = (cells.type || "aula").trim().toLowerCase();
    if (!LESSON_TYPES.includes(t)) {
      const c = closest(t.replace(/\s+/g, "_"), LESSON_TYPES) ?? "aula_especial";
      return err(`Tipo “${cells.type}” não existe. Use aula, aula_especial ou aula_sincrona.`, { col: "type", value: c, label: `Usar ${c}` });
    }
    if (cells.video && !/^https?:\/\//i.test(cells.video.trim())) return err("O vídeo precisa ser um link que começa com https://");
    if (cells.mandatory && !/^(s|n|sim|não|nao|true|false)$/i.test(cells.mandatory.trim())) return err(`Presença obrigatória “${cells.mandatory}”: use sim ou não.`);
    if (lk.lessons.some((l) => l.module_id === mod.id && fold(l.title) === fold(cells.title) && l.scheduled_date === iso))
      return err(`Já existe a aula “${cells.title}” neste módulo, nesta data.`);
    return ok;
  }

  if (kind === "questionarios") {
    if (lk.quizzes.some((q) => fold(q.title) === fold(cells.title))) return err(`Já existe um questionário “${cells.title}”.`);
    if (batch.filter((b) => fold(b.title || "") === fold(cells.title)).length > 1) return err(`“${cells.title}” aparece mais de uma vez na planilha.`);
    if (cells.lesson) {
      const l = lk.lessons.find((x) => fold(x.title) === fold(cells.lesson));
      if (!l) {
        const c = closest(cells.lesson, lk.lessons.map((x) => x.title));
        return c ? err(`A aula “${cells.lesson}” não existe. Você quis dizer “${c}”?`, { col: "lesson", value: c, label: `Usar “${c}”` }) : err(`A aula “${cells.lesson}” não existe.`);
      }
    }
    const from = cells.from ? parseDateTime(cells.from, "00:00") : null;
    if (from && !from.iso) return err(from.error!, from.fix ? { col: "from", value: from.fix, label: `Usar ${from.fix}` } : null);
    const until = cells.until ? parseDateTime(cells.until, "23:59") : null;
    if (until && !until.iso) return err(until.error!, until.fix ? { col: "until", value: until.fix, label: `Usar ${until.fix}` } : null);
    if (from?.iso && until?.iso && until.iso <= from.iso) return err("O fechamento precisa ser depois da abertura.");
    if (!cells.lesson && (!from || !until)) return err("Sem a aula, informe quando abre e quando fecha.");
    return ok;
  }

  // perguntas
  const quiz = lk.quizzes.find((q) => fold(q.title) === fold(cells.quiz));
  if (!quiz) {
    const c = closest(cells.quiz, lk.quizzes.map((q) => q.title));
    return c ? err(`O questionário “${cells.quiz}” não existe. Você quis dizer “${c}”?`, { col: "quiz", value: c, label: `Usar “${c}”` }) : err(`O questionário “${cells.quiz}” não existe.`);
  }
  if (quiz.answered) return err(`O questionário “${quiz.title}” já tem respostas: perguntas novas mudariam a nota de quem já respondeu.`);
  const t = (cells.type || "objetiva").trim().toLowerCase();
  if (!Q_TYPES.includes(t)) {
    const c = closest(t.replace(/\s+/g, "_"), Q_TYPES);
    return err(`Tipo “${cells.type}” não existe. Use objetiva, verdadeiro_falso, ligar_colunas ou dissertativa.`, c ? { col: "type", value: c, label: `Usar ${c}` } : null);
  }
  const opts = split(cells.options || "");
  if (t === "objetiva") {
    if (opts.length < 2) return err("A objetiva precisa de pelo menos 2 opções, separadas por ;.");
    const idx = correctIndex(cells.correct || "");
    if (idx === null) return err("Informe a opção correta (A, B, C…).");
    if (idx < 0 || idx >= opts.length) {
      const numeric = /^\d+$/.test(cells.correct.trim());
      return err(
        `A opção correta ${cells.correct} não existe: a pergunta tem ${opts.length} opções (${numeric ? `0 a ${opts.length - 1}` : `A a ${LETTERS[opts.length - 1]}`}).`,
      );
    }
  }
  if (t === "verdadeiro_falso") {
    if (!opts.length) return err("Informe as frases, separadas por ;.");
    const vf = vfAnswers(cells.correct || "", opts.length);
    if (!vf) return err(`Informe V ou F para cada uma das ${opts.length} frases, na mesma ordem (ex.: V;F;V).`);
  }
  if (t === "ligar_colunas") {
    const pairs = parsePairs(cells.options || "");
    if (!pairs || pairs.length < 2) return err("Ligar colunas: informe pelo menos 2 pares, cada um como esquerda = direita, separados por ;.");
  }
  return ok;
}

/** "A" ou "a" → 0; número → índice a partir de 0 (formato do modelo antigo). */
function correctIndex(v: string): number | null {
  const s = v.trim().toUpperCase();
  if (!s) return null;
  if (/^[A-J]$/.test(s)) return LETTERS.indexOf(s);
  if (/^\d+$/.test(s)) return Number(s);
  return null;
}
/** "V;F;V" (ou o formato antigo "0,2" = índices verdadeiros) → {"0":"verdadeiro",…}. */
function vfAnswers(v: string, n: number): Record<string, string> | null {
  const s = v.trim();
  const out: Record<string, string> = {};
  const parts = s.split(/[;,\s]+/).filter(Boolean);
  if (parts.length === n && parts.every((p) => /^(v|f|verdadeiro|falso)$/i.test(p))) {
    parts.forEach((p, i) => (out[String(i)] = /^v/i.test(p) ? "verdadeiro" : "falso"));
    return out;
  }
  if (parts.every((p) => /^\d+$/.test(p)) && parts.every((p) => Number(p) < n)) {
    const t = new Set(parts.map(Number));
    for (let i = 0; i < n; i++) out[String(i)] = t.has(i) ? "verdadeiro" : "falso";
    return out;
  }
  return null;
}
/** "Graça = favor imerecido; Fé = confiança" (ou o JSON do modelo antigo) → pares. */
function parsePairs(v: string): { left: string; right: string }[] | null {
  const s = v.trim();
  if (s.startsWith("[")) {
    try {
      const j = JSON.parse(s);
      return Array.isArray(j) && j.every((p) => p?.left && p?.right) ? j.map((p) => ({ left: String(p.left).trim(), right: String(p.right).trim() })) : null;
    } catch {
      return null;
    }
  }
  const pairs = split(s).map((p) => p.split(/\s*=\s*/));
  return pairs.every((p) => p.length === 2 && p[0] && p[1]) ? pairs.map(([left, right]) => ({ left, right })) : null;
}

// ── Gravação ────────────────────────────────────────────────────
export function toModule(c: Record<string, string>, nextOrder: number, userId: string) {
  return { title: c.title.trim(), description: c.description?.trim() || null, order_index: c.order ? Number(c.order) : nextOrder, created_by: userId };
}

export function toLesson(c: Record<string, string>, lk: Lookups) {
  const mod = lk.modules.find((m) => fold(m.title) === fold(c.module))!;
  const mand = (c.mandatory || "sim").trim().toLowerCase();
  return {
    module_id: mod.id,
    title: c.title.trim(),
    scheduled_date: c.date ? parseDate(c.date).iso! : null,
    start_time: c.start ? parseTime(c.start) : null,
    end_time: c.end ? parseTime(c.end) : null,
    event_type: (c.type || "aula").trim().toLowerCase(),
    professor_name: c.professor?.trim() || null,
    required_reading: c.reading?.trim() || null,
    description: c.description?.trim() || null,
    video_url: c.video?.trim() || null,
    mandatory_attendance: !/^(n|não|nao|false)$/.test(mand),
  };
}

export function toQuiz(c: Record<string, string>, lk: Lookups, userId: string) {
  const l = c.lesson ? lk.lessons.find((x) => fold(x.title) === fold(c.lesson)) ?? null : null;
  let from = c.from ? parseDateTime(c.from, "00:00").iso! : null;
  let until = c.until ? parseDateTime(c.until, "23:59").iso! : null;
  // Mesmo padrão da tela de Questionários: abre no fim da aula, fecha 6 dias depois.
  if (l?.scheduled_date) {
    if (!from) from = `${l.scheduled_date}T${(l.end_time || "21:30").slice(0, 5)}:00-03:00`;
    if (!until) {
      const d = new Date(`${l.scheduled_date}T12:00:00`);
      d.setDate(d.getDate() + 6);
      until = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59:00-03:00`;
    }
  }
  return { title: c.title.trim(), lesson_id: l?.id ?? null, available_from: from, available_until: until, counts_for_completion: true, created_by: userId };
}

export function toQuestion(
  c: Record<string, string>,
  quizId: string,
  order: number,
): { quiz_id: string; question: string; question_type: string; order_index: number; complement: string | null; options: Json; correct_option: number | null; expected_text: string | null } {
  const t = (c.type || "objetiva").trim().toLowerCase();
  const base = { quiz_id: quizId, question: c.question.trim(), question_type: t, order_index: order, complement: c.complement?.trim() || null };
  const opts = split(c.options || "");
  if (t === "objetiva") return { ...base, options: opts, correct_option: correctIndex(c.correct), expected_text: null };
  if (t === "verdadeiro_falso") return { ...base, options: opts, correct_option: null, expected_text: JSON.stringify(vfAnswers(c.correct, opts.length)) };
  if (t === "ligar_colunas") return { ...base, options: parsePairs(c.options)! as Json, correct_option: null, expected_text: null };
  return { ...base, options: [], correct_option: null, expected_text: c.expected?.trim() || null };
}
