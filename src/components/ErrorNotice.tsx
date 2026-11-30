import { AlertTriangle, X } from "lucide-react";

/** Aviso de erro fixo na tela (não some sozinho como o toast). */
export default function ErrorNotice({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
      <p className="flex-1 text-foreground">{message}</p>
      <button type="button" onClick={onClose} aria-label="Fechar aviso" className="text-muted-foreground hover:text-foreground">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
