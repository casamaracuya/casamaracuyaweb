// Avisos al teléfono (spec docs/specs/avisos-telefono.md · migración 0052).
// · El panel se instala como app: en el teléfono se invita a instalarlo, una sola vez por persona.
// · Abierto desde el ícono, ofrece «Activar avisos»; cada persona elige en su perfil qué avisos recibe.
// · Cada apertura anota el teléfono (instalada o no) para no volver a invitar a quien ya lo tiene.
import { useEffect, useState } from "react";
import { useMC, Icon, Switch, Err } from "./ui.jsx";
import { api } from "../lib/api.js";

// Qué avisos existen y a qué roles les llegan (igual que los triggers de 0052).
export const AVISOS = [
  ["solicitud", "Nueva solicitud de reserva", ["recepcion", "direccion"]],
  ["confirmada", "Reserva confirmada", ["direccion", "recepcion"]],
  ["pago", "Pago registrado o extras cobrados", ["direccion", "recepcion"]],
  ["aprobacion", "Cobro que espera tu aprobación", ["direccion", "admin"]],
  ["ficha", "El huésped firmó la ficha", ["recepcion", "cocina"]],
  ["menu_elegido", "El huésped eligió su menú", ["cocina"]],
  ["menu_por_aprobar", "Menú enviado para aprobar", ["direccion"]],
  ["menu_resuelto", "Menú aprobado o devuelto", ["cocina"]],
  ["tarea", "Tareas para ti o tu área", null],
  ["dano", "Daño reportado", ["mantenimiento", "operaciones", "direccion"]],
  ["resumen", "Resumen del día (7:00 am)", null],
  ["extras", "Extras por cobrar el día de salida", ["recepcion"]],
  ["factura", "Facturas que vencen hoy o mañana", ["direccion", "admin"]],
];
export const avisosDe = roles => AVISOS.filter(([, , rs]) => !rs || rs.some(r => (roles || []).includes(r)));

// ---------- Detectar el teléfono ----------
const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
export function equipoId() { let id = LS("mc-equipo"); if (!id) { id = (crypto.randomUUID?.() || String(Math.random()).slice(2)) ; LS("mc-equipo", id); } return id; }
const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent || "");
export const plataforma = () => /iPhone|iPad|iPod/.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua()) ? "android" : "otro";
export const esMovil = () => plataforma() !== "otro" || /Mobi/.test(ua());
export const esApp = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);
export const soportaAvisos = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const permiso = () => (soportaAvisos() ? Notification.permission : "unsupported");

// El instalador de Android llega antes de que React monte: se guarda aquí.
let instalador = null; const oyentes = new Set();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalador = e; oyentes.forEach(f => f()); });
  window.addEventListener("appinstalled", () => { instalador = null; LS("mc-app-instalada", "1"); oyentes.forEach(f => f()); });
}

async function registroSW() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("/sw-avisos.js", { scope: "/admin" });
}
const b64 = s => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
const subDatos = sub => { const j = sub.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, equipo: equipoId() }; };

