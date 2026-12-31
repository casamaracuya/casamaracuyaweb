import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import "./admin.css";
import { api } from "../lib/api.js";
import { useDispositivo, useAbrirAviso, VentanaApp, Campana } from "./avisos.jsx";
import { descartarBorrador } from "./borrador.jsx";
import { supabase, LINK_TYPE } from "../lib/supabase.js";
import { Login, SetPassword, NoRole, NotConfigured, Splash } from "./Access.jsx";
import { Tour, tourSeen } from "./Tour.jsx";
import { Ctx, Icon } from "./ui.jsx";
import { VIEW_CMP } from "./views.jsx";
import { SHEETS } from "./sheets.jsx";
import { ROLES, VIEWS, TODAY, can, pasada, portalPendiente, menuDe } from "./util.js";

const ROLE_KEY = "mc-role";
const getSaved = () => { try { return localStorage.getItem(ROLE_KEY); } catch { return null; } };
const setSaved = r => { try { localStorage.setItem(ROLE_KEY, r); } catch { /* sin almacenamiento */ } };

export default function AdminApp() {
  useEffect(() => { document.title = "Maracuyá Control"; }, []);
  if (!supabase) return <NotConfigured />;
  return <Panel />;
}

function Panel() {
  const [session, setSession] = useState(undefined);
  // Quien llega desde el correo de invitación o de «olvidé mi contraseña» primero crea su contraseña.
  const [mustSetPw, setMustSetPw] = useState(LINK_TYPE === "invite" || LINK_TYPE === "recovery");
  const [me, setMe] = useState(null);
  const [role, setRoleState] = useState(null);
  const [S, setS] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.session().then(s => setSession(s || null)).catch(e => { setErr(e.message); setSession(null); });
    return api.onAuth((s, event) => {
      setSession(s || null);
      if (event === "PASSWORD_RECOVERY") setMustSetPw(true);
      if (event === "SIGNED_OUT") { setRoleState(null); setS(null); }
    });
  }, []);
  const uid = session?.user?.id;
  useEffect(() => {
    if (!uid) { setMe(null); return; }
    api.me().then(m => {
      setMe(m);
      const saved = getSaved();
      setRoleState(m && m.roles.length ? (m.roles.includes(saved) ? saved : m.roles[0]) : null);
    }).catch(e => setErr(e.message));
  }, [uid]);

  const reload = useCallback(async () => {
    try { setS(await api.load()); } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { if (role) reload(); }, [role, reload]);
  useEffect(() => { if (!role) return; const off = api.subscribe(reload); const t = setInterval(reload, 60000); return () => { off(); clearInterval(t); }; }, [role, reload]);

  const setRole = r => { setSaved(r); setRoleState(r); };

  // La pantalla de carga se queda encima del panel y se desvanece, en vez de cortar de golpe.
  const ready = !!(session && !mustSetPw && me?.roles.length && role && S);
  const [veil, setVeil] = useState("on");
  useEffect(() => {
    if (!ready) { setVeil("on"); return; }
    setVeil("leaving");
    const t = setTimeout(() => setVeil("off"), 700);
    return () => clearTimeout(t);
  }, [ready]);

  // Pantallas que reemplazan todo (entrar, crear contraseña, sin rol).
  if (session === null) return <Login />;
  if (session && mustSetPw) return <SetPassword invite={LINK_TYPE === "invite"} email={session.user?.email} onDone={() => { history.replaceState(null, "", location.pathname); setMustSetPw(false); }} />;
  if (me && !me.roles.length) return <NoRole me={me} />;

  // Mientras carga, la misma pantalla de carga (sin reiniciar su animación) hasta que el panel aparece debajo.
  const label = me ? "Preparando tu día" : "Abriendo la casa";
  return <>
    {ready && <Shell S={S} role={role} setRole={setRole} me={me} setMe={setMe} reload={reload} />}
    {!ready && err ? <Splash key="splash" msg={err} />
      : veil !== "off" && <Splash key="splash" label={label} leaving={veil === "leaving"} />}
  </>;
}

