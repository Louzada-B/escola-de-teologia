/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';

// Versão nova assume na hora, sem esperar o aluno fechar todas as abas e o app
// instalado. Sem isso, quem tinha o portal aberto ou instalado continuava com
// a versão antiga em cache depois de uma publicação (visto na virada de 11/12).
self.skipWaiting();
clientsClaim();

// Precache gerado pelo vite-plugin-pwa; apaga o cache das versões anteriores.
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Handler de push notifications
self.addEventListener('push', (event) => {
  let data: Record<string, string> = {};
  try { data = event.data?.json() ?? {}; } catch {}

  const title = data.title || 'Formação Teológica BC';
  const body  = data.body  || 'Você tem uma nova notificação.';
  const icon  = data.icon  || '/pwa-192x192.png';
  const url   = data.url   || '/dashboard';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge: '/pwa-192x192.png',
      data: { url },
      requireInteraction: false,
    })
  );
});

// Ao clicar na notificação, abre a URL correspondente
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/dashboard';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.includes(self.location.origin)) {
          client.focus();
          client.navigate(url);
          return;
        }
      }
      self.clients.openWindow(url);
    })
  );
});
