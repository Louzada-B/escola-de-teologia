/**
 * Limpa o HTML dos avisos (escrito pela gestão no editor simples) antes de exibir.
 * Mantém só a formatação que o editor produz; remove scripts, estilos, eventos e
 * links que não sejam http(s), mailto ou tel.
 */
const ALLOWED = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "A", "H2", "H3", "BLOCKQUOTE", "DIV", "SPAN"]);
const SAFE_HREF = /^(https?:|mailto:|tel:|\/)/i;

export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = doc.body.firstElementChild as HTMLElement;

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!ALLOWED.has(child.tagName)) {
        if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED"].includes(child.tagName)) {
          child.remove();
          continue;
        }
        // Troca a tag desconhecida pelo seu conteúdo.
        walk(child);
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const keep = child.tagName === "A" && attr.name === "href" && SAFE_HREF.test(attr.value.trim());
        if (!keep) child.removeAttribute(attr.name);
      }
      if (child.tagName === "A") {
        child.setAttribute("target", "_blank");
        child.setAttribute("rel", "noopener noreferrer");
      }
      walk(child);
    }
  };
  walk(root);
  return root.innerHTML;
}

/** Texto puro do HTML, para resumos de uma linha. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|li|div|h\d)>/gi, " </$1>").replace(/<br\s*\/?>/gi, " "), "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}
