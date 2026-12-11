/**
 * Imagens para redes sociais geradas no navegador (canvas), sem serviço externo:
 * - depoimento de um aluno que autorizou a divulgação;
 * - card da turma, só com números (sem nome de ninguém).
 * A prévia na tela é o próprio canvas, então o PNG baixado é exatamente o que se vê.
 */

export type CardFormat = "feed" | "stories";
export const CARD_SIZE: Record<CardFormat, { w: number; h: number; label: string }> = {
  feed: { w: 1080, h: 1350, label: "1080 × 1350 px · Feed" },
  stories: { w: 1080, h: 1920, label: "1080 × 1920 px · Stories" },
};
export const QUOTE_MAX = 180;

const NAVY = "#172440";
const NAVY_TEXT = "#1F3051";
const PAPER = "#F6F4EF";
const GOLD = "#C99A48";
const GOLD_LIGHT = "#D9B26A";
const GOLD_INK = "#8A6420";
const MUTED_DARK = "#9FA8BC";
const MUTED_LIGHT = "#6A7282";
const SANS = "Manrope, system-ui, sans-serif";
const MONO = "'Geist Mono', ui-monospace, monospace";

export async function loadCardFonts() {
  try {
    await Promise.all([
      document.fonts.load(`300 60px Manrope`),
      document.fonts.load(`400 60px Manrope`),
      document.fonts.load(`500 60px Manrope`),
      document.fonts.load(`600 60px Manrope`),
      document.fonts.load(`400 24px 'Geist Mono'`),
    ]);
  } catch {
    /* sem a fonte, o canvas usa a do sistema */
  }
}

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string };

function spacing(ctx: Ctx, px: number) {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
}

function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function brand(ctx: Ctx, x: number, y: number, dark: boolean, second?: string) {
  const color = dark ? GOLD_LIGHT : GOLD_INK;
  ctx.strokeStyle = dark ? GOLD : NAVY_TEXT;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, 76, 76, 12);
  ctx.stroke();
  ctx.fillStyle = dark ? GOLD : NAVY_TEXT;
  ctx.font = `500 34px ${SANS}`;
  spacing(ctx, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("FT", x + 38, y + 40);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  ctx.font = `400 26px ${MONO}`;
  spacing(ctx, 4);
  ctx.fillText("FORMAÇÃO TEOLÓGICA", x + 104, second ? y + 32 : y + 46);
  if (second) {
    ctx.fillStyle = dark ? MUTED_DARK : MUTED_LIGHT;
    ctx.fillText(second.toUpperCase(), x + 104, y + 68);
  }
  spacing(ctx, 0);
}

export function drawTestimonial(canvas: HTMLCanvasElement, o: { format: CardFormat; text: string; sig1: string; sig2: string }) {
  const { w, h } = CARD_SIZE[o.format];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d") as Ctx;
  const pad = 96;
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, w, h);
  brand(ctx, pad, pad, true);

  const len = o.text.trim().length;
  const size = len <= 80 ? 76 : len <= 130 ? 66 : 58;
  ctx.font = `300 ${size}px ${SANS}`;
  spacing(ctx, -1);
  const lines = wrap(ctx, `“${o.text.trim()}”`, w - pad * 2);
  const lh = size * 1.28;
  const blockH = lines.length * lh + 70 + 110;
  let y = Math.max(pad + 220, (h - blockH) / 2 + size * 0.4);
  ctx.fillStyle = "#FFFFFF";
  lines.forEach((l, i) => ctx.fillText(l, pad, y + i * lh));
  y += (lines.length - 1) * lh + 80;

  ctx.fillStyle = GOLD;
  ctx.fillRect(pad, y, 88, 4);
  y += 72;
  spacing(ctx, 0);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `600 40px ${SANS}`;
  ctx.fillText(o.sig1, pad, y);
  ctx.fillStyle = MUTED_DARK;
  ctx.font = `400 24px ${MONO}`;
  spacing(ctx, 2);
  ctx.fillText(o.sig2.toUpperCase(), pad, y + 48);
  spacing(ctx, 0);
}

export function drawCohortCard(
  canvas: HTMLCanvasElement,
  o: { format: CardFormat; cohort: string; headline: string; stats: { value: string; label: string }[] },
) {
  const { w, h } = CARD_SIZE[o.format];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d") as Ctx;
  const pad = 96;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  brand(ctx, pad, pad, false, `${o.cohort} · avaliação do curso`);

  let y = pad + 76 + (o.format === "stories" ? 260 : 150);
  ctx.fillStyle = NAVY_TEXT;
  ctx.font = `400 84px ${SANS}`;
  spacing(ctx, -2);
  const lines = wrap(ctx, o.headline.trim() || " ", w - pad * 2);
  lines.forEach((l, i) => ctx.fillText(l, pad, y + i * 96));
  y += (lines.length - 1) * 96 + 64;
  ctx.fillStyle = "#D8D3C8";
  ctx.fillRect(pad, y, w - pad * 2, 2);
  y += 160;

  // Números em bloco no pé do card: valor grande e legenda embaixo.
  const rowH = o.format === "stories" ? 260 : 230;
  const top = Math.max(y, h - pad - 90 - o.stats.length * rowH + 140);
  o.stats.forEach((s, i) => {
    const sy = top + i * rowH;
    ctx.fillStyle = NAVY_TEXT;
    ctx.font = `500 136px ${SANS}`;
    spacing(ctx, -4);
    ctx.fillText(s.value, pad, sy);
    ctx.fillStyle = MUTED_LIGHT;
    ctx.font = `400 34px ${SANS}`;
    spacing(ctx, 0);
    wrap(ctx, s.label, w - pad * 2)
      .slice(0, 2)
      .forEach((l, j) => ctx.fillText(l, pad, sy + 56 + j * 42));
  });

  ctx.fillStyle = GOLD_INK;
  ctx.font = `400 24px ${MONO}`;
  spacing(ctx, 3);
  ctx.fillText("FORMAÇÃO TEOLÓGICA · BRASA CHURCH", pad, h - pad);
  spacing(ctx, 0);
}

export function downloadCanvas(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "image/png");
}

export const slug = (x: string) =>
  x
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
