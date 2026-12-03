import { useState } from "react";
import { CalendarPlus, ChevronLeft } from "lucide-react";
import SidePanel from "@/components/layout/SidePanel";
import { useInbox, type InboxItem } from "@/contexts/InboxContext";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { sanitizeHtml } from "@/lib/safeHtml";
import { downloadIcs } from "@/lib/ics";
import { clock, dateOnly, dayMonth, hm, weekdayName } from "@/lib/ptDates";
import { cn } from "@/lib/utils";

type Filter = "todos" | "naolidos" | "avisos" | "eventos";
const FILTERS: [Filter, string][] = [
  ["todos", "Todos"],
  ["naolidos", "Não lidos"],
  ["avisos", "Avisos"],
  ["eventos", "Eventos"],
];

const tagOf = (it: InboxItem) => (it.type === "event" ? (it.eventType === "aula_especial" ? "Aula especial" : "Evento") : "Aviso");

const whenOf = (it: InboxItem) =>
  it.type === "event" && it.eventDate ? dayMonth(dateOnly(it.eventDate)) : dayMonth(new Date(it.publishedAt));

function metaOf(it: InboxItem) {
  if (it.type === "event" && it.eventDate) {
    const d = dateOnly(it.eventDate);
    return [`${weekdayName(d)}, ${dayMonth(d)}`, hm(it.startTime), it.location].filter(Boolean).join(" · ");
  }
  const d = new Date(it.publishedAt);
  return `Coordenação · ${dayMonth(d)}, ${clock(d)}`;
}

export default function InboxDrawer() {
  const { items, open, closeInbox, selectedKey, select, markAllRead, unreadCount } = useInbox();
  const { supported, permission, subscribed, loading: pushLoading, subscribe, unsubscribe } = usePushNotifications();
  const [filter, setFilter] = useState<Filter>("todos");

  const selected = items.find((i) => i.key === selectedKey) || null;
  const shown = items.filter((i) =>
    filter === "naolidos" ? !i.read : filter === "avisos" ? i.type === "announcement" : filter === "eventos" ? i.type === "event" : true,
  );

  const pushFooter =
    supported && permission !== "denied" && !selected ? (
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] leading-snug text-ink-4">
          {subscribed ? "Você recebe os avisos neste aparelho." : "Receba os avisos como notificação neste aparelho."}
        </span>
        <button
          type="button"
          onClick={subscribed ? unsubscribe : subscribe}
          disabled={pushLoading}
          className="h-9 shrink-0 rounded-lg border border-input bg-card px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-secondary disabled:opacity-60"
        >
          {pushLoading ? "Aguarde…" : subscribed ? "Desativar" : "Ativar"}
        </button>
      </div>
    ) : undefined;

  return (
    <SidePanel
      open={open}
      onOpenChange={(o) => (o ? undefined : closeInbox())}
      label="Central de avisos"
      width={500}
      footer={pushFooter}
    >
      {!selected ? (
        <div className="flex flex-col gap-[18px]">
          <div className="flex items-end justify-between">
            <h2 className="m-0 text-[30px] font-medium leading-[1.15] tracking-[-0.02em]">Avisos</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="-mr-2.5 h-9 rounded-lg px-2.5 text-[13px] font-medium text-primary transition-colors hover:bg-secondary"
              >
                Marcar todos como lidos
              </button>
            )}
          </div>

          <div role="tablist" aria-label="Filtrar avisos" className="flex flex-wrap gap-1.5">
            {FILTERS.map(([id, label]) => {
              const on = id === filter;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setFilter(id)}
                  className={cn(
                    "flex h-[34px] items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-ink-2 hover:bg-secondary",
                  )}
                >
                  {label}
                  {id === "naolidos" && unreadCount > 0 && (
                    <span className={cn("font-mono text-[11px]", on ? "text-gold-light" : "text-gold-ink")}>{unreadCount}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="-mx-3 flex flex-col">
            {shown.map((it, i) => (
              <button
                key={it.key}
                type="button"
                onClick={() => select(it.key)}
                className={cn(
                  "flex w-full gap-3 rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-secondary",
                  i > 0 && "rounded-none border-t border-line-soft",
                )}
              >
                <span className="w-2 shrink-0 pt-[7px]">
                  {!it.read && <span aria-label="Não lido" className="block h-2 w-2 rounded-full bg-gold" />}
                </span>
                <span className="flex min-w-0 flex-grow flex-col gap-1">
                  <span className="flex justify-between gap-2.5">
                    <span
                      className={cn(
                        "font-mono text-[10.5px] uppercase tracking-[0.08em]",
                        it.type === "event" ? "text-primary" : "text-gold-ink",
                      )}
                    >
                      {tagOf(it)}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">{whenOf(it)}</span>
                  </span>
                  <span className={cn("text-[15px] leading-[1.35]", it.read ? "font-medium text-ink-3" : "font-semibold text-foreground")}>
                    {it.title}
                  </span>
                  {it.excerpt && <span className="line-clamp-2 text-[13.5px] leading-normal text-ink-4">{it.excerpt}</span>}
                </span>
              </button>
            ))}
            {shown.length === 0 && (
              <p className="m-0 px-3 py-7 text-sm text-ink-4">
                {filter === "naolidos" ? "Tudo lido por aqui." : "Nenhum aviso nos últimos 45 dias."}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-[18px]">
          <button
            type="button"
            onClick={() => select(null)}
            className="-ml-1.5 -mt-2 flex h-9 items-center gap-1.5 self-start rounded-lg pl-1.5 pr-2.5 text-[13.5px] text-ink-3 transition-colors hover:bg-secondary"
          >
            <ChevronLeft className="h-4 w-4" />
            Todos os avisos
          </button>
          <div className="flex flex-col gap-2">
            <span
              className={cn(
                "font-mono text-[11px] uppercase tracking-[0.08em]",
                selected.type === "event" ? "text-primary" : "text-gold-ink",
              )}
            >
              {tagOf(selected)}
            </span>
            <h2 className="m-0 text-[26px] font-medium leading-[1.15] tracking-[-0.02em] sm:text-[30px]">{selected.title}</h2>
            <span className="font-mono text-xs text-muted-foreground">{metaOf(selected)}</span>
          </div>
          <div className="h-px bg-line-soft" />
          {selected.type === "announcement" ? (
            <div
              className="aviso-body text-[15.5px] leading-[1.65] text-ink-2"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(selected.html) }}
            />
          ) : (
            selected.html && <p className="m-0 whitespace-pre-line text-[15.5px] leading-[1.65] text-ink-2">{selected.html}</p>
          )}
          {selected.type === "event" && selected.eventDate && (
            <button
              type="button"
              onClick={() =>
                downloadIcs({
                  uid: selected.key,
                  title: selected.title,
                  date: selected.eventDate!,
                  start: selected.startTime,
                  location: selected.location,
                  description: selected.html,
                })
              }
              className="flex h-11 items-center gap-2 self-start rounded-lg border border-primary bg-card px-4 text-sm font-medium text-primary transition-colors hover:bg-secondary"
            >
              <CalendarPlus className="h-4 w-4" />
              Adicionar à minha agenda
            </button>
          )}
        </div>
      )}
    </SidePanel>
  );
}
