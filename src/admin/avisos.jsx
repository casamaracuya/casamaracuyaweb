// Avisos al teléfono (spec docs/specs/avisos-telefono.md · migración 0052).
// · El panel se instala como app: en el teléfono se invita a instalarlo, una sola vez por persona.
// · Abierto desde el ícono, ofrece «Activar avisos»; cada persona elige en su perfil qué avisos recibe.
// · Cada apertura anota el teléfono (instalada o no) para no volver a invitar a quien ya lo tiene.
import { useEffect, useState } from "react";
import { useMC, Icon, Switch, Err } from "./ui.jsx";
import { useNavigate } from "react-router-dom";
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
  // Si el navegador ofrece instalar, es que en este teléfono NO está instalada (por ejemplo, la borraron).
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalador = e; try { localStorage.removeItem("mc-app-visto"); } catch { /* sin almacenamiento */ } oyentes.forEach(f => f()); });
  window.addEventListener("appinstalled", () => { instalador = null; LS("mc-app-visto", String(Date.now())); oyentes.forEach(f => f()); });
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
      const app = esApp(); if (app) LS("mc-app-visto", String(Date.now()));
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

// ---------- Ventana al entrar: instalar, y luego permitir avisos ----------
// Se ve como el aviso de permiso del teléfono: una pregunta y dos botones. El teléfono solo deja abrir
// su instalador o su permiso después de un toque de la persona, por eso primero sale esta ventana.
const SIETE_DIAS = 7 * 864e5;
let vistaEnSesion = false, forzar = false;
// Desde el perfil: «Instalar el panel en este teléfono» abre la ventana aunque se haya dicho «Ahora no».
export function abrirVentanaApp() { forzar = true; vistaEnSesion = false; oyentes.forEach(f => f()); }
export function VentanaApp() {
  const { S, me, act, toast } = useMC();
  const [, setTic] = useState(0);
  const [pasos, setPasos] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [cerrada, setCerrada] = useState(vistaEnSesion);
  useEffect(() => { const f = () => { if (forzar) setCerrada(false); setTic(t => t + 1); }; oyentes.add(f); return () => oyentes.delete(f); }, []);
  if (cerrada || !me?.id || S.avisosOff == null) return null;
  const app = esApp(), mov = esMovil(), plat = plataforma();
  // ¿Ya la tiene? Si el navegador ofrece instalar, no. Si no, sí cuando la abrió desde el ícono en los últimos 14 días
  // (en este teléfono o, en iPhone, en cualquiera suyo): si la borró, a los 14 días se le vuelve a invitar.
  const reciente = t => t && Date.now() - t < 14 * 864e5;
  const yaLaTiene = !instalador && (reciente(Number(LS("mc-app-visto") || 0)) || (S.dispositivos || []).some(d => d.who === me.id && reciente(d.vistoApp)));
  const pospuesta = Date.now() - Number(LS(`mc-app-cerrada:${me.id}`) || 0) < SIETE_DIAS;
  const ahoraNo = () => { LS(`mc-app-cerrada:${me.id}`, String(Date.now())); vistaEnSesion = true; forzar = false; setCerrada(true); };
  const listo = () => { vistaEnSesion = true; forzar = false; setCerrada(true); };

  let modo = null;
  if (!app && mov && (forzar || (!yaLaTiene && !pospuesta))) modo = "instalar";
  else if (app && soportaAvisos() && permiso() === "default" && !pospuesta) modo = "avisos";
  if (!modo) return null;

  const instalar = async () => {
    if (instalador) { instalador.prompt(); const r = await instalador.userChoice.catch(() => null); instalador = null;
      if (r?.outcome === "accepted") { LS("mc-app-visto", String(Date.now())); toast("Listo: abre el panel desde el ícono nuevo"); listo(); } else setTic(t => t + 1); return; }
    setPasos(true);
  };
  const permitir = async () => { setBusy(true); setErr("");
    try { await activarAvisos(S); await act(async () => {}, "Avisos activados en este teléfono"); listo(); } catch (e) { setErr(e.message); }
    setBusy(false); };

  return <div className="vapp-fondo" role="presentation">
    <div className="vapp" role="dialog" aria-modal="true" aria-labelledby="vapp-t">
      <div className="vapp-ico"><Icon n="bell" c="m" w="f" /></div>
      {modo === "instalar" ? <>
        <p id="vapp-t" className="vapp-t">¿Instalar <b>Maracuyá</b> en tu teléfono?</p>
        <p className="vapp-s">Ábrelo como una app y recibe un aviso cuando algo te toque.</p>
        {pasos && <ol className="vapp-pasos">{plat === "ios"
          ? <><li>Toca <b>Compartir</b> <svg className="app-share" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg> abajo en Safari.</li><li>Elige <b>«Agregar a pantalla de inicio»</b>.</li><li>Abre el panel desde el ícono nuevo.</li></>
          : <><li>Toca el menú <b>⋮</b> del navegador.</li><li>Elige <b>«Instalar app»</b> o <b>«Agregar a pantalla de inicio»</b>.</li><li>Abre el panel desde el ícono nuevo.</li></>}</ol>}
        <div className="vapp-btns">
          {pasos ? <button type="button" className="press" onClick={listo}>Entendido</button> : <button type="button" className="press" onClick={instalar}>Instalar</button>}
          <button type="button" className="press" onClick={ahoraNo}>Ahora no</button>
        </div>
      </> : <>
        <p id="vapp-t" className="vapp-t">¿Permitir que <b>Maracuyá</b> te envíe avisos?</p>
        <p className="vapp-s">Solicitudes, pagos, tareas y menús, aunque el panel esté cerrado. En tu perfil eliges cuáles.</p>
        {err && <p className="vapp-err" role="alert">{err}</p>}
        <div className="vapp-btns">
          <button type="button" className="press" disabled={busy} onClick={permitir}>{busy ? "Activando…" : "Permitir"}</button>
          <button type="button" className="press" onClick={ahoraNo}>Ahora no</button>
        </div>
      </>}
    </div>
  </div>;
}