// Pide permiso (tiene que ser con un toque), suscribe este teléfono y lo guarda.
export async function activarAvisos(S) {
  if (!soportaAvisos()) throw new Error(plataforma() === "ios" ? "En iPhone, los avisos funcionan con el panel abierto desde el ícono de la pantalla de inicio (iOS 16.4 o más nuevo)." : "Este navegador no recibe avisos.");
  const p = await Notification.requestPermission();
  if (p !== "granted") throw new Error(p === "denied" ? "Los avisos están bloqueados para el panel. Actívalos en los ajustes del teléfono y vuelve a intentar." : "No se activaron los avisos.");
  const llave = await api.llaveAvisos(S);
  if (!llave) throw new Error("Los avisos se están preparando. Intenta de nuevo en un par de minutos.");
  const reg = await registroSW(); await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey) {
    const actual = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (actual !== llave) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(llave) });
  await api.guardarSuscripcion(S, subDatos(sub));
  await api.marcarDispositivo(S, { equipo: equipoId(), plataforma: plataforma(), movil: esMovil(), instalada: esApp(), avisos: true });
}
export async function desactivarAvisos(S) {
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/admin") : null;
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await api.borrarSuscripcion(S, sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  await api.marcarDispositivo(S, { equipo: equipoId(), plataforma: plataforma(), movil: esMovil(), instalada: esApp(), avisos: false });
}

// Se llama una vez al abrir el panel: anota el teléfono y, si ya tenía avisos, renueva la suscripción.
export function useDispositivo(S, me) {
  useEffect(() => {
    if (!me?.id || S.avisosOff == null) return;
    let vivo = true;
    (async () => {
      const app = esApp(); if (app) LS("mc-app-instalada", "1");
      let avisos;
      if (soportaAvisos() && permiso() === "granted") {
        try { const reg = await registroSW(); const sub = await reg?.pushManager.getSubscription();
          if (sub) { await api.guardarSuscripcion(S, subDatos(sub)); avisos = true; } } catch { /* sin conexión: se intenta la próxima vez */ }
      } else if (app && soportaAvisos()) { registroSW().catch(() => {}); }
      if (!vivo) return;
      const p = { equipo: equipoId(), plataforma: plataforma(), movil: esMovil(), instalada: app };
      if (avisos !== undefined) p.avisos = avisos;
      api.marcarDispositivo(S, p).catch(() => {});
      if ((me.roles || []).some(r => r === "direccion" || r === "admin")) api.configurarAvisos(S).catch(() => {});
    })();
    return () => { vivo = false; };
  }, [me?.id, S.avisosOff == null]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Al tocar un aviso con el panel ya abierto, el service worker pide ir a esa dirección.
export function useAbrirAviso(nav) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const f = e => { const u = e.data?.aviso; if (typeof u === "string" && u.startsWith("/admin")) nav(u); };
    navigator.serviceWorker.addEventListener("message", f);
    return () => navigator.serviceWorker.removeEventListener("message", f);
  }, [nav]);
}

// ---------- Tarjeta en Hoy: instalar, y luego activar avisos ----------
const SIETE_DIAS = 7 * 864e5;
export function TarjetaApp() {
  const { S, me, act, toast } = useMC();
  const [, setTic] = useState(0);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { const f = () => setTic(t => t + 1); oyentes.add(f); return () => oyentes.delete(f); }, []);
  if (!me?.id || S.avisosOff == null) return null;
  const app = esApp(), mov = esMovil(), plat = plataforma();
  const yaLaTiene = LS("mc-app-instalada") === "1" || (S.dispositivos || []).some(d => d.who === me.id && d.app);
  const cerrada = Number(LS(`mc-app-cerrada:${me.id}`) || 0);
  const cerrar = () => { LS(`mc-app-cerrada:${me.id}`, String(Date.now())); setTic(t => t + 1); };

  // 1) En el navegador del teléfono, a quien aún no la tiene instalada: invitar.
  if (!app && mov && !yaLaTiene) {
    if (Date.now() - cerrada < SIETE_DIAS) return null;
    const instalar = async () => { if (!instalador) return; instalador.prompt(); const r = await instalador.userChoice.catch(() => null); instalador = null; if (r?.outcome === "accepted") { LS("mc-app-instalada", "1"); toast("Listo: abre el panel desde el ícono para activar los avisos"); } setTic(t => t + 1); };
    return <section className="sec app-card" aria-label="Instalar el panel">
      <div className="app-h"><span className="app-ico"><Icon n="bell" c="s" w="f" /></span><div><b>Instala el panel en tu teléfono</b><p>Ábrelo como una app y recibe un aviso cuando algo te toque: solicitudes, pagos, tareas, menús.</p></div>
        <button type="button" className="app-x press" onClick={cerrar} aria-label="Ahora no"><Icon n="close" c="s" /></button></div>
      {plat === "ios"
        ? <ol className="app-pasos"><li>Toca <b>Compartir</b> <svg className="app-share" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg> abajo en Safari.</li><li>Elige <b>«Agregar a pantalla de inicio»</b>.</li><li>Abre el panel desde el ícono nuevo.</li></ol>
        : instalador ? <div className="btns"><button type="button" className="btn press" onClick={instalar}><Icon n="plus" w="b" />Instalar</button></div>
          : <ol className="app-pasos"><li>Toca el menú <b>⋮</b> del navegador.</li><li>Elige <b>«Instalar app»</b> o <b>«Agregar a pantalla de inicio»</b>.</li><li>Abre el panel desde el ícono nuevo.</li></ol>}
    </section>;
  }
  // 2) Abierto desde el ícono y sin avisos: ofrecer activarlos.
  if (app && soportaAvisos() && permiso() !== "granted") {
    if (permiso() === "denied") return <p className="sec-f app-nota">Los avisos están bloqueados para el panel en este teléfono. Actívalos en los ajustes del teléfono (Notificaciones › Maracuyá).</p>;
    if (Date.now() - cerrada < SIETE_DIAS) return null;
    const activar = async () => { setBusy(true); setErr("");
      try { await activarAvisos(S); await act(async () => {}, "Avisos activados en este teléfono"); } catch (e) { setErr(e.message); }
      setBusy(false); };
    return <section className="sec app-card" aria-label="Activar avisos">
      <div className="app-h"><span className="app-ico"><Icon n="bell" c="s" w="f" /></span><div><b>Activa los avisos</b><p>Te llega un aviso cuando algo te toque, aunque el panel esté cerrado. En tu perfil eliges cuáles.</p></div>
        <button type="button" className="app-x press" onClick={cerrar} aria-label="Ahora no"><Icon n="close" c="s" /></button></div>
      <Err msg={err} />
      <div className="btns"><button type="button" className="btn press" disabled={busy} onClick={activar}><Icon n="bell" w="f" />{busy ? "Activando…" : "Activar avisos"}</button></div>
    </section>;
  }
  return null;
}

