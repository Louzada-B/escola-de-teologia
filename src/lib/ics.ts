/**
 * "Adicionar à minha agenda": gera um arquivo .ics que o celular ou o computador
 * abre no app de calendário do aluno. Não depende de conta Google/Apple.
 */

type IcsEvent = {
  uid: string;
  title: string;
  date: string; // aaaa-mm-dd
  start?: string | null; // HH:MM[:SS]
  end?: string | null;
  location?: string | null;
  description?: string | null;
};

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (date: string, time: string) => `${date.replace(/-/g, "")}T${time.slice(0, 5).replace(":", "")}00`;

function nextDay(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA").replace(/-/g, "");
}

export function downloadIcs(ev: IcsEvent) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const when = ev.start
    ? [
        `DTSTART;TZID=America/Sao_Paulo:${stamp(ev.date, ev.start)}`,
        `DTEND;TZID=America/Sao_Paulo:${stamp(ev.date, ev.end || addHours(ev.start, 2))}`,
      ]
    : [`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${nextDay(ev.date)}`];

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Formacao Teologica//Portal do aluno//PT",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${ev.uid}@formacaoteologica`,
    `DTSTAMP:${now}`,
    ...when,
    `SUMMARY:${esc(ev.title)}`,
    ev.location ? `LOCATION:${esc(ev.location)}` : "",
    ev.description ? `DESCRIPTION:${esc(ev.description)}` : "",
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(ev.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);

  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ev.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "evento"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function addHours(t: string, h: number) {
  const [hh, mm] = t.split(":").map(Number);
  return `${String(Math.min(23, hh + h)).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
