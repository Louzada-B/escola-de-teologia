import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { htmlToText } from "@/lib/safeHtml";

/**
 * Avisos e eventos do aluno num lugar só (o sino do topo e a faixa "Novo aviso"
 * do Painel abrem a mesma gaveta). A leitura continua em notification_reads.
 */

export type InboxItem = {
  key: string; // `${type}:${id}`, igual ao par source_type/source_id de notification_reads
  id: string;
  type: "announcement" | "event";
  title: string;
  html: string; // aviso: HTML do editor; evento: descrição em texto
  excerpt: string;
  publishedAt: string; // ordenação
  eventDate?: string; // aaaa-mm-dd
  startTime?: string | null;
  location?: string | null;
  eventType?: string | null;
  read: boolean;
};

type InboxCtx = {
  items: InboxItem[];
  unreadCount: number;
  loading: boolean;
  open: boolean;
  selectedKey: string | null;
  openInbox: (key?: string) => void;
  closeInbox: () => void;
  select: (key: string | null) => void;
  markAllRead: () => Promise<void>;
  reload: () => Promise<void>;
};

const Ctx = createContext<InboxCtx | null>(null);

const DAY = 24 * 60 * 60 * 1000;
const isoDate = (d: Date) => d.toLocaleDateString("en-CA");

export function InboxProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const { selectedCohort } = useCohort();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!user) return;
    const now = new Date();
    const since = new Date(now.getTime() - 45 * DAY);
    const isStaff = profile?.role === "admin" || profile?.role === "professor";

    const [annRes, evRes, readRes] = await Promise.all([
      supabase
        .from("announcements")
        .select("id, title, content, scheduled_at, cohort_id")
        .lte("scheduled_at", now.toISOString())
        .gte("scheduled_at", since.toISOString())
        .order("scheduled_at", { ascending: false })
        .limit(30),
      supabase
        .from("calendar_events")
        .select("id, title, description, event_date, event_type, start_time, location, cohort_id, lesson_id, created_at")
        .gte("event_date", isoDate(since))
        .lte("event_date", isoDate(new Date(now.getTime() + 45 * DAY)))
        .order("event_date"),
      supabase.from("notification_reads").select("source_type, source_id").eq("user_id", user.id),
    ]);

    const read = new Set((readRes.data || []).map((r) => `${r.source_type}:${r.source_id}`));
    // Item da turma do aluno: sempre aparece. Item para todas as turmas (sem turma):
    // só se foi publicado depois do início da turma do aluno; sem isso, avisos e
    // eventos gerais antigos apareciam para cada turma nova durante 45 dias.
    const turmaStart = selectedCohort?.start_date ? `${selectedCohort.start_date}T00:00:00` : null;
    const visible = (cohortId: string | null, publishedAt?: string | null) => {
      if (isStaff) return true;
      if (cohortId) return cohortId === selectedCohort?.id;
      if (!turmaStart || !publishedAt) return true;
      return new Date(publishedAt) >= new Date(turmaStart);
    };

    const ann: InboxItem[] = (annRes.data || [])
      .filter((a) => visible(a.cohort_id, a.scheduled_at))
      .map((a) => ({
        key: `announcement:${a.id}`,
        id: a.id,
        type: "announcement",
        title: a.title,
        html: a.content || "",
        excerpt: htmlToText(a.content),
        publishedAt: a.scheduled_at,
        read: read.has(`announcement:${a.id}`),
      }));

    // Aulas comuns também ficam em calendar_events (com lesson_id); elas já aparecem
    // no Painel e no Calendário, então aqui entram só eventos e aulas especiais.
    const ev: InboxItem[] = (evRes.data || [])
      .filter((e) => visible(e.cohort_id, e.created_at) && (!e.lesson_id || e.event_type === "aula_especial"))
      .filter((e) => !e.created_at || new Date(e.created_at) <= now)
      .map((e) => ({
        key: `event:${e.id}`,
        id: e.id,
        type: "event",
        title: e.title,
        html: e.description || "",
        excerpt: (e.description || "").replace(/\s+/g, " ").trim(),
        publishedAt: e.created_at || `${e.event_date}T00:00:00`,
        eventDate: e.event_date,
        startTime: e.start_time,
        location: e.location,
        eventType: e.event_type,
        read: read.has(`event:${e.id}`),
      }));

    setItems([...ann, ...ev].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1)).slice(0, 30));
    setLoading(false);
  }, [user, profile?.role, selectedCohort?.id, selectedCohort?.start_date]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const markRead = useCallback(
    async (keys: string[]) => {
      if (!user || !keys.length) return;
      setItems((prev) => prev.map((i) => (keys.includes(i.key) ? { ...i, read: true } : i)));
      await supabase.from("notification_reads").upsert(
        keys.map((k) => {
          const [source_type, source_id] = k.split(":");
          return { user_id: user.id, source_type, source_id };
        }),
        { onConflict: "user_id,source_type,source_id" },
      );
    },
    [user],
  );

  const select = useCallback(
    (key: string | null) => {
      setSelectedKey(key);
      if (key) {
        const it = items.find((i) => i.key === key);
        if (it && !it.read) void markRead([key]);
      }
    },
    [items, markRead],
  );

  const openInbox = useCallback(
    (key?: string) => {
      setOpen(true);
      select(key ?? null);
    },
    [select],
  );

  const value = useMemo<InboxCtx>(
    () => ({
      items,
      unreadCount: items.filter((i) => !i.read).length,
      loading,
      open,
      selectedKey,
      openInbox,
      closeInbox: () => setOpen(false),
      select,
      markAllRead: () => markRead(items.filter((i) => !i.read).map((i) => i.key)),
      reload,
    }),
    [items, loading, open, selectedKey, openInbox, select, markRead, reload],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useInbox() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useInbox fora do InboxProvider");
  return ctx;
}
