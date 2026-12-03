import { Bell } from "lucide-react";
import { useInbox } from "@/contexts/InboxContext";

/** Sino do topo: mostra quantos avisos não lidos há e abre a Central de avisos. */
export default function NotificationBell() {
  const { unreadCount, openInbox } = useInbox();
  return (
    <button
      type="button"
      onClick={() => openInbox()}
      className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-secondary hover:text-foreground"
      aria-label={unreadCount > 0 ? `Avisos, ${unreadCount} não lidos` : "Avisos"}
    >
      <Bell className="h-[19px] w-[19px]" strokeWidth={1.8} />
      {unreadCount > 0 && (
        <span className="absolute right-1 top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-gold px-1 font-mono text-[10px] font-medium leading-none text-accent-foreground">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      )}
    </button>
  );
}
