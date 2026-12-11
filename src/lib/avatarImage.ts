// Prepara a foto de perfil antes do envio: recorte quadrado no centro e
// redução para AVATAR_SIZE px, em etapas (metade por vez), com suavização alta.
// Sem isso, a foto subia do tamanho da câmera e o navegador a encolhia de uma
// vez até o círculo de 34 px do menu, o que deixava a imagem serrilhada.
// 320 px cobre o maior círculo (104 px) em telas de densidade 3x.

export const AVATAR_SIZE = 320;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler a imagem."));
    };
    img.src = url;
  });
}

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Seu navegador não conseguiu processar a imagem.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return [c, ctx];
}

export async function prepareAvatar(file: File): Promise<Blob> {
  const img = await loadImage(file);
  // O navegador já aplica a rotação do EXIF ao desenhar a imagem.
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  if (!side) throw new Error("Imagem vazia.");
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;

  // Recorte quadrado, no tamanho original.
  let size = side;
  let [cur, ctx] = canvasOf(size, size);
  ctx.fillStyle = "#ffffff"; // PNG transparente vira fundo branco no JPEG
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  // Reduz pela metade até chegar perto do tamanho final, depois o ajuste exato.
  while (size / 2 >= AVATAR_SIZE) {
    const next = Math.round(size / 2);
    const [c2, ctx2] = canvasOf(next, next);
    ctx2.drawImage(cur, 0, 0, size, size, 0, 0, next, next);
    cur = c2;
    ctx = ctx2;
    size = next;
  }
  const out = Math.min(size, AVATAR_SIZE);
  if (out !== size) {
    const [c3, ctx3] = canvasOf(out, out);
    ctx3.drawImage(cur, 0, 0, size, size, 0, 0, out, out);
    cur = c3;
  }

  return new Promise((resolve, reject) => {
    cur.toBlob((b) => (b ? resolve(b) : reject(new Error("Não foi possível gerar a foto."))), "image/jpeg", 0.9);
  });
}
