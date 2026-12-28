// Casa Maracuyá · avisos del panel (0052). Solo recibe avisos y abre el panel al tocarlos.
// No guarda páginas en caché: el panel siempre se carga fresco.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Casa Maracuyá", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Casa Maracuyá", {
    body: d.body || "", tag: d.tag, icon: "/favicon-192.png", badge: "/favicon-96.png",
    data: { url: d.url || "/admin" }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/admin", self.location.origin);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/admin")) url.href = new URL("/admin", self.location.origin).href;
  e.waitUntil((async () => {
    const ws = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = ws.find(c => new URL(c.url).pathname.startsWith("/admin"));
    if (w) { await w.focus(); try { await w.navigate(url.href); } catch { w.postMessage({ aviso: url.pathname + url.search }); } return; }
    await self.clients.openWindow(url.href);
  })());
});
