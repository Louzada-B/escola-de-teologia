import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Gaveta lateral do redesign (avisos, leitura, questionários). No desktop abre à
 * direita com largura fixa; no celular ocupa a tela inteira. Foco preso, Esc fecha.
 */
export default function SidePanel({
  open,
  onOpenChange,
  label,
  width = 460,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[rgba(22,32,58,0.28)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          style={{ ["--panel-w" as string]: `${width}px` }}
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-card outline-none sm:w-[var(--panel-w)] sm:max-w-[100vw] sm:border-l sm:border-border",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-right-6 data-[state=closed]:slide-out-to-right-6 duration-200",
          )}
        >
          <div className="flex items-center justify-between px-5 pb-2 pt-5 sm:px-8 sm:pt-7">
            <DialogPrimitive.Title className="m-0 font-mono text-[11px] font-normal uppercase tracking-[0.1em] text-gold-ink">
              {label}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Fechar"
              className="-mr-2.5 -mt-2 flex h-10 w-10 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-secondary"
            >
              <X className="h-[18px] w-[18px]" />
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-6 pt-3 sm:px-8">{children}</div>
          {footer && <div className="border-t border-line-soft px-5 py-4 sm:px-8">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
