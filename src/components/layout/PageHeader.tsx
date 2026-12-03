import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Cabeçalho de página do redesign: rótulo em mono, título forte e uma linha de apoio.
 * O conteúdo à direita (ações) fica alinhado à base do título.
 */
export default function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-6 md:flex-row md:items-end md:justify-between md:gap-10", className)}>
      <div className="flex min-w-0 flex-col gap-2 md:gap-3">
        {eyebrow && (
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">{eyebrow}</span>
        )}
        <h1 className="m-0 text-[30px] font-light leading-[1.1] tracking-[-0.025em] text-foreground md:text-[40px]">
          {title}
        </h1>
        {description && <p className="m-0 text-[15px] text-ink-3 md:text-base">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2.5">{actions}</div>}
    </section>
  );
}

/** Área de conteúdo padrão: respiro do Design (56px no desktop, 20px no celular). */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-8 px-5 pb-10 pt-6 md:gap-10 lg:px-14 lg:pb-16 lg:pt-12", className)}>{children}</div>
  );
}
