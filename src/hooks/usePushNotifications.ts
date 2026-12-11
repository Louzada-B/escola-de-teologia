import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

// Chave pública VAPID: a da produção, a menos que o ambiente (ex.: staging) defina outra.
// Tem que ser o par da VAPID_PRIVATE_KEY da send-reminders do mesmo ambiente.
const VAPID_PUBLIC_KEY =
  (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ||
  "BPp1QQmJdq77A3OZClICx0U6NPWlj2gOF4jj6x0JQHmOnQJ5HpC1LZ1ts2aS26ID_FrGxpWXc-_1mss1KnMIc2k";

function urlB64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** "Celular · Android", "Computador · Chrome no Windows", "iPhone · portal instalado"… */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "navegador";
  if (isIOS()) return /iPad/.test(ua) ? "iPad · portal instalado" : "iPhone · portal instalado";
  if (/Android/i.test(ua)) return `Celular · Android${isStandalone() ? " · portal instalado" : ` · ${browser}`}`;
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "computador";
  return `Computador · ${browser} no ${os}`;
}

export type OtherDevice = { endpoint: string; label: string; created_at: string; last_used_at: string | null };

/**
 * Notificações no aparelho. Funciona no computador e no Android pelo navegador,
 * sem instalar; no iPhone, só com o portal instalado na tela inicial (limite da Apple).
 */
export function usePushNotifications() {
  const { user } = useAuth();
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscribed, setSubscribed] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [others, setOthers] = useState<OtherDevice[]>([]);
  const hasApi = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const supported = hasApi && (!isIOS() || isStandalone());
  const needsInstall = typeof window !== "undefined" && isIOS() && !isStandalone();

  const refresh = useCallback(async () => {
    if (!user) return;
    let mine: string | null = null;
    if (supported) {
      try {
        setPermission(Notification.permission);
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        mine = sub?.endpoint ?? null;
      } catch {
        /* sem service worker ainda */
      }
    }
    setEndpoint(mine);
    setSubscribed(!!mine);
    const { data } = await supabase
      .from("push_subscriptions")
      .select("endpoint, device_label, created_at, last_used_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    setOthers(
      (data || [])
        .filter((d) => d.endpoint !== mine)
        .map((d) => ({ endpoint: d.endpoint, label: d.device_label || "Aparelho sem nome", created_at: d.created_at, last_used_at: d.last_used_at })),
    );
  }, [user, supported]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function subscribe() {
    if (!user || !supported) return;
    setLoading(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") return;
      const reg = await navigator.serviceWorker.ready;
      // Assinatura antiga (talvez de outra chave VAPID): troca por uma nova.
      const old = await reg.pushManager.getSubscription();
      if (old) {
        await supabase.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", old.endpoint);
        await old.unsubscribe().catch(() => undefined);
      }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY) });
      const key = sub.getKey("p256dh");
      const auth = sub.getKey("auth");
      if (!key || !auth) return;
      await supabase.from("push_subscriptions").upsert(
        {
          user_id: user.id,
          endpoint: sub.endpoint,
          p256dh: btoa(String.fromCharCode(...new Uint8Array(key))),
          auth: btoa(String.fromCharCode(...new Uint8Array(auth))),
          device_label: deviceLabel(),
        },
        { onConflict: "user_id,endpoint" },
      );
      await refresh();
    } finally {
      setLoading(false);
    }
  }

  async function unsubscribe() {
    if (!user || !supported) return;
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await supabase.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      await refresh();
    } finally {
      setLoading(false);
    }
  }

  /** Desliga outro aparelho: apaga a inscrição dele (ele para de receber). */
  async function removeOther(ep: string) {
    if (!user) return;
    await supabase.from("push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", ep);
    setOthers((o) => o.filter((d) => d.endpoint !== ep));
  }

  /** Mostra uma notificação de teste neste aparelho (confere permissão e exibição). */
  async function test() {
    if (!supported || Notification.permission !== "granted") return false;
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification("Notificação de teste", {
      body: "Tudo certo: as notificações do portal chegam neste aparelho.",
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      data: { url: "/dashboard/perfil" },
    });
    return true;
  }

  return { supported, needsInstall, permission, subscribed, endpoint, loading, subscribe, unsubscribe, others, removeOther, test, refresh };
}
