import { useEffect, useRef } from "react";
import { Bold, Italic, Link2, List } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Editor de texto dos avisos: negrito, itálico, lista e link. Grava HTML simples,
 * que o aluno vê depois de passar por sanitizeHtml. Colar entra como texto puro.
 */
export default function RichEditor({
  value,
  onChange,
  placeholder,
  invalid,
  label,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  invalid?: boolean;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Só reescreve o conteúdo quando o valor muda de fora (trocar de aviso, limpar).
  useEffect(() => {
    const el = ref.current;
    if (el && el.innerHTML !== value) el.innerHTML = value;
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const empty = !(el.textContent || "").trim() && !el.querySelector("li");
    onChange(empty ? "" : el.innerHTML);
  };

  const cmd = (name: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(name, false, arg);
    emit();
  };

  const link = () => {
    const url = window.prompt("Endereço do link (https://…)");
    if (!url) return;
    const clean = url.trim();
    cmd("createLink", /^(https?:|mailto:|tel:)/i.test(clean) ? clean : `https://${clean}`);
  };

  const tools: [string, typeof Bold, () => void][] = [
    ["Negrito", Bold, () => cmd("bold")],
    ["Itálico", Italic, () => cmd("italic")],
    ["Lista", List, () => cmd("insertUnorderedList")],
    ["Link", Link2, link],
  ];

  return (
    <div className={cn("overflow-hidden rounded-lg bg-card", invalid ? "border-[1.5px] border-[#B4552B]" : "border border-input focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15")}>
      <div className="flex gap-1 border-b border-border bg-[#F6F4EF] px-2 py-1.5">
        {tools.map(([name, Icon, run]) => (
          <button
            key={name}
            type="button"
            title={name}
            aria-label={name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
            className="flex h-8 w-8 items-center justify-center rounded text-ink-2 hover:bg-white"
          >
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      <div
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        className="aviso-body min-h-[180px] px-3.5 py-3 text-[15px] leading-[1.6] text-foreground outline-none empty:before:pointer-events-none empty:before:text-ink-4 empty:before:content-[attr(data-placeholder)]"
      />
    </div>
  );
}