function Shell({ S, role, setRole, me, setMe, reload }) {
  // Quien tiene un gasto fijo a su cargo (0040) ve «Gastos fijos» aunque su rol no lo traiga.
  const R0 = ROLES[role];
  const R = !R0.more.includes("fijos") && (S.fijos || []).some(f => f.resp === me?.id) ? { ...R0, more: [...R0.more, "fijos"] } : R0;
  const nav = useNavigate();
  const params = useParams();
  const allowed = [...R.tabs, ...R.more];
  const view = allowed.includes(params.view) ? params.view : "hoy";
  const [bandEl, setBandEl] = useState(null);
  const [sheet, setSheet] = useState(null); const [sheetOpen, setSheetOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState(""); const toastT = useRef();
  const [scrolled, setScrolled] = useState(false);
  const lastFocus = useRef(null);
  // Recorrido de bienvenida: se abre solo la primera vez que esta persona entra.
  const [tour, setTour] = useState(() => !!me && !tourSeen(me.id));

  useEffect(() => { const f = () => setScrolled(window.scrollY > 44); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [view]);
  useEffect(() => { const f = e => { if (e.key === "Escape") { if (salir) setSalir(false); else pedirCerrar(); } }; document.addEventListener("keydown", f); return () => document.removeEventListener("keydown", f); });

  const toast = useCallback(m => { if (!m) return; setToastMsg(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToastMsg(""), 2600); }, []);
  // Una hoja abierta desde otra recuerda de dónde vino: arriba sale «Volver». Si al terminar se vuelve
  // a abrir la hoja anterior (por ejemplo la reserva después de registrar un pago), se regresa en vez de apilar.
  const pila = useRef([]);
  const igual = (a, b) => a && b && a.type === b.type && (a.props?.id || null) === (b.props?.id || null);
  const openSheet = (type, props = {}) => {
    if (!sheetOpen) { lastFocus.current = document.activeElement; pila.current = []; }
    else if (sheet) { const top = pila.current[pila.current.length - 1];
      if (igual(top, { type, props })) pila.current = pila.current.slice(0, -1); else if (!igual(sheet, { type, props })) pila.current = [...pila.current, { type: sheet.type, props: sheet.props }]; }
    sucio.current = false; setSheet({ type, props, k: Date.now() }); setSheetOpen(true); };
  const volver = () => { sucio.current = false; const top = pila.current[pila.current.length - 1]; if (!top) return; pila.current = pila.current.slice(0, -1); setSheet({ ...top, k: Date.now() }); };
  // 0052: anotar este teléfono, abrir lo que avisa un aviso tocado (?res=…) y los avisos con el panel abierto.
  useDispositivo(S, me);
  useAbrirAviso(nav);
  useEffect(() => { const q = new URLSearchParams(window.location.search); const id = q.get("res");
    if (id && S.reservas.some(r => r.id === id)) { openSheet("res", { id }); q.delete("res"); window.history.replaceState(null, "", window.location.pathname + (q.toString() ? `?${q}` : "")); }
  }, [params.view, S.reservas.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bajar la hoja con el dedo para cerrarla, SOLO desde la barra de arriba (la rayita y el título).
  // Desde el contenido no: al desplazar un formulario se cerraba sin querer y se perdía lo escrito.
  const sheetRef = useRef(null), dragRef = useRef(null), bodyRef = useRef(null);
  const cerrarRef = useRef(null), sucio = useRef(false);
  const [salir, setSalir] = useState(false);
  useEffect(() => {
    const el = sheetRef.current, head = dragRef.current, body = bodyRef.current; if (!el || !head || !body) return;
    let y0 = 0, t0 = 0, dy = 0, activo = false;
    const pd = e => { if (e.button > 0 || e.target.closest("button, a, input")) return; y0 = e.clientY; t0 = Date.now(); dy = 0; activo = true; head.setPointerCapture?.(e.pointerId); };
    const pm = e => { if (!activo) return; e.preventDefault(); dy = Math.max(0, e.clientY - y0); el.style.transition = "none"; el.style.transform = `translateY(${dy}px)`; };
    const pu = () => {
      if (!activo) return; activo = false;
      const v = dy / Math.max(1, Date.now() - t0);
      el.style.transition = "";
      if ((dy > 140 || (dy > 40 && v > 0.7)) && !sucio.current) { el.style.transform = "translateY(105%)"; cerrarRef.current?.(); setTimeout(() => { el.style.transform = ""; }, 500); }
      else { el.style.transform = ""; if (dy > 140 || (dy > 40 && v > 0.7)) cerrarRef.current?.(); }
      dy = 0;
    };
    // Lo que se escribe en la hoja la marca como «con cambios» (para preguntar antes de cerrarla).
    const marca = e => { if (e.target.matches("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select")) sucio.current = true; };
    head.addEventListener("pointerdown", pd); head.addEventListener("pointermove", pm); head.addEventListener("pointerup", pu); head.addEventListener("pointercancel", pu);
    body.addEventListener("input", marca);
    const sucia = () => { sucio.current = true; }; window.addEventListener("mc-hoja-sucia", sucia);
    return () => { head.removeEventListener("pointerdown", pd); head.removeEventListener("pointermove", pm); head.removeEventListener("pointerup", pu); head.removeEventListener("pointercancel", pu);
      body.removeEventListener("input", marca); window.removeEventListener("mc-hoja-sucia", sucia); };
  }, []);
  const closeSheet = () => { sucio.current = false; setSalir(false); setSheetOpen(false); pila.current = []; setTimeout(() => setSheet(null), 450); lastFocus.current?.focus?.(); };
  // Cerrar a pedido de la persona (Cerrar, tocar fuera, Esc o bajar la hoja): si escribió algo, se pregunta antes.
  const pedirCerrar = () => { if (sucio.current) setSalir(true); else closeSheet(); };
  cerrarRef.current = pedirCerrar;

  // Ejecuta una acción de datos, recarga y avisa. Devuelve el mensaje de error (o nada).
  const bound = useMemo(() => new Proxy({}, { get: (_t, k) => (...args) => api[k](S, ...args) }), [S]);
  const act = useCallback(async (fn, msg, opt = {}) => {
    try { await fn(bound); await reload(); if (msg) toast(msg); return null; }
    catch (e) { if (!opt.quiet) toast(e.message); await reload(); return e.message; }
  }, [bound, reload, toast]);

  const badge = v => v === "reservas" && ["direccion","admin","recepcion"].includes(role) ? S.reservas.filter(r => portalPendiente(r)).length : v === "solicitudes" ? S.reservas.filter(r => r.state === "nueva" && !pasada(r)).length : v === "tareas" ? S.tasks.filter(t => t.area === role && !t.done && t.due <= TODAY).length : 0;
  const canMove = can(role, "vender"), canReceive = can(role, "recibir"), canMoney = !!R.money;
  // Registrar pagos: quien ve dinero y Recepción, que cobra lo que acuerda por WhatsApp (0017).
  const canPay = canMoney || role === "recepcion";
  // «Nueva reserva» tiene su propio botón fijo, así que el + de la barra queda para lo demás.
  const plus = { tareas: "newTask", casa: can(role, "afuera") ? "block" : "" }[view];
  const ctx = { S, role, R, me, setRole, act, toast, openSheet, closeSheet, bandEl, canMove, canReceive, canMoney, canPay,
    openTour: () => { closeSheet(); setTour(true); },
    renameMe: name => setMe(m => ({ ...m, name })),
    signOut: async () => { await api.signOut(); location.href = "/admin"; } };
  const V = VIEW_CMP[view];
  const sheetDef = sheet && SHEETS[sheet.type];
  const items = [...R.tabs.filter(t => t !== "mas"), ...R.more];

  return (
    <Ctx.Provider value={ctx}>
      <div className={`app mc ${canPay ? "has-fab" : ""}`}>
        <aside className="side" aria-label="Menú">
          <div className="side-brand"><img src="/logo/logo-claro.svg" alt="Maracuyá" width="110" height="44" /><span>Control</span></div>
          {canPay && <button className="side-new press" onClick={() => openSheet("paid")}><Icon n="plus" c="s" w="b" />Nueva reserva</button>}
          {canMove && <button className="side-doc press" onClick={() => openSheet("budget")}><Icon n="receipt" c="s" />Presupuesto</button>}
          {menuDe(items).map(g => <div key={g.t} className="side-g"><div className="side-h">{g.t}</div>
            {g.items.map(({ v, sub }) => [v, ...sub].map((t, i) => { const b = badge(t); return <Link key={t} className={i ? "side-sub" : undefined} to={`/admin/${t}`} aria-current={t === view ? "page" : undefined}>{!i && <Icon n={t} w={t === view ? "f" : "r"} />}<span>{VIEWS[t]}</span>{b > 0 && <span className="badge">{b}</span>}</Link>; }))}</div>)}
          <div className="side-foot">
            <button className="me press" onClick={() => openSheet("profile")}><span className="avatar m" style={{ background: `var(--r-${role})`, color: `var(--r-${role}-ink)` }}><Icon n={R.icon} w="d" /></span><span><b>{me?.name || R.name}</b><small>{me ? R.name : "Cambiar de perfil"}</small></span></button></div>
        </aside>
        <div className="main">
          <header className={`navbar ${scrolled ? "scrolled" : ""}`}>
            <div className="nb">
              <div className="nb-left">{R.more.includes(view) && <button className="back" onClick={() => nav("/admin/mas")}><Icon n="chevL" c="s" />Más</button>}</div>
              <div className="nb-title">{VIEWS[view]}</div>
              <div className="nb-right">
                {canMove && <button className="icon-btn press nb-doc" onClick={() => openSheet("budget")} aria-label="Hacer un presupuesto" title="Presupuesto"><Icon n="receipt" c="s" /></button>}
                {plus && <button className="icon-btn press" onClick={() => openSheet(plus)} aria-label="Agregar"><Icon n="plus" c="s" /></button>}
                <Campana />
                <button className="avatar-btn press" onClick={() => openSheet("profile")} aria-label={`Perfil: ${R.name}`}><span className="avatar" style={{ background: `var(--r-${role})`, color: `var(--r-${role}-ink)` }}><Icon n={R.icon} c="s" w="d" /></span></button>
              </div>
            </div>
          </header>
          <section className="band" ref={setBandEl} />
          <main className="content wrap"><div className="lift enter" key={view}><V /></div></main>
        </div>
        <nav className="dock" aria-label="Secciones">
          {R.tabs.map(t => { const b = badge(t); const on = t === view || (t === "mas" && R.more.includes(view)); return <Link key={t} className="tab press" to={`/admin/${t}`} aria-current={on ? "page" : undefined}><Icon n={t} w={on ? "f" : "r"} /><span>{VIEWS[t]}</span>{b > 0 && <span className="badge">{b}</span>}</Link>; })}
        </nav>
        {canPay && <button className="fab press" onClick={() => openSheet("paid")}><Icon n="plus" c="s" w="b" />Nueva reserva</button>}
      </div>
      {tour && <Tour uid={me?.id || "anon"} role={role} name={me?.name} onClose={() => setTour(false)} />}
      {!tour && <VentanaApp />}
      {salir && <div className="vapp-fondo" role="presentation" onClick={() => setSalir(false)}><div className="vapp" role="alertdialog" aria-modal="true" aria-labelledby="salir-t" onClick={e => e.stopPropagation()}>
        <p id="salir-t" className="vapp-t">¿Salir sin guardar?</p>
        <p className="vapp-s">Lo que escribiste en esta hoja se pierde.</p>
        <div className="vapp-btns"><button type="button" className="press" autoFocus onClick={() => setSalir(false)}>Seguir aquí</button>
          <button type="button" className="press vapp-peligro" onClick={() => { descartarBorrador(); closeSheet(); }}>Salir sin guardar</button></div></div></div>}
      <div className={`scrim ${sheetOpen ? "open" : ""}`} onClick={pedirCerrar} />
      <section ref={sheetRef} className={`sheet ${sheetOpen ? "open" : ""} ${sheet?.type === "budget" ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
        <div className="sheet-drag" ref={dragRef}><div className="grabber" aria-hidden="true" />
        <div className="sheet-bar"><div className="l">{pila.current.length > 0 ? <button onClick={volver} className="volver"><Icon n="chevL" c="s" />Volver</button> : <button onClick={pedirCerrar}>Cerrar</button>}</div><h2 id="sheetTitle">{sheetDef ? (typeof sheetDef[0] === "function" ? sheetDef[0](sheet.props || {}, S) : sheetDef[0]) : ""}</h2><div className="r">{pila.current.length > 0 && <button onClick={closeSheet}>Cerrar</button>}</div></div></div>
        <div className="sheet-body" ref={bodyRef}>{sheetDef && (() => { const C = sheetDef[1]; return <C key={sheet.k} {...sheet.props} />; })()}</div>
      </section>
      <div className={`toast ${toastMsg ? "show" : ""}`} role="status" aria-live="polite"><Icon n="check" w="b" /><span>{toastMsg}</span></div>
    </Ctx.Provider>
  );
}