// ---------- En el perfil: este teléfono y qué avisos llegan ----------
export function AvisosPerfil() {
  const { S, me, role, act, toast, closeSheet } = useMC();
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
      {esMovil() && !esApp() && <button type="button" className="row press" onClick={() => { closeSheet(); abrirVentanaApp(); }}>
        <span className="grow"><span className="t">Instalar el panel en este teléfono</span><span className="st">Para abrirlo como una app y recibir los avisos</span></span><Icon n="chev" c="s chev" /></button>}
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

// ---------- La campanita (0054): los avisos también dentro del panel ----------
const ICONO = { solicitud: "reservas", confirmada: "check", pago: "pagos", aprobacion: "alert", ficha: "huespedes", menu_elegido: "chef",
  menu_por_aprobar: "chef", menu_resuelto: "chef", tarea: "tareas", dano: "wrench", resumen: "sun", extras: "receipt", factura: "money", prueba: "bell" };
const hora = t => new Date(t).toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" });
function cuando(t) {
  const d = new Date(t), hoy = new Date(); const dia = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((dia(hoy) - dia(d)) / 864e5);
  return n === 0 ? "Hoy" : n === 1 ? "Ayer" : d.toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" }).replace(/^./, c => c.toUpperCase());
}
export const nuevosAvisos = S => (S.misAvisos || []).filter(a => a.nuevo).length;

export function Campana() {
  const { S, openSheet } = useMC();
  if (S.misAvisos == null) return null;
  const n = nuevosAvisos(S);
  return <button className="icon-btn press campana" onClick={() => openSheet("avisos")} aria-label={n ? `Avisos: ${n} nuevos` : "Avisos"} title="Avisos">
    <Icon n="bell" c="s" w={n ? "f" : "r"} />{n > 0 && <span className="campana-n" aria-hidden="true">{n > 9 ? "9+" : n}</span>}</button>;
}

export function AvisosSheet() {
  const { S, act, closeSheet } = useMC();
  const nav = useNavigate();
  const [nuevos] = useState(() => new Set((S.misAvisos || []).filter(a => a.nuevo).map(a => a.id)));
  // Al abrir quedan vistos (el numerito baja); los que eran nuevos se siguen marcando mientras está abierta.
  useEffect(() => { if (nuevos.size) act(a => a.marcarAvisosVistos(), null, { quiet: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const xs = S.misAvisos || [];
  const ir = a => { closeSheet(); if (a.url && a.url.startsWith("/admin")) setTimeout(() => nav(a.url), 60); };
  if (!xs.length) return <div className="avs-vacio"><span className="app-ico"><Icon n="bell" c="s" w="f" /></span>
    <b>Sin avisos por ahora</b><p>Aquí verás las solicitudes, pagos, tareas y menús que te tocan.</p></div>;
  const grupos = []; xs.forEach(a => { const g = cuando(a.at); const last = grupos[grupos.length - 1]; if (last && last.g === g) last.xs.push(a); else grupos.push({ g, xs: [a] }); });
  return <>
    {grupos.map(({ g, xs }) => <section key={g} className="sec"><div className="sec-h">{g}</div><div className="group inset-ico">{xs.map(a =>
      <button key={a.id} type="button" className={`row press avs-row ${nuevos.has(a.id) ? "nuevo" : ""}`} onClick={() => ir(a)}>
        <span className="ico"><Icon n={ICONO[a.tipo] || "bell"} c="s" /></span>
        <span className="grow"><span className="t">{a.title}</span>{a.body && <span className="st">{a.body}</span>}</span>
        <span className="avs-h">{nuevos.has(a.id) && <span className="avs-punto" aria-label="Nuevo" />}{hora(a.at)}</span></button>)}</div></section>)}
    <p className="sec-f">Se guardan los avisos del último mes. En Mi perfil eliges cuáles te llegan.</p>
  </>;
}
