/** Endereço do player embutido (YouTube ou Vimeo); null quando o link é de outro site. */
export function embedUrl(url: string): string | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0`;
  const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

export function hostLabel(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^(www|m)\./, "");
    if (/youtube\.com$|youtu\.be$/.test(host)) return "YouTube";
    if (/vimeo\.com$/.test(host)) return "Vimeo";
    return host;
  } catch {
    return "o site do vídeo";
  }
}
