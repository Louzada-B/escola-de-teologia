import { supabase } from "@/integrations/supabase/client";

/**
 * Registro de tentativas do aluno (presença, leitura, questionário, abertura de tela).
 * - Fire-and-forget: nunca bloqueia nem quebra o fluxo da tela.
 * - Se o envio falhar por rede, a linha fica numa fila no aparelho (localStorage)
 *   e é reenviada na próxima abertura do portal ou quando a conexão voltar.
 */

type AttemptTable = "attendance_attempts" | "activity_attempts";

const QUEUE_KEY = "attempt_queue_v1";
const MAX_QUEUE = 50;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface QueuedRow {
  table: AttemptTable;
  row: Record<string, unknown>;
  queuedAt: number;
}

export const APP_VERSION: string = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";

export function newAttemptId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
}

function readQueue(): QueuedRow[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeQueue(q: QueuedRow[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE)));
  } catch {
    /* ignora */
  }
}

function enqueue(item: QueuedRow) {
  writeQueue([...readQueue(), item]);
}

// Erro com "code" = o servidor respondeu (ex.: RLS); reenviar não adianta.
// Sem "code" = falha de rede; vale tentar de novo depois.
const isNetworkError = (error: { code?: string } | null | undefined) => !!error && !error.code;

async function send(table: AttemptTable, row: Record<string, unknown>): Promise<"ok" | "retry" | "drop"> {
  try {
    const { error } = await (supabase.from(table) as any).insert(row);
    if (!error) return "ok";
    return isNetworkError(error) ? "retry" : "drop";
  } catch {
    return "retry";
  }
}

export function insertAttempt(table: AttemptTable, row: Record<string, unknown>) {
  const full = {
    ...row,
    client_time: new Date().toISOString(),
    user_agent: navigator.userAgent.slice(0, 300),
    app_version: APP_VERSION,
  };
  void send(table, full).then((r) => {
    if (r === "retry") enqueue({ table, row: full, queuedAt: Date.now() });
  });
}

let flushing = false;
export async function flushAttemptQueue(userId?: string) {
  if (flushing) return;
  const q = readQueue();
  if (q.length === 0) return;
  flushing = true;
  try {
    const keep: QueuedRow[] = [];
    for (const item of q) {
      if (Date.now() - item.queuedAt > MAX_AGE_MS) continue;
      // Linha de outro usuário não passa na RLS; mantém até esse usuário voltar.
      if (userId && item.row.user_id !== userId) {
        keep.push(item);
        continue;
      }
      const r = await send(item.table, item.row);
      if (r === "retry") keep.push(item);
    }
    writeQueue(keep);
  } finally {
    flushing = false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flushAttemptQueue());
}

/** Mensagem clara para o aluno a partir de um erro do Supabase/rede. */
export function friendlyError(error: { code?: string; message?: string } | null | undefined): string {
  const msg = (error?.message || "").toLowerCase();
  if (!error?.code && (msg.includes("fetch") || msg.includes("network") || msg.includes("failed") || msg.includes("load"))) {
    return "Sem conexão com a internet. Seus dados NÃO foram salvos. Verifique o Wi-Fi ou os dados móveis e tente de novo.";
  }
  if (error?.code === "PGRST301" || msg.includes("jwt") || error?.code === "401") {
    return "Sua sessão expirou. Seus dados NÃO foram salvos. Saia do portal, entre de novo e tente outra vez.";
  }
  if (error?.code === "42501" || error?.code === "403") {
    return "Sem permissão para salvar. Seus dados NÃO foram salvos. Saia do portal, entre de novo e tente outra vez; se persistir, fale com a coordenação.";
  }
  return `Não foi possível salvar (${error?.message || "erro desconhecido"}). Tente de novo e, se persistir, fale com a coordenação.`;
}

export function logAttendanceAttempt(params: {
  userId: string | undefined;
  lessonId: string;
  cohortId?: string | null;
  attemptId: string;
  outcome: string;
  errorMessage?: string | null;
  distanceMeters?: number;
  accuracyMeters?: number;
}) {
  if (!params.userId) return;
  insertAttempt("attendance_attempts", {
    user_id: params.userId,
    lesson_id: params.lessonId,
    cohort_id: params.cohortId ?? null,
    attempt_id: params.attemptId,
    outcome: params.outcome,
    error_message: params.errorMessage ? params.errorMessage.slice(0, 300) : null,
    distance_meters: params.distanceMeters ?? null,
    accuracy_meters: params.accuracyMeters ?? null,
  });
}

export function logActivityAttempt(params: {
  userId: string | undefined;
  kind: "reading" | "quiz" | "view" | "tcc";
  refId?: string | null;
  cohortId?: string | null;
  attemptId?: string;
  outcome: string;
  errorMessage?: string | null;
}) {
  if (!params.userId) return;
  insertAttempt("activity_attempts", {
    user_id: params.userId,
    kind: params.kind,
    ref_id: params.refId ?? null,
    cohort_id: params.cohortId ?? null,
    attempt_id: params.attemptId ?? null,
    outcome: params.outcome,
    error_message: params.errorMessage ? params.errorMessage.slice(0, 300) : null,
  });
}
