/** Formatação de datas e horas do jeito que o portal escreve (pt-BR, curto, sem pontos). */

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-10-01" → Date ao meio-dia local (evita virar o dia por fuso). */
export const dateOnly = (d: string) => new Date(`${d}T12:00:00`);

/** "19:30:00" → "19h30" */
export const hm = (t: string | null | undefined) => (t ? t.slice(0, 5).replace(":", "h") : "");

/** "19h30–21h30" ou só "19h30" */
export const timeRange = (start?: string | null, end?: string | null) =>
  start && end ? `${hm(start)}–${hm(end)}` : hm(start);

/** "Quinta-feira, 24 de setembro" */
export const longDay = (d: Date) => `${cap(WEEKDAYS[d.getDay()])}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;

/** "Qui, 01 out" */
export const shortDay = (d: Date) => `${WEEKDAYS_SHORT[d.getDay()]}, ${pad(d.getDate())} ${MONTHS_SHORT[d.getMonth()]}`;

/** "Quinta" / "Sábado" */
export const weekdayName = (d: Date) => cap(WEEKDAYS[d.getDay()].replace("-feira", ""));

/** "24 set" */
export const dayMonth = (d: Date) => `${pad(d.getDate())} ${MONTHS_SHORT[d.getMonth()]}`;

/** "01/10" */
export const ddmm = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;

/** "SET" */
export const monthTag = (d: Date) => MONTHS_SHORT[d.getMonth()].toUpperCase();

/** "18h45" */
export const clock = (d: Date) => `${pad(d.getHours())}h${pad(d.getMinutes())}`;

/** Dias inteiros entre hoje e a data (0 = hoje). */
export function daysFromToday(d: Date, now = new Date()) {
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}

/** "hoje", "amanhã", "em 7 dias" */
export function relativeDays(d: Date, now = new Date()) {
  const n = daysFromToday(d, now);
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  return `em ${n} dias`;
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5 || h >= 18) return "Boa noite";
  if (h < 12) return "Bom dia";
  return "Boa tarde";
}