// ---------- En el perfil: este teléfono y qué avisos llegan ----------
export function AvisosPerfil() {
  const { S, me, role, act, toast } = useMC();
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (!me?.id || S.avisosOff == null) return null;
  const mio = (S.dispositivos || []).find(d => d.who === me.id && d.equipo === equipoId());
  const activos = soportaAvisos() && permiso() === "granted" && !!mio?.avisos;
  const lista = avisosDe(me.roles?.length ? me.roles : [role]);
  const run = async f => { setBusy(true); setErr(""); try { await f(); await act(async () => {}, null); } catch (e) { setErr(e.message); } setBusy(false); };
  return <section className="sec"><div className="sec-h">Avisos al teléfono</div>
    <div className="group">
      <div className="row"><span className="grow"><span className="t">En este {esMovil() ? "teléfono" : "equipo"}</span>
        <span className="st">{activos ? "Activados" : !soportaAvisos() ? (plataforma() === "ios" && !esApp() ? "Abre el panel desde el ícono de tu pantalla de inicio" : "Este navegador no recibe avisos") : permiso() === "denied" ? "Bloqueados en los ajustes del teléfono" : "Desactivados"}</span></span>
        {soportaAvisos() && permiso() !== "denied" && <button type="button" className={`btn small ${activos ? "plain" : ""} press`} style={{ width: "auto" }} disabled={busy}
          onClick={() => run(async () => { if (activos) { await desactivarAvisos(S); toast("Avisos desactivados en este teléfono"); } else { await activarAvisos(S); toast("Avisos activados"); } })}>{activos ? "Desactivar" : "Activar"}</button>}</div>
      {activos && <button type="button" className="row press" disabled={busy} onClick={() => run(async () => { await api.avisoPrueba(S); toast("En un minuto te llega el aviso de prueba"); })}>
        <span className="grow"><span className="t">Enviarme un aviso de prueba</span><span className="st">Llega en menos de un minuto</span></span><Icon n="chev" c="s chev" /></button>}
    </div>
    <Err msg={err} />
    <div className="group" style={{ marginTop: 12 }}>{lista.map(([k, l]) => <div key={k} className="row"><label className="grow" htmlFor={`av-${k}`}><span className="t">{l}</span></label>
      <Switch id={`av-${k}`} checked={!S.avisosOff.includes(k)} label={l} onChange={v => act(a => a.guardarPreferenciaAviso(k, v), null)} /></div>)}</div>
    <p className="sec-f">Te llegan a todos los teléfonos donde los activaste. Los que hagas tú no te llegan.</p>
  </section>;
}

// ---------- En Equipo: quién tiene el panel instalado y con avisos ----------
export function estadoApp(S, id) {
  const ds = (S.dispositivos || []).filter(d => d.who === id);
  if (ds.some(d => d.avisos)) return { t: "Con avisos", c: "good" };
  if (ds.some(d => d.app)) return { t: "App sin avisos", c: "" };
  return { t: "Sin la app", c: "" };
}
