import { CotizarBs } from "./bs.jsx";
import HoyDireccion from "./hoydir.jsx";
import { Gastos } from "./gastos.jsx";
import { Inventario, Despensa, areasDe, porAcabarse, AREAS_INV, tocaContar, rutaInv } from "./inventario.jsx";
import { Nomina, Fijos, porPagar, estadoFijo, sueldoPeriodo } from "./nomina.jsx";
import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { MenuStudio } from "./docs.jsx";
import { Recetario, MenuPlan, porAprobar, estadoMenu } from "./menuestadia.jsx";
import { abiertas as cxpAbiertas, faltaDe, venceTxt } from "./cxp.jsx";
import { histLine } from "./cobros.jsx";
import { Flujo, avisoFlujo } from "./flujo.jsx";
import { Rentabilidad } from "./rentabilidad.jsx";
import { contarSolicitudesViejas } from "../lib/api.js";
import { useMC, Icon, Pill, Empty, Head, ResRow, TaskRow, Seg, Chips, Switch, myTasks, usePages, Pager } from "./ui.jsx";
import { estadoApp } from "./avisos.jsx";
import { PresentacionPDF } from "./presentacion.jsx";
import { PreciosExtras, enCasa as enCasaHoy, faltaExtras, PUEDEN_ANOTAR, VEN_CUENTA, money as moneyX } from "./extras.jsx";
import { T0, TODAY, MES, MESL, DIAL, ROLES, VIEWS, menuDe, AREAS, AREAS_NUEVAS, AREA_C, AMBITOS, can, FLOW, STATE, HOLDS, OCUPA, SOLICITUD, ARCHIVO, pasada, portalPendiente, cupo, RESPONDER_H, SEGUIR_D, horasDesde, ultimaActividad, pideSeguimiento, PLAN, ROOM_ST, ROOM_LB, SEASONS, SEASON_DESC, RATE_KIND, HIGH, highRanges, BASE_GUESTS, MIN_ALTA, SOLD, season, nightsList, nextBirthday, birthdaysIn, fdate,
  parse, isoOf, addDays, diff, frange, rel, money, ago, left, nights, monthStats, initials, quienCuando } from "./util.js";

// Para buscar sin importar tildes ni mayúsculas.
const norm = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const Buscar = ({ q, setQ, label, ph }) => <label className="search" style={{ marginBottom: 12 }}><Icon n="search" c="s" /><span className="sr">{label}</span><input className="field-in" type="search" style={{ textAlign: "left", color: "var(--ink)" }} placeholder={ph} value={q} onChange={e => setQ(e.target.value)} autoComplete="off" /></label>;

const L = ({ to, children, className }) => <Link className={className} to={`/admin/${to}`}>{children}</Link>;

/* ---------- HOY ---------- */
export function Hoy() {
  const { S, role, R, me, openSheet } = useMC();
  const h = new Date().getHours(); const hi = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
  const d = new Date();
  const act = S.reservas;
  const enCasa = act.find(r => r.state === "casa");
  const nextIn = act.filter(r => ["confirmada","pre"].includes(r.state) && r.in >= TODAY).sort((a, b) => a.in < b.in ? -1 : 1)[0];
  const nuevas = act.filter(r => r.state === "nueva" && !pasada(r)), pres = act.filter(r => r.state === "pre" && !pasada(r));
  const mt = myTasks(S, role).filter(t => t.due <= TODAY); const pend = mt.filter(t => !t.done).length;
  const m = monthStats(S, T0.getFullYear(), T0.getMonth());
  const G = id => S.guests[id] || {};
  const st = (n, l, to) => <L className="stat press" to={to}><b>{n}</b><span>{l}</span></L>;
  let stats = null;
  if (role === "direccion") stats = <>{st(<>{m.occ}<small>%</small></>, `ocupación de ${MESL[T0.getMonth()]}`, "reportes")}{st(money(m.cash), "cobrado este mes", "pagos")}{st(nuevas.length, nuevas.length === 1 ? "solicitud nueva" : "solicitudes nuevas", "solicitudes")}</>;
  const llegan7 = act.filter(r => r.state === "confirmada" && r.in >= TODAY && r.in <= addDays(TODAY, 7)).length;
  const conSaldo = act.filter(r => ["confirmada","casa"].includes(r.state) && (r.total || 0) > (r.paid || 0)).length;
  if (role === "recepcion") stats = <>{st(llegan7, llegan7 === 1 ? "llega esta semana" : "llegan esta semana", "calendario")}{st(conSaldo, conSaldo === 1 ? "debe saldo" : "deben saldo", "reservas")}{st(act.filter(r => r.state === "casa" && r.out === TODAY).length, "salen hoy", "reservas")}</>;
  if (role === "admin") { const yr = S.payments.filter(p => p.date.startsWith(String(T0.getFullYear()))).reduce((s, p) => s + p.amount, 0); stats = <>{st(money(m.cash), "cobrado este mes", "pagos")}{st(money(yr), `ingresos de ${T0.getFullYear()}`, "reportes")}{st(conSaldo, conSaldo === 1 ? "debe saldo" : "deben saldo", "reservas")}</>; }
  if (role === "cocina") { const al = act.filter(r => HOLDS.includes(r.state) && r.out >= TODAY).flatMap(r => G(r.g).allergies || []); stats = <>{st(enCasa ? enCasa.people : 0, "personas en casa", "cocina")}{st(al.length, al.length === 1 ? "alergia a cuidar" : "alergias a cuidar", "cocina")}{st(S.shopping.filter(s => !s.done).length, "cosas por comprar", "cocina")}</>; }
  if (role === "limpieza") { const ready = S.rooms.filter(x => ["lista","revisada"].includes(x.state)).length; stats = <>{st(<>{ready}<small>/{S.rooms.length}</small></>, "espacios listos", "casa")}{st(S.rooms.length - ready, "por limpiar", "casa")}{st(pend, "tareas de hoy", "tareas")}</>; }
  if (role === "operaciones") { const hoyLlegan = act.filter(r => ["confirmada","casa"].includes(r.state) && r.in === TODAY).length; stats = <>{st(hoyLlegan, hoyLlegan === 1 ? "grupo llega hoy" : "grupos llegan hoy", "calendario")}{st(S.tasks.filter(t => !t.done && t.due <= TODAY).length, "tareas del equipo hoy", "tareas")}{st(S.shopping.filter(s => !s.done).length, "cosas por comprar", "cocina")}</>; }
  if (role === "servicio") { const ready = S.rooms.filter(x => ["lista","revisada"].includes(x.state)).length; stats = <>{st(enCasa ? enCasa.people : 0, "personas en casa", "huespedes")}{st(<>{ready}<small>/{S.rooms.length}</small></>, "espacios listos", "casa")}{st(pend, "tareas de hoy", "tareas")}</>; }
  if (role === "calidad") { const rojos = (S.audits || []).filter(a => a.level === "rojo").length; stats = <>{st(S.rooms.filter(x => x.state === "revisada").length, "espacios revisados", "casa")}{st(S.tasks.filter(t => !t.done && t.due < TODAY).length, "tareas atrasadas", "tareas")}{st(rojos, rojos === 1 ? "semáforo en rojo" : "semáforos en rojo", "tareas")}</>; }
  if (role === "mantenimiento") stats = <>{st(S.tasks.filter(t => t.area === "mantenimiento" && !t.done).length, "tareas abiertas", "tareas")}{st(S.tasks.filter(t => t.area === "mantenimiento" && t.damage && !t.done).length, "daños reportados", "tareas")}{st(S.blocks.length, "fechas bloqueadas", "casa")}</>;

  let feature = null;
  if (role === "admin") {
    if (false) feature = <section className="sec"><div className="sec-h"><h2>Esperan el pago</h2><L to="pagos">Ver ingresos</L></div><div className="group res">{pres.slice(0, 3).map(r => <ResRow key={r.id} r={r} extra={r.hold ? <span className="st" style={{ color: "var(--ink)", fontWeight: 800 }}>Vence en {left(r.hold)}</span> : null} />)}</div></section>;
  } else {
    const r = (role === "cocina" && enCasa) ? enCasa : nextIn;
    if (r) { const g = G(r.g);
      feature = <section className="sec"><button className="card feature press" onClick={() => openSheet("res", { id: r.id })}>
        <span className="ph"><img src={r.state === "casa" ? "/fotos/sala-frente-al-mar.webp" : "/fotos/hab-maracuya.webp"} alt="" /><span className="over"><span className="pill light"><Icon n="door" c="xs" w="f" /> {r.state === "casa" ? "En casa ahora" : `Llegan ${rel(r.in)}`}</span></span></span>
        <span className="fb"><span className="lbl">{r.state === "casa" ? "Ahora en la casa" : "Próxima llegada"}</span><h3>{g.name}</h3>
          <span className="meta"><span><Icon n="calendario" c="s" />{frange(r.in, r.out)}</span><span><Icon n="huespedes" c="s" />{r.people} personas</span><span><Icon n="cocina" c="s" />{PLAN[r.plan].short}</span>{r.pet && <span><Icon n="paw" c="s" />Mascota</span>}</span>
          <span className="tags">{(g.allergies || []).map(a => <span key={a} className="tag warn"><Icon n="alert" c="xs" w="f" />{a}</span>)}{g.celebra && <span className="tag gold"><Icon n="gift" c="xs" w="f" />{g.celebra}</span>}{g.kite && <span className="tag"><Icon n="wind" c="xs" />Kite</span>}{(g.likes || []).slice(0, 2).map(x => <span key={x} className="tag">{x}</span>)}</span>
        </span></button></section>;
    }
  }

  const al = []; const see = x => x.includes(role);
  // Las solicitudes (quien pidió fechas y no pagó) ya no se muestran a nadie: quedan guardadas en la base
  // y la casa las atiende por WhatsApp. Dirección tampoco ve portal ni cumpleaños (spec gastos).
  const dir = role === "direccion", seeR = x => see(x) && !dir, sinSol = () => false;
  const res = id => () => openSheet("res", { id });
  // Solicitudes sin respuesta: la que más espera primero; en rojo si pasó de 12 horas (0019).
  if (sinSol()) nuevas.slice().sort((a, b) => a.created - b.created).forEach(r => { const h = horasDesde(r.created), late = h >= RESPONDER_H;
    al.push({ i: late ? "alert" : "chat", c: late ? "rgba(190,84,56,.2)" : "var(--s-nueva-bg)", k: late ? "var(--ink)" : "var(--s-nueva-ink)", t: late ? `${G(r.g).name}: ${Math.floor(h)} h sin respuesta` : `${G(r.g).name} pidió fechas`, s: `${frange(r.in, r.out)} · ${r.people} pers. · llegó por ${r.channel}`, on: res(r.id) }); });
  if (sinSol()) S.reservas.filter(r => pideSeguimiento(S, r)).forEach(r => al.push({ i: "clock", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Hacer seguimiento: ${G(r.g).name}`, s: `${Math.floor(horasDesde(ultimaActividad(S, r)) / 24)} días sin novedad · ${frange(r.in, r.out)}`, on: res(r.id) }));
  // Portal «Mi reserva» (0020): el acceso que falta enviar, la ficha que no han llenado y la que acaban de firmar.
  if (seeR(["direccion","recepcion","admin"])) S.reservas.filter(r => portalPendiente(r)).sort((a, b) => a.in < b.in ? -1 : 1).forEach(r => {
    const enviar = portalPendiente(r) === "enviar", d = diff(TODAY, r.in), cuando = d === 0 ? "llega hoy" : d === 1 ? "llega mañana" : `llega en ${d} días`;
    al.push({ i: enviar ? "chat" : "alert", c: enviar ? "var(--s-nueva-bg)" : "var(--s-pre-bg)", k: enviar ? "var(--s-nueva-ink)" : "var(--s-pre-ink)",
      t: enviar ? `Falta enviar el acceso a ${G(r.g).name}` : `${G(r.g).name} no ha llenado la ficha`,
      s: enviar ? `${frange(r.in, r.out)} · para que llene la ficha en Mi reserva` : `${cuando} · ${(r.ficha.parts || []).length ? `va por ${(r.ficha.parts || []).length} de 5 partes` : "no la ha empezado"} · reenvíale el acceso`, on: res(r.id) }); });
  if (seeR(["direccion","recepcion","admin"])) S.reservas.filter(r => r.ficha?.origin === "cliente" && r.ficha.signed && Date.now() - r.ficha.signed < 48 * 36e5 && r.in >= TODAY).forEach(r =>
    al.push({ i: "check", c: "var(--good-bg)", k: "var(--good)", t: `${G(r.g).name} llenó y firmó la ficha`, s: `${frange(r.in, r.out)} · ya está en su reserva`, on: res(r.id) }));
  if (see(["direccion","admin"])) (S.approvals || []).filter(a => a.state === "pendiente").forEach(a => { const r = S.reservas.find(x => x.id === a.res);
    al.push({ i: "alert", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Cobro por aprobar: ${r ? G(r.g).name : "reserva"}`, s: a.detail, on: () => openSheet("aprob", { id: a.id }) }); });
  if (sinSol()) pres.forEach(r => al.push(r.paid > 0
    ? { i: "clock", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `${G(r.g).name} abonó ${money(r.paid)} · faltan ${money(Math.max(0, (r.total || 0) - r.paid))} para confirmar`, s: `${frange(r.in, r.out)} · registra el resto del pago o cancela la reserva`, on: res(r.id) }
    : { i: "clock", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `${G(r.g).name}: las fechas apartadas vencen en ${left(r.hold)}`, s: "Si no paga, las fechas se liberan solas", on: res(r.id) }));
  // Se olvidó marcar la llegada o cerrar la salida: sin esto no salen las tareas de salida ni la reseña.
  if (see(["direccion","recepcion","admin","operaciones"])) act.filter(r => r.state === "confirmada" && r.in < TODAY).forEach(r => al.push({ i: "alert", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `${G(r.g).name} debía llegar ${rel(r.in)}`, s: "Si ya están en la casa, toca «Ya llegaron». Si no vinieron, cancela la reserva", on: res(r.id) }));
  if (see(["direccion","recepcion","admin","operaciones"])) act.filter(r => r.state === "casa" && r.out < TODAY).forEach(r => al.push({ i: "out", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `${G(r.g).name} salió ${rel(r.out)}: falta cerrar la cuenta`, s: "Toca «Cerrar la cuenta y despedir» para que salgan las tareas de salida y el mensaje de reseña", on: res(r.id) }));
  // Semáforo en rojo: aviso inmediato a la CEO (y a Calidad, que lo registró).
  if (see(["direccion","calidad"])) (S.audits || []).filter(a => a.level === "rojo").forEach(a => { const r = act.find(x => x.id === a.res); if (r && r.out >= addDays(TODAY, -7))
    al.push({ i: "alert", c: "var(--danger-bg)", k: "var(--danger)", t: `Semáforo en rojo: ${AMBITOS[a.area]?.name || a.area}`, s: `${G(r.g).name}${a.note ? ` · ${a.note}` : ""}`, on: res(r.id) }); });
  if (see(["operaciones","servicio","calidad"])) act.filter(r => ["confirmada","casa"].includes(r.state) && r.in === TODAY).forEach(r => al.push({ i: "door", c: "var(--s-confirmada-bg)", k: "var(--s-confirmada-ink)", t: `Hoy llega ${G(r.g).name}`, s: `${r.people} personas${r.ficha?.arrival ? ` · llegada estimada ${r.ficha.arrival}` : " · check-in desde las 3:00 PM"}`, on: res(r.id) }));
  if (see(["direccion","recepcion","admin","limpieza","operaciones","calidad"])) act.filter(r => r.state === "casa" && r.out === TODAY).forEach(r => al.push({ i: "out", c: "var(--s-casa-bg)", k: "var(--s-casa-ink)", t: `Hoy sale ${G(r.g).name}`, s: "Cerrar la cuenta y revisar la casa", on: res(r.id) }));
  if (see(["cocina"])) act.filter(r => ["confirmada","pre"].includes(r.state) && diff(TODAY, r.in) >= 0 && diff(TODAY, r.in) <= 7).forEach(r => { const g = G(r.g); al.push({ i: "chef", c: "var(--r-cocina)", k: "var(--r-cocina-ink)", t: `Ficha de cocina: ${g.name}`, s: `Llegan ${rel(r.in)} · ${r.people} pers.${(g.allergies || [])[0] ? " · Alergia: " + g.allergies[0] : ""}`, to: "cocina" }); });
  if (see(["mantenimiento","direccion","operaciones"])) S.tasks.filter(t => t.damage && !t.done).forEach(t => al.push({ i: "camera", c: "var(--danger-bg)", k: "var(--danger)", t: `Daño: ${t.title}`, s: `Reportado ${rel(t.due)}`, to: "tareas" }));
  // La casa tiene que estar lista para el grupo que llega hoy o mañana (0027 la deja sucia al despedir al anterior).
  if (see(["direccion","operaciones","limpieza","calidad","servicio","mantenimiento"])) act.filter(r => r.state === "confirmada" && (r.in === TODAY || r.in === addDays(TODAY, 1))).forEach(r => {
    const hab = S.rooms.filter(x => !["lista","revisada"].includes(x.state)).length, fuera = S.outside.filter(o => !o.ok).length;
    if (hab || fuera) al.push({ i: "alert", c: "var(--danger-bg)", k: "var(--danger)", t: `La casa no está lista: ${G(r.g).name} llega ${rel(r.in)}`,
      s: [hab && `${hab} ${hab === 1 ? "espacio" : "espacios"} sin limpiar`, fuera && `${fuera} ${fuera === 1 ? "pendiente" : "pendientes"} afuera`].filter(Boolean).join(" · "), to: "casa" }); });
  // Cumpleaños: de los huéspedes y sus acompañantes en los próximos 14 días, o durante una estadía próxima.
  if (seeR(["direccion","recepcion","cocina","servicio","calidad"])) {
    const seen = new Set();
    act.filter(r => HOLDS.includes(r.state) && r.out >= TODAY).forEach(r => { const g = G(r.g); const bd = birthdaysIn(g, r.in, r.out);
      if (bd.length) { seen.add(r.g); al.push({ i: "gift", c: "var(--sol)", k: "var(--alga)", t: `Cumpleaños durante la estadía: ${bd.join(", ")}`, s: `${g.name} · ${frange(r.in, r.out)}`, on: res(r.id) }); } });
    Object.entries(S.guests).forEach(([id, g]) => { if (seen.has(id)) return;
      [{ n: g.name, b: g.birthday }, ...(g.companions || []).map(c => ({ n: `${c.name} (de ${g.name.split(" ")[0]})`, b: c.birthday }))].forEach(p => { const nb = p.b && nextBirthday(p.b);
        if (nb && nb.days <= 14) al.push({ i: "gift", c: "var(--sol)", k: "var(--alga)", t: `Cumpleaños de ${p.n} ${nb.label}`, s: "Un mensaje por WhatsApp les hace sentir en casa", on: () => openSheet("guest", { id }) }); }); });
  }
  // Inventario (0039): lo que se está acabando en tu área; a Dirección, los faltantes y daños de la semana.
  if (AREAS_INV[role]) { const b = porAcabarse(S, [role]);
    if (b.length) al.push({ i: "cart", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `${b.length === 1 ? "1 cosa se está acabando" : `${b.length} cosas se están acabando`} en tu inventario`, s: b.slice(0, 3).map(i => i.name).join(", "), to: rutaInv(role) }); }
  if (see(["direccion","admin"])) { const sem = Date.now() - 7 * 864e5;
    (S.invMovs || []).filter(m => ["perdida","dano"].includes(m.type) && m.at >= sem).slice(0, 5).forEach(m => { const it = (S.inv || []).find(i => i.id === m.item); if (!it) return;
      al.push({ i: "alert", c: "var(--danger-bg)", k: "var(--danger)", t: `${m.type === "dano" ? "Dañado" : "Falta"}: ${Math.abs(m.qty).toLocaleString("es-VE")} ${it.name}`, s: `${AREAS_INV[it.area]}${m.note ? ` · ${m.note}` : ""}`, to: rutaInv(it.area) }); }); }
  // 0050: el conteo del mes, a cada área (Operaciones, el suyo); a Dirección y Administración, los conteos con diferencias de la semana.
  if (S.conteos) { const mia = AREAS_INV[role] ? role : null;
    if (mia && (S.inv || []).some(i => i.area === mia) && tocaContar(S, mia)) al.push({ i: "check", c: "var(--arena)", k: "var(--alga)", t: "Toca contar el inventario del mes", s: `${AREAS_INV[mia]}: cuenta lo que hay de verdad, el panel ajusta las diferencias`, to: rutaInv(mia) });
    if (see(["direccion","admin"])) S.conteos.filter(c => c.dif > 0 && c.at >= Date.now() - 7 * 864e5).slice(0, 4).forEach(c => al.push({ i: "cart", c: c.usd < 0 ? "var(--danger-bg)" : "var(--s-pre-bg)", k: c.usd < 0 ? "var(--danger)" : "var(--s-pre-ink)",
      t: `Conteo de ${AREAS_INV[c.area]}: ${c.dif} ${c.dif === 1 ? "diferencia" : "diferencias"}`, s: `${c.usd < 0 ? "Faltó" : "Sobró"} el equivalente a ${money(Math.abs(c.usd))} · ${c.n} contados`, on: () => openSheet("conteoVer", { id: c.id }) })); }
  // 0051: la cuenta de extras. Quien atiende anota lo que piden; el día de salida, Recepción cobra lo que falta.
  if (S.extrasPrecios && see(PUEDEN_ANOTAR.filter(x => !["direccion","admin"].includes(x)))) enCasaHoy(S).forEach(r => al.push({ i: "plus", c: "var(--s-casa-bg)", k: "var(--s-casa-ink)", t: `Anotar un extra a ${G(r.g).name}`, s: "Lo que pidan fuera del plan, lavandería extra o un daño", on: () => openSheet("extra", { id: r.id }) }));
  if (S.extrasPrecios && see(VEN_CUENTA)) act.filter(r => (r.state === "casa" && r.out <= TODAY) || (r.state === "finalizada" && r.out >= addDays(TODAY, -7))).forEach(r => { const f = faltaExtras(S, r.id);
    if (f > 0) al.push({ i: "pagos", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Cobrar extras de ${G(r.g).name}: ${moneyX(f)}`, s: r.state === "casa" ? (r.out === TODAY ? "Sale hoy: cóbralos antes de cerrar la cuenta" : "Ya salió: cóbralos antes de cerrar la cuenta") : `Salió ${rel(r.out)}`, on: () => openSheet("cobrarExtras", { id: r.id }) }); });
  // Nómina y gastos fijos (0040): lo que toca pagar, a Dirección y Administración; cada gasto fijo, también a su responsable.
  if (see(["direccion","admin"])) { const { pend } = porPagar(S);
    if (pend.length) al.push({ i: "money", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Toca pagar la nómina: ${pend.length} ${pend.length === 1 ? "pago" : "pagos"} · ${money(pend.reduce((x, y) => x + sueldoPeriodo(y.p), 0))}`, s: [...new Set(pend.map(x => x.p.name))].join(", "), to: "nomina" }); }
  (S.fijos || []).filter(f => see(["direccion","admin"]) || f.resp === me?.id).forEach(f => { const e = estadoFijo(S, f);
    if (!e.pago && e.dias <= 3) al.push({ i: "clock", c: e.dias < 0 ? "var(--danger-bg)" : "var(--s-pre-bg)", k: e.dias < 0 ? "var(--danger)" : "var(--s-pre-ink)", t: `${f.name}: ${e.txt.toLowerCase()}`, s: f.approx ? `Aproximado ${f.cur === "VES" ? `Bs. ${Math.round(f.approx).toLocaleString("es-VE")}` : money(f.approx)}` : "Pago fijo del mes", to: "fijos" }); });
  // Menú de la estadía (0041): a Dirección lo que espera su aprobación; a Cocina lo devuelto y lo que falta armar.
  if (S.recetas && see(["direccion"])) porAprobar(S).forEach(r => al.push({ i: "chef", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Menú por aprobar: ${G(r.g).name}`, s: `${frange(r.in, r.out)} · ${r.people} personas`, on: () => openSheet("menuEstadia", { res: r.id }) }));
  if (S.recetas && see(["cocina"])) act.filter(r => ["confirmada", "casa"].includes(r.state) && r.out >= TODAY && r.in <= addDays(TODAY, 7)).forEach(r => { const st = estadoMenu(S, r.id);
    const vacio = !Object.values(S.menuPlan?.[r.id] || {}).some(x => x.receta);
    if (st === "devuelto") al.push({ i: "chef", c: "var(--danger-bg)", k: "var(--danger)", t: `Dirección devolvió el menú de ${G(r.g).name}`, s: S.menuSt?.[r.id]?.note || "Revisa la nota", to: "cocina" });
    else if (vacio) al.push({ i: "chef", c: "var(--s-pre-bg)", k: "var(--s-pre-ink)", t: `Falta armar el menú de ${G(r.g).name}`, s: `Llegan ${rel(r.in)} · ${r.people} personas`, to: "cocina" }); });
  // 0046: facturas por pagar vencidas o que vencen en 3 días (Dirección y Administración).
  if (S.cxp && see(["direccion", "admin"])) cxpAbiertas(S).filter(c => c.due <= addDays(TODAY, 3)).forEach(c => al.push({ i: "receipt", c: c.due < TODAY ? "var(--danger-bg)" : "var(--s-pre-bg)", k: c.due < TODAY ? "var(--danger)" : "var(--s-pre-ink)",
    t: `${c.due < TODAY ? "Factura vencida" : "Por pagar"}: ${(S.provs || []).find(p => p.id === c.prov)?.name || "proveedor"}`, s: `${c.cur === "VES" ? "Bs. " + faltaDe(S, c).toLocaleString("es-VE") : money(faltaDe(S, c))} · ${venceTxt(c.due)}`, on: () => openSheet("cuenta", { id: c.id }) }));
  // 0047: si el flujo de caja prevé que el saldo baje del colchón (o de cero) en los próximos 30 días.
  if (see(["direccion", "admin"])) { const fl = avisoFlujo(S); if (fl) al.push({ i: "alert", c: "var(--danger-bg)", k: "var(--danger)", t: fl.colchon ? `El ${fdate(fl.fecha)} el saldo quedaría debajo del colchón` : `El ${fdate(fl.fecha)} el saldo quedaría en negativo`,
    s: `Quedaría en ${money(fl.saldo)}${fl.colchon ? `; tu colchón es de ${money(fl.colchon)}` : ""} · Ver el flujo de caja`, to: "flujo" }); }
  // Tareas sin dueño en tu área.
  if (!["direccion","recepcion"].includes(role)) { const free = S.tasks.filter(t => t.area === role && !t.done && !t.who && t.due <= TODAY).length;
    if (free) al.push({ i: "tareas", c: "var(--arena)", k: "var(--alga)", t: `${free} ${free === 1 ? "tarea sin asignar" : "tareas sin asignar"} en tu área`, s: "Tómala para que el equipo sepa que la tienes", to: "tareas" }); }
  if (see(["limpieza"])) S.rooms.filter(x => x.state === "sucia").forEach(x => al.push({ i: "broom", c: "var(--r-limpieza)", k: "var(--r-limpieza-ink)", t: `${x.name} está sucia`, s: "Tócala en La casa cuando empieces", to: "casa" }));
  const AlertRow = ({ a }) => { const inner = <><span className="ico" style={{ background: a.c, color: a.k }}><Icon n={a.i} c="s" w="f" /></span><span className="grow"><span className="t" style={{ whiteSpace: "normal" }}>{a.t}</span><span className="st">{a.s}</span></span><Icon n="chev" c="s chev" /></>;
    return a.to ? <L className="row press" to={a.to}>{inner}</L> : <button className="row press" onClick={a.on}>{inner}</button>; };

  if (dir) return <HoyDireccion al={al} AlertRow={AlertRow} />;
  return <>
    <Head eyebrow={<>{DIAL[d.getDay()]} {d.getDate()} de {MESL[d.getMonth()]}</>} title={<>{hi},<br /><em>{R.name.toLowerCase()}</em></>}><div className="stats">{stats}</div></Head>
    {feature}
    {al.length > 0 && <section className="sec"><div className="sec-h"><h2>Necesita atención</h2></div><div className="group inset-ico">{al.map((a, i) => <AlertRow key={i} a={a} />)}</div></section>}
    {mt.length > 0 && <section className="sec"><div className="sec-h"><h2>Tus tareas de hoy</h2><L to="tareas">Ver todas</L></div><div className="group">{mt.slice().sort((a, b) => a.done - b.done).slice(0, 6).map(t => <TaskRow key={t.id} t={t} />)}</div><p className="sec-f">{pend ? `Te ${pend === 1 ? "queda" : "quedan"} ${pend}. Toca el círculo cuando termines.` : "Terminaste todo por hoy."}</p></section>}
  </>;
}

/* ---------- RESERVAS ---------- */
// Reservas: solo las pagadas, con su código CM- (0019). Lo que no está pagado vive en Solicitudes.
const F = { proximas: ["confirmada","casa"], confirmada: ["confirmada"], casa: ["casa"], finalizada: ["finalizada"], cancelada: ["cancelada"] };
const FL = { proximas: "Activas", confirmada: "Confirmadas", casa: "En casa", finalizada: "Salieron", cancelada: "Canceladas" };
const hitRes = (S, q) => { const nq = norm(q.trim()), dq = q.replace(/\D/g, ""), qc = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return r => { if (!nq) return true; const g = S.guests[r.g] || {};
    return norm(g.name).includes(nq) || norm(r.code).includes(nq) || (qc.length >= 3 && (r.loc || "").replace("-", "").includes(qc)) || norm(r.channel).includes(nq) || (dq.length >= 6 && (g.phone || "").replace(/\D/g, "").includes(dq)); }; };
export function Reservas() {
  const { S, openSheet, canPay } = useMC();
  const [f, setF] = useState("proximas"); const [q, setQ] = useState("");
  const cnt = k => S.reservas.filter(r => F[k].includes(r.state)).length;
  const hit = hitRes(S, q);
  const old = ["finalizada","cancelada"].includes(f);
  const list = S.reservas.filter(r => F[f].includes(r.state) && hit(r)).sort((a, b) => old ? (a.in < b.in ? 1 : -1) : (FLOW.indexOf(b.state) - FLOW.indexOf(a.state) || (a.in < b.in ? -1 : 1)));
  const pg = usePages(list, 10, `${f}|${q}`); const top = useRef();
  return <>
    <Head title="Reservas" lead="Las reservas pagadas, cada una con su código. Lo que todavía se está conversando está en Solicitudes.">
      {canPay && <div className="btns" style={{ marginTop: 12 }}><button className="btn press" onClick={() => openSheet("paid")}><Icon n="plus" w="b" />Nueva reserva</button></div>}
    </Head>
    <Buscar q={q} setQ={setQ} label="Buscar reserva" ph="Buscar por nombre, código o teléfono" />
    <Chips value={f} onChange={setF} label="Filtrar por estado" options={Object.keys(F).map(k => [k, <>{FL[k]} <span className="n">{cnt(k)}</span></>])} />
    <div ref={top} key={`${f}-${pg.page}`} className="swap">
      {!list.length ? <section className="sec"><div className="group res"><Empty icon={q.trim() ? "search" : "reservas"}>{q.trim() ? "No encontramos reservas con esa búsqueda." : "No hay reservas aquí."}</Empty></div></section>
        : f === "proximas"
          ? F.proximas.slice().reverse().map(s => { const rs = pg.items.filter(r => r.state === s); return rs.length ? <section className="sec" key={s}><div className="sec-h">{STATE[s]}</div><div className="group res">{rs.map(r => <ResRow key={r.id} r={r} extra={<PortalChip r={r} />} />)}</div></section> : null; })
          : <section className="sec"><div className="group res">{pg.items.map(r => <ResRow key={r.id} r={r} extra={<PortalChip r={r} />} />)}</div></section>}
    </div>
    <Pager pg={pg} anchor={top} />
  </>;
}

// En la lista de Reservas: lo que falta del portal «Mi reserva» (0020).
function PortalChip({ r }) {
  const p = portalPendiente(r);
  if (p === "enviar") return <span className="cupo no"><Icon n="chat" c="xs" />Falta enviar el acceso</span>;
  if (p === "ficha") return <span className="cupo tarde"><Icon n="alert" c="xs" w="f" />Sin ficha</span>;
  if (r.ficha?.origin === "cliente" && r.ficha.signed && ["confirmada","casa"].includes(r.state)) return <span className="cupo si"><Icon n="check" c="xs" w="b" />Ficha firmada</span>;
  return null;
}

/* ---------- SOLICITUDES (0019): lo que llega y se conversa, antes del pago ---------- */
const CANAL_ICON = { WhatsApp: "chat", Instagram: "heart", Web: "search", Google: "search", "Recomendación": "huespedes" };
// La misma persona (teléfono) con fechas que se cruzan: posible duplicado.
export const dupesOf = (S, r) => { const t = (S.guests[r.g] || {}).telNorm; if (!t) return [];
  return S.reservas.filter(x => x.id !== r.id && SOLICITUD.includes(x.state) && (S.guests[x.g] || {}).telNorm === t && x.in < addDays(r.out, 3) && addDays(r.in, -3) < x.out); };
// Cuánto lleva esperando: verde hasta 6 h, amarillo hasta 12 h, rojo después (la meta es responder en 12 h).
const espera = h => h < 1 ? "hace menos de 1 hora" : h < 48 ? `hace ${Math.floor(h)} h` : `hace ${Math.floor(h / 24)} días`;
function SolRow({ r }) {
  const { S } = useMC();
  const old = pasada(r);
  const c = SOLICITUD.includes(r.state) && !old ? cupo(S, r.in, r.out, r.id, 1) : null; const d = old ? [] : dupesOf(S, r);
  const h = horasDesde(r.created); const seg = pideSeguimiento(S, r);
  return <ResRow r={r} extra={<span style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
    <span className="canal"><Icon n={CANAL_ICON[r.channel] || "chat"} c="xs" />{r.channel}</span>
    {old && <span className="cupo">La fecha de llegada ya pasó</span>}
    {r.state === "nueva" && !old && <span className={`cupo ${h < 6 ? "si" : h < RESPONDER_H ? "no" : "tarde"}`}><Icon n="clock" c="xs" w="f" />Sin respuesta {espera(h)}</span>}
    {seg && <span className="cupo tarde"><Icon n="clock" c="xs" w="f" />Hacer seguimiento · {espera(horasDesde(ultimaActividad(S, r)))} sin novedad</span>}
    {c && (c.free ? <span className="cupo si"><Icon n="check" c="xs" w="b" />Hay cupo</span> : <span className="cupo no">Sin cupo{c.alt[0] ? ` · libre ${frange(c.alt[0].in, c.alt[0].out)}` : ""}</span>)}
    {d.length > 0 && <span className="cupo no">Posible duplicado</span>}
  </span>} />;
}
const SG = { responder: ["nueva"], seguir: ["conversacion"], conversacion: ["conversacion"], pre: ["pre"], archivo: ARCHIVO };
const SGL = { responder: "Por responder", seguir: "Hacer seguimiento", conversacion: "En conversación", pre: "Apartadas", archivo: "Archivo" };
const LIMPIAR_D = 15;
// Solo Dirección: archiva de un toque las solicitudes que llevan LIMPIAR_D días sin movimiento.
function LimpiarViejas() {
  const { act } = useMC(); const [n, setN] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const contar = async () => { setErr(""); setBusy(true); try { setN(await contarSolicitudesViejas(LIMPIAR_D)); } catch (e) { setErr(e.message); } setBusy(false); };
  const archivar = async () => { setBusy(true); const e = await act(a => a.limpiarSolicitudes(LIMPIAR_D), `${n === 1 ? "1 solicitud archivada" : `${n} solicitudes archivadas`}. Quedan en Archivo`); setBusy(false); if (e) setErr(e); else setN(null); };
  if (n === null) return <><button className="btn plain small press" disabled={busy} onClick={contar}><Icon n="broom" w="b" />Limpiar solicitudes viejas</button>{err && <p className="err">{err}</p>}</>;
  return <div className="limpiar card">
    {n === 0 ? <p>No hay solicitudes con {LIMPIAR_D} días o más sin movimiento.</p>
      : <p><b>{n === 1 ? "1 solicitud lleva" : `${n} solicitudes llevan`} {LIMPIAR_D} días o más sin movimiento.</b> Se archivan como «No siguió»: no se borran y quedan en Archivo por si la persona vuelve a escribir.</p>}
    <div className="btns">{n > 0 && <button className="btn press" disabled={busy} onClick={archivar}>Archivar {n === 1 ? "1 solicitud" : `${n} solicitudes`}</button>}<button className="btn plain press" disabled={busy} onClick={() => setN(null)}>{n > 0 ? "Cancelar" : "Listo"}</button></div>
    {err && <p className="err">{err}</p>}
  </div>;
}

export function Solicitudes() {
  const { S, openSheet, canMove, role } = useMC();
  const [f, setF] = useState("activas"); const [q, setQ] = useState("");
  const hit = hitRes(S, q);
  // Cada solicitud cae en un solo grupo: las conversaciones quietas pasan a «Hacer seguimiento».
  const grupo = r => pasada(r) || ARCHIVO.includes(r.state) ? "archivo" : r.state === "nueva" ? "responder" : r.state === "conversacion" ? (pideSeguimiento(S, r) ? "seguir" : "conversacion") : r.state === "pre" ? "pre" : ARCHIVO.includes(r.state) ? "archivo" : null;
  const ACT = ["responder", "seguir", "conversacion", "pre"];
  const keys = f === "activas" ? ACT : [f];
  const list = S.reservas.filter(r => keys.includes(grupo(r)) && hit(r))
    // Por responder: la que más lleva esperando primero. Lo demás: por fecha de llegada.
    .sort((a, b) => f === "archivo" ? (a.created < b.created ? 1 : -1) : grupo(a) === "responder" && grupo(b) === "responder" ? a.created - b.created : (a.in < b.in ? -1 : 1));
  const cnt = k => S.reservas.filter(r => (k === "activas" ? ACT : [k]).includes(grupo(r))).length;
  const tarde = S.reservas.filter(r => r.state === "nueva" && !pasada(r) && horasDesde(r.created) >= RESPONDER_H).length;
  const pg = usePages(list, 12, `${f}|${q}`); const top = useRef();
  return <>
    <Head title="Solicitudes" lead={`Lo que llega por la web, Instagram y WhatsApp. La meta: que ninguna se quede sin respuesta. Responder en menos de ${RESPONDER_H} horas y hacer seguimiento si una conversación lleva ${SEGUIR_D} días quieta.`}>
      <div className="stats"><div className="stat"><b>{cnt("responder")}</b><span>por responder</span></div><div className="stat"><b>{tarde}</b><span>llevan más de {RESPONDER_H} h</span></div><div className="stat"><b>{cnt("seguir")}</b><span>para seguimiento</span></div></div>
    </Head>
    <Buscar q={q} setQ={setQ} label="Buscar solicitud" ph="Buscar por nombre, teléfono o canal" />
    <Chips value={f} onChange={setF} label="Filtrar" options={[["activas", <>Activas <span className="n">{cnt("activas")}</span></>], ...Object.keys(SG).map(k => [k, <>{SGL[k]} <span className="n">{cnt(k)}</span></>])]} />
    <div ref={top} key={`${f}-${pg.page}`} className="swap">
      {!list.length ? <section className="sec"><div className="group res"><Empty icon={q.trim() ? "search" : "check"}>{q.trim() ? "No encontramos solicitudes con esa búsqueda." : f === "responder" || f === "activas" ? "Todo respondido. Bien hecho." : "No hay solicitudes aquí."}</Empty></div></section>
        : f === "activas"
          ? ACT.map(k => { const rs = pg.items.filter(r => grupo(r) === k); return rs.length ? <section className="sec" key={k}><div className="sec-h">{SGL[k]}</div><div className="group res">{rs.map(r => <SolRow key={r.id} r={r} />)}</div></section> : null; })
          : <section className="sec"><div className="group res">{pg.items.map(r => <SolRow key={r.id} r={r} />)}</div></section>}
    </div>
    <Pager pg={pg} anchor={top} />
    {canMove && <div className="btns" style={{ marginTop: 18 }}><button className="btn plain small press" onClick={() => openSheet("newRes")}><Icon n="plus" w="b" />Anotar una solicitud a mano</button>{role === "direccion" && <LimpiarViejas />}</div>}
  </>;
}

/* ---------- CALENDARIO ---------- */
// 0035: cómo va el pago de una reserva confirmada. Pagada 100 %, con saldo (y cuánto pagó) o con el saldo vencido
// (pasó la fecha límite: 7 días antes de la llegada).
export function pagoDe(r) {
  if (r.state !== "confirmada" || !(r.total > 0)) return { cls: "", tag: "" };
  const pct = Math.min(100, Math.floor((r.paid || 0) / r.total * 100));
  if (pct >= 100) return { cls: "pagada", tag: "100 %", pct };
  return { cls: TODAY > addDays(r.in, -7) ? "vence" : "saldo", tag: `${pct} %`, pct };
}
export function Calendario() {
  const { S, openSheet, toast, canMove, canPay } = useMC();
  const [[y, mo], setM] = useState([T0.getFullYear(), T0.getMonth()]);
  const nav = n => { const x = new Date(y, mo + n, 1); setM([x.getFullYear(), x.getMonth()]); };
  const first = new Date(y, mo, 1); const start = (first.getDay() + 6) % 7; const days = new Date(y, mo + 1, 0).getDate();
  const cells = []; for (let i = 0; i < 42; i++) { const d = new Date(y, mo, 1 - start + i); cells.push(d); if (i >= 34 && i % 7 === 6 && d.getMonth() !== mo) break; }
  // Solo lo que ocupa la casa: las solicitudes sin pagar viven en Solicitudes, no en el calendario.
  const active = S.reservas.filter(r => OCUPA.includes(r.state));
  const G = id => S.guests[id] || {};
  const tap = s => { const r = active.find(x => x.in <= s && s < x.out); if (r) return openSheet("res", { id: r.id }); const b = S.blocks.find(x => x.from <= s && s < x.to); if (b) return toast(`Bloqueada: ${b.reason}`); if (canMove && s >= TODAY) return canPay ? openSheet("paid", { date: s }) : toast("Libre"); toast("Libre"); };
  const enMes = r => r.out > `${y}-${String(mo + 1).padStart(2, "0")}-01` && r.in <= `${y}-${String(mo + 1).padStart(2, "0")}-${days}`;
  const inMonth = active.filter(enMes).sort((a, b) => a.in < b.in ? -1 : 1);
  const piden = S.reservas.filter(r => (r.state === "nueva" || r.state === "conversacion") && !pasada(r) && enMes(r)).length;
  return <>
    <Head title="Calendario" lead="Solo lo que ocupa la casa: fechas apartadas y reservas pagadas. Toca un día libre para anotar una reserva." />
    <div className="cal card">
      <div className="cal-h"><h2>{MESL[mo]} {y}</h2><div><button className="icon-btn press" onClick={() => nav(-1)} aria-label="Mes anterior"><Icon n="chevL" c="s" /></button><button className="icon-btn press" onClick={() => nav(1)} aria-label="Mes siguiente"><Icon n="chev" c="s" /></button></div></div>
      <div className="cal-grid">
        {["lun","mar","mié","jue","vie","sáb","dom"].map(x => <div key={x} className="cal-dow">{x}</div>)}
        {cells.map((d, i) => { const s = isoOf(d); const r = active.find(x => x.in <= s && s < x.out); const b = S.blocks.find(x => x.from <= s && s < x.to);
          let band = null;
          if (r) { const st = s === r.in || i % 7 === 0, pg = pagoDe(r);
            band = <span className={`bnd st-${r.state} ${pg.cls} ${s === r.in ? "start" : ""} ${addDays(s, 1) === r.out ? "end" : ""}`} style={pg.cls ? undefined : { background: `var(--s-${r.state})` }}>
              {st ? <>{(G(r.g).name || "").split(" ")[0]}{pg.tag && <em>{pg.tag}</em>}</> : " "}</span>; }
          else if (b) band = <span className={`bnd block ${s === b.from ? "start" : ""} ${addDays(s, 1) === b.to ? "end" : ""}`}>{s === b.from || i % 7 === 0 ? "Bloqueo" : " "}</span>;
          return <button key={s} className={`cday ${d.getMonth() !== mo ? "out" : ""} ${s === TODAY ? "today" : ""}`} onClick={() => tap(s)} aria-label={`${d.getDate()} de ${MESL[d.getMonth()]}${r ? `, ${G(r.g).name}, ${STATE[r.state]}` : b ? ", bloqueado" : ", libre"}`}><span className="dn">{d.getDate()}</span>{band}</button>; })}
      </div>
      <div className="legend"><span><i className="dot pagada" />Pagada 100 %</span><span><i className="dot saldo" />Con saldo (muestra lo pagado)</span><span><i className="dot vence" />Saldo vencido</span>
        {["pre","casa","finalizada"].map(s => <span key={s}><i className="dot" style={{ background: `var(--s-${s})` }} />{STATE[s]}</span>)}<span><i className="dot" style={{ background: "repeating-linear-gradient(135deg,var(--ink3) 0 2px,transparent 2px 4px)" }} />Bloqueada</span></div>
    </div>
    <section className="sec"><div className="sec-h">En {MESL[mo]}</div><div className="group res">{inMonth.length ? inMonth.map(r => <ResRow key={r.id} r={r} />) : <Empty icon="calendario">Este mes todavía está libre.</Empty>}</div></section>
  </>;
}

/* ---------- HUÉSPEDES ---------- */
export function Huespedes() {
  const { S, role, openSheet } = useMC();
  const [q, setQ] = useState(""); const tipo = "huespedes"; // Solo quien vino o tiene una reserva pagada; los interesados quedan guardados pero no se listan.
  // Huésped = ya confirmó alguna vez (pagó o vino). Quien solo pidió fechas es un interesado: no se mezcla con los clientes.
  const resDe = {}; S.reservas.forEach(r => { (resDe[r.g] = resDe[r.g] || []).push(r); });
  const esHuesped = id => { const rs = resDe[id] || []; return !rs.length || rs.some(r => ["confirmada","casa","finalizada"].includes(r.state) || r.paid > 0); };
  const todos = Object.entries(S.guests); const nH = todos.filter(([id]) => esHuesped(id)).length;
  // En qué está cada uno: en la casa, por llegar o cuántas veces vino y cuándo fue la última.
  const estado = id => { const rs = resDe[id] || [];
    if (rs.some(r => r.state === "casa")) return "En casa ahora";
    const prox = rs.filter(r => r.state === "confirmada" && r.in >= TODAY).sort((a, b) => a.in < b.in ? -1 : 1)[0];
    if (prox) return `Llega el ${fdate(prox.in)}`;
    if (rs.some(r => r.state === "pre" && r.paid > 0)) return "Abonó · falta pagar el resto";
    const fue = rs.filter(r => r.state === "finalizada").sort((a, b) => a.out < b.out ? 1 : -1);
    if (fue.length) { const d = parse(fue[0].out); return `Vino ${fue.length === 1 ? "1 vez" : `${fue.length} veces`} · última vez en ${MESL[d.getMonth()]}${d.getFullYear() !== parse(TODAY).getFullYear() ? ` de ${d.getFullYear()}` : ""}`; }
    return rs.length && !esHuesped(id) ? `Pidió fechas ${ago(Math.max(...rs.map(r => r.created || 0)))}` : ""; };
  const nq = norm(q.trim()), digitos = q.replace(/\D/g, "");
  const list = todos.filter(([id]) => tipo === "todos" || (tipo === "huespedes") === esHuesped(id))
    .filter(([, g]) => !nq || norm(g.name).includes(nq) || norm(g.city).includes(nq) || norm(g.email).includes(nq)
      || (digitos.length >= 4 && String(g.phone || "").replace(/\D/g, "").includes(digitos))).sort((a, b) => a[1].name.localeCompare(b[1].name));
  return <>
    <Head title="Huéspedes" lead={role === "cocina" ? "Alergias y gustos de cada huésped. Anota lo que más les gustó para la próxima vez." : "La ficha de cada persona: lo que le gusta, sus alergias y cuántas veces ha venido."} />
    <label className="search"><Icon n="search" c="s" /><span className="sr">Buscar huésped</span><input className="field-in" style={{ textAlign: "left", color: "var(--ink)" }} placeholder="Buscar por nombre, teléfono o correo" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" /></label>
    <section className="sec"><div className="group inset-av">{list.length ? list.map(([id, g]) =>
      <button key={id} className="row press" onClick={() => openSheet("guest", { id })}>
        <span className="avatar m" style={{ background: "var(--accent-bg)", color: "var(--accent-ink)" }}>{initials(g.name)}</span>
        <span className="grow"><span className="t">{g.name}</span><span className="st">{[estado(id), g.city].filter(Boolean).join(" · ")}</span></span>
        <span className="tags" style={{ justifyContent: "flex-end" }}>{g.birthday && nextBirthday(g.birthday).days <= 14 && <span className="tag gold"><Icon n="gift" c="xs" w="f" />Cumple</span>}{g.visits > 1 && <span className="tag good"><Icon n="heart" c="xs" w="f" />Vuelve</span>}{(g.allergies || []).length > 0 && <span className="tag warn">Alergia</span>}</span>
        <Icon n="chev" c="s chev" />
      </button>) : <Empty icon="search">{q.trim() ? "No encontramos a nadie con ese nombre, teléfono o correo." : tipo === "interesados" ? "No hay interesados sin confirmar." : "Todavía no hay huéspedes. Aparecen solos cuando confirman su primera reserva."}</Empty>}</div></section>
    {can(role, "datosHuesped") && <div className="btns"><button className="btn plain press" onClick={() => openSheet("newGuest")}><Icon n="plus" />Agregar un huésped</button></div>}
  </>;
}

/* ---------- TAREAS ---------- */
export function Tareas() {
  const { S, role, me, openSheet } = useMC();
  const [seg, setSeg] = useState("hoy"); const [area, setArea] = useState("todas"); const [who, setWho] = useState("todas"); const [q, setQ] = useState("");
  const whoF = { todas: () => true, mias: t => me && t.who === me.id, libres: t => !t.who && !t.done };
  const all = myTasks(S, role).filter(whoF[who]);
  const segF = { hoy: t => !t.done && t.due <= TODAY, proximas: t => !t.done && t.due > TODAY, hechas: t => t.done };
  const showArea = can(role, "supervisar");
  let list = all.filter(segF[seg]); if (showArea && area !== "todas") list = list.filter(t => t.area === area);
  const nq = norm(q.trim()); if (nq) list = list.filter(t => norm(t.title).includes(nq) || norm(AREAS[t.area]).includes(nq));
  list.sort((a, b) => a.due < b.due ? -1 : 1);
  const n = k => all.filter(segF[k]).length;
  const pg = usePages(list, 12, `${seg}|${who}|${area}|${q}`); const top = useRef();
  return <>
    <Head title="Tareas" lead={role === "mantenimiento" ? "Lo que hay que arreglar o preparar. Toca una tarea para tomarla o ponerla en proceso." : "Toca una tarea para tomarla o ponerla en proceso, y el círculo cuando termines. Todo el equipo ve el avance."} />
    <Buscar q={q} setQ={setQ} label="Buscar tarea" ph="Buscar tarea o área" />
    <Seg value={seg} onChange={setSeg} label="Cuándo" options={[["hoy", `Hoy · ${n("hoy")}`], ["proximas", `Próximas · ${n("proximas")}`], ["hechas", `Hechas · ${n("hechas")}`]]} />
    <div style={{ marginTop: 12 }}><Chips value={who} onChange={setWho} label="De quién" options={[["todas", "Todas"], ["mias", "Mías"], ["libres", "Sin asignar"]]} /></div>
    {showArea && <div style={{ marginTop: 8 }}><Chips value={area} onChange={setArea} label="Área" options={[["todas", "Todas"], ...AREAS_NUEVAS.map(k => [k, AREAS[k], <i className="dot" style={{ background: AREA_C[k] }} />])]} /></div>}
    <section ref={top} key={`${seg}-${who}-${area}-${pg.page}`} className="sec swap"><div className="group">{list.length ? pg.items.map(t => <TaskRow key={t.id} t={t} />) : <Empty icon={q.trim() ? "search" : "check"}>{q.trim() ? "No encontramos tareas con esa búsqueda." : seg === "hechas" ? "Todavía no hay tareas hechas." : "Nada pendiente aquí."}</Empty>}</div></section>
    <Pager pg={pg} anchor={top} />
    <div className="btns"><button className="btn plain press" onClick={() => openSheet("newTask")}><Icon n={role === "mantenimiento" ? "camera" : "plus"} />{role === "mantenimiento" ? "Reportar un daño" : "Nueva tarea"}</button></div>
  </>;
}

/* ---------- COCINA ---------- */
function MenuBox({ id, initial, ph = "Escribe aquí el menú. Se guarda solo." }) {
  const { act } = useMC(); const [v, setV] = useState(initial || ""); const t = useRef();
  useEffect(() => setV(initial || ""), [initial]);
  return <textarea id={`menu-${id}`} value={v} placeholder={ph} onChange={e => { setV(e.target.value); clearTimeout(t.current); const val = e.target.value; t.current = setTimeout(() => act(a => a.setMenu(id, val), null, { quiet: true }), 700); }} />;
}
export function Cocina() {
  const { S, act, role } = useMC(); const buy = can(role, "compras");
  const [seg, setSeg] = useState(() => typeof location !== "undefined" && location.hash === "#despensa" ? "despensa" : "fichas"); const [nuevo, setNuevo] = useState("");
  const conDespensa = areasDe(role).includes("cocina");
  const segs = <Seg value={seg} onChange={setSeg} label="Vista" options={[["fichas", "Fichas"], ["menu", "Menú"], ["recetario", "Recetario"], ["compras", "Compras"], ...(conDespensa ? [["despensa", "Despensa"]] : [])]} />;
  // El inventario de Cocina vive aquí (el resto de las áreas, en Inventario).
  if (seg === "despensa" && conDespensa) return <><Head title="Cocina" lead="El inventario de la cocina: lo que se gasta, como harina o aceite, y lo que se cuenta, como ollas o la licuadora." />{segs}<Despensa /></>;
  if (seg === "menu") return <><Head title="Cocina" lead="El menú impreso de la mesa. Edítalo, guarda varios para irlos rotando y descárgalo en PDF." />{segs}<section className="sec"><MenuStudio /></section></>;
  if (seg === "recetario") return <><Head title="Cocina" lead="Los platos de la casa: cada uno una vez, con lo que lleva. De aquí se arma el menú de cada estadía." />{segs}<Recetario /></>;
  if (seg === "compras") {
    // Agrupadas por estadía (en orden de llegada) y, al final, lo que se escribe a mano.
    const items = S.shopping.slice().sort((a, b) => a.done - b.done);
    const fila = s => <div key={s.id} className={`row task ${s.done ? "done" : ""}`}><button className="check press" role="checkbox" aria-checked={s.done} aria-label={`Comprado: ${s.text}`} disabled={!buy} onClick={() => act(a => a.setCompra(s.id, !s.done))} style={{ "--c": AREA_C.cocina }}><Icon n="check" w="b" /></button><span className="grow"><span className="t">{s.text}</span>{s.auto && <span className="st">Del menú</span>}</span></div>;
    const estadias = S.reservas.filter(r => items.some(s => s.res === r.id)).sort((a, b) => a.in < b.in ? -1 : 1);
    const otras = items.filter(s => !s.res || !S.reservas.some(r => r.id === s.res));
    return <>
      <Head title="Cocina" lead="Lo que hay que comprar para las próximas estadías. Lo que falta de cada menú aprobado aparece aquí solo, repartiendo lo que hay en el inventario por orden de llegada." />{segs}
      {estadias.map(r => { const xs = items.filter(s => s.res === r.id), pend = xs.filter(s => !s.done).length;
        return <section key={r.id} className="sec"><div className="sec-h"><h2>Para {(S.guests[r.g]?.name || "la estadía").split(" ")[0]} · {frange(r.in, r.out)}</h2>{pend > 0 && <span className="dh-sum">{pend} por comprar</span>}</div>
          <div className="group">{xs.map(fila)}</div></section>; })}
      <section className="sec">{estadias.length > 0 && <div className="sec-h"><h2>Otras compras</h2></div>}<div className="group">
        {otras.map(fila)}
        {buy && <form className="row" style={{ "--inset": "62px" }} onSubmit={e => { e.preventDefault(); if (nuevo.trim()) { act(a => a.addCompra(nuevo.trim())); setNuevo(""); } }}><span style={{ width: 30, display: "grid", placeItems: "center", color: "var(--accent-ink)" }}><Icon n="plus" c="s" /></span><label htmlFor="shopIn" className="sr">Agregar a la lista</label><input id="shopIn" className="field-in" style={{ textAlign: "left", color: "var(--ink)" }} placeholder="Agregar a la lista" value={nuevo} onChange={e => setNuevo(e.target.value)} autoComplete="off" /></form>}
      </div></section>
    </>;
  }
  const list = S.reservas.filter(r => HOLDS.includes(r.state) && r.out >= TODAY).sort((a, b) => a.in < b.in ? -1 : 1);
  return <>
    <Head title="Cocina" lead="Las próximas estadías en orden de llegada. Arma el menú según el plan y cuida las alergias: lo que el cliente pone en su ficha aparece aquí solo." />{segs}
    <div className="sec">{list.length ? list.map(r => { const g = S.guests[r.g] || {}; const d = parse(r.in); return (
      <article key={r.id} className="kcard card">
        <div className="kdate"><span className="dbox"><b>{d.getDate()}</b><span>{MES[d.getMonth()]}</span></span><div style={{ flex: 1, minWidth: 0 }}><h3>{g.name}</h3><div style={{ color: "var(--ink2)", fontSize: 14, fontWeight: 600 }}>{r.state === "casa" ? "En casa ahora" : `Llegan ${rel(r.in)}`} · {nights(r)} noches · {r.people} personas{r.ficha?.kids ? ` (${r.ficha.kids} ${r.ficha.kids === 1 ? "niño" : "niños"})` : ""}{r.babies ? ` + ${r.babies} ${r.babies === 1 ? "bebé" : "bebés"}` : ""}</div></div><Pill s={r.state} /></div>
        {r.state === "pre" && <div className="note" style={{ margin: 0 }}><Icon n="clock" c="s" w="f" /><span>Apartada, todavía sin pagar: no compres para esta estadía hasta que se confirme.</span></div>}
        <div className="tags"><span className="tag good">{PLAN[r.plan].name}</span>{PLAN[r.plan].meals.map(x => <span key={x} className="tag">{x}</span>)}</div>
        {(g.allergies || []).length > 0 && <div className="note" style={{ margin: 0, background: "var(--danger-bg)", color: "var(--danger)" }}><Icon n="alert" c="s" w="f" /><span><b>Alergias:</b> {g.allergies.join(", ")}</span></div>}
        {(() => { const bd = birthdaysIn(g, r.in, r.out); const cal = (g.companions || []).filter(c => c.allergies); const no = g.dislikes || [];
          return (bd.length > 0 || cal.length > 0 || no.length > 0) && <div className="tags">{bd.length > 0 && <span className="tag gold"><Icon n="gift" c="xs" w="f" />Cumpleaños: {bd.join(", ")}</span>}{cal.map(c => <span key={c.id} className="tag warn"><Icon n="alert" c="xs" w="f" />{c.name}: {c.allergies}</span>)}{no.map(x => <span key={x} className="tag">No: {x}</span>)}</div>; })()}
        {((g.likes || []).length > 0 || g.celebra || g.kite) && <div className="tags">{g.celebra && <span className="tag gold"><Icon n="gift" c="xs" w="f" />{g.celebra}</span>}{g.kite && <span className="tag"><Icon n="wind" c="xs" />Vienen a hacer kite</span>}{(g.likes || []).map(x => <span key={x} className="tag">{x}</span>)}</div>}
        {(() => { const f = r.ficha || {}; const t = [];
          if (f.arrival) t.push(<span key="h" className="tag"><Icon n="clock" c="xs" />Llegan a las {f.arrival}</span>);
          if (f.reason) t.push(<span key="m" className="tag gold"><Icon n="gift" c="xs" w="f" />{f.reason}</span>);
          if (f.needs) t.push(<span key="r" className="tag warn"><Icon n="alert" c="xs" w="f" />Piden: {f.needs}</span>);
          if (f.drinks) t.push(<span key="b" className="tag">Bebidas: {f.drinks}</span>);
          if (r.babies) t.push(<span key="bb" className="tag">{r.babies === 1 ? "1 bebé" : `${r.babies} bebés`} menor de 3 años</span>);
          return <>{t.length > 0 && <div className="tags">{t}</div>}
            {r.state !== "casa" && !f.signed && <p className="sec-f" style={{ margin: 0 }}>{f.filled ? "La ficha está a medias." : "Aún no llenan la ficha."} Las alergias y preferencias pueden cambiar cuando la completen.</p>}</>; })()}
        <div className="lbl">Menú de la estadía</div>
        <MenuPlan r={r} />
        <label htmlFor={`menu-${r.id}`} className="lbl">{S.recetas ? "Notas del menú" : "Menú de la estadía"}</label>
        <MenuBox id={r.id} initial={S.menus[r.id]} ph={S.recetas ? "Algo más para esta estadía. Se guarda solo." : undefined} />
      </article>); }) : <div className="group"><Empty icon="cocina">No hay estadías próximas.</Empty></div>}</div>
  </>;
}

/* ---------- LA CASA ---------- */
export function Casa() {
  const { S, role, act, openSheet } = useMC();
  const canRoom = can(role, "habitaciones"); const canOut = can(role, "afuera");
  return <>
    <Head title="La casa" lead={canRoom ? "Toca un espacio para elegir cómo está: sucia, en limpieza, lista o revisada. «Revisada» la marca Calidad." : "Así está cada espacio de la casa ahora mismo."} />
    <div className="rooms">{S.rooms.map(x => { const k = ROOM_ST.indexOf(x.state); return (
      <button key={x.id} className="room press" disabled={!canRoom} style={canRoom ? undefined : { cursor: "default" }} aria-label={`${x.name}: ${ROOM_LB[x.state]}${canRoom ? ". Toca para cambiar el estado" : ""}`}
        onClick={() => canRoom && openSheet("room", { id: x.id })}>
        <span className="ph">{x.img ? <img src={x.img} alt="" loading="lazy" /> : <Icon n="bed" c="xl" w="d" />}<span className="pill light">{ROOM_LB[x.state]}</span></span>
        <span className="rb"><b>{x.name}</b>{x.note && <small style={{ color: "var(--ink3)", fontSize: 12 }}>{x.note}</small>}{x.at > 0 && <small style={{ color: "var(--ink3)", fontSize: 12, fontWeight: 600 }}>{ROOM_LB[x.state]} · {quienCuando(S, x.by, x.at)}</small>}<span className="rstate" aria-hidden="true">{ROOM_ST.map((s, i) => <i key={s} className={i <= k ? "on" : ""} />)}</span></span>
      </button>); })}</div>
    <section className="sec"><div className="sec-h">Afuera</div><div className="group">{S.outside.map(o =>
      <div key={o.id} className="row"><span className="grow"><span className="t">{o.name}</span><span className="st">{o.ok ? "Al día" : "Pendiente antes de la próxima llegada"}{o.at > 0 ? ` · ${quienCuando(S, o.by, o.at)}` : ""}</span></span><Switch id={`out-${o.id}`} checked={o.ok} disabled={!canOut} label={`${o.name} al día`} onChange={v => act(a => a.setExterior(o.id, v))} /></div>)}</div></section>
    <section className="sec"><div className="sec-h">Fechas bloqueadas {canOut && <button onClick={() => openSheet("block")}>Bloquear</button>}</div><div className="group">{S.blocks.length ? S.blocks.map(b =>
      <div key={b.id} className="row"><span className="ico"><Icon n="lock" c="s" w="f" /></span><span className="grow"><span className="t">{frange(b.from, b.to)}</span><span className="st">{b.reason}</span></span>{canOut && <button className="btn small plain press" onClick={() => act(a => a.delBloqueo(b.id), "Fechas liberadas")}>Liberar</button>}</div>) : <Empty icon="lock">No hay fechas bloqueadas.</Empty>}</div><p className="sec-f">Si algo no está listo, bloquea las fechas y nadie podrá apartarlas.</p></section>
  </>;
}

/* ---------- TARIFAS ---------- */
function RateInput({ k }) {
  const { S, act, role } = useMC(); const [v, setV] = useState(S.rates[k] || ""); const t = useRef();
  return <input className="field-in" style={{ maxWidth: 110 }} inputMode="decimal" id={`rate-${k}`} placeholder="por noche" value={v} readOnly={role !== "direccion"}
    onChange={e => { const val = e.target.value.replace(/[^\d.,]/g, ""); setV(val); clearTimeout(t.current); t.current = setTimeout(() => act(a => a.setTarifa(k, val), null, { quiet: true }), 700); }} />;
}
export function Tarifas() {
  const { S, act, role } = useMC();
  const [promo, setPromo] = useState("");
  // Muestra el año en curso, o el próximo si ese ya tiene su calendario cargado y el actual no.
  const y0 = parse(TODAY).getFullYear(), hy = HIGH[y0 + 1] && !HIGH[y0] ? y0 + 1 : y0;
  return <>
    <Head title="Tarifas" lead={role === "direccion" ? "Precio por noche de la casa completa. Se guarda solo al escribir y el presupuesto lo usa." : "Precio por noche de la casa completa. Solo Dirección las cambia; el presupuesto las usa."} />
    <CotizarBs />
    {["esencial","plena"].map(p => <section key={p} className="sec"><div className="sec-h">{PLAN[p].name}</div><div className="group form">{Object.entries(RATE_KIND).flatMap(([k, l]) => [
      <div key={k} className="row"><label className="k" htmlFor={`rate-${p}-${k}`}>{l}<small style={{ display: "block", color: "var(--ink3)", fontWeight: 600, fontSize: 12 }}>Precio base, hasta {BASE_GUESTS} personas</small></label><span style={{ color: "var(--ink3)" }}>$</span><RateInput k={`${p}-${k}`} /></div>,
      <div key={`${k}-x`} className="row"><label className="k" htmlFor={`rate-${p}-${k}-extra`} style={{ paddingLeft: 14 }}>Persona adicional<small style={{ display: "block", color: "var(--ink3)", fontWeight: 600, fontSize: 12 }}>Desde la {BASE_GUESTS + 1}.ª, hasta 12</small></label><span style={{ color: "var(--ink3)" }}>+$</span><RateInput k={`${p}-${k}-extra`} /></div>])}</div></section>)}
    <p className="sec-f" style={{ marginTop: 10 }}>Weekend: {SEASON_DESC.media.toLowerCase()} Midweek: {SEASON_DESC.baja.toLowerCase()} En temporada alta no hay midweek: todas las noches van a precio weekend (la tarifa full), con un mínimo de {MIN_ALTA} noches. Hasta 2 bebés menores de 3 años no cuentan como huésped.</p>
    <section className="sec"><div className="sec-h">Temporada alta {hy}</div><div className="group">
      {highRanges(hy).map(([a, b, name], i) => <div key={a} className="row"><span className="grow"><span className="t">{name || ["Carnaval", "Semana Santa", "Vacaciones escolares"][i] || "Temporada alta"}</span><span className="st">{frange(a, b)}{HIGH[hy] ? "" : " · fecha calculada"}</span></span></div>)}
    </div><p className="sec-f">Cada noche de estas fechas va a precio weekend, también de lunes a miércoles. Para cambiarlas o cargar otro año, se editan en el código del panel (HIGH en util.js).</p></section>
    <section className="sec"><div className="sec-h">Promociones</div><div className="group">{S.promos.length ? S.promos.map(p =>
      <div key={p.id} className="row"><span className="grow"><span className="t" style={{ whiteSpace: "normal", fontWeight: 600 }}>{p.name}</span></span><Switch id={`promo-${p.id}`} checked={p.on} label={p.name} onChange={v => act(a => a.setPromo(p.id, v), v ? "Promoción activa en la web" : "Promoción pausada")} /></div>) : <Empty icon="tarifas">Todavía no hay promociones.</Empty>}
      <form className="row" onSubmit={e => { e.preventDefault(); if (promo.trim()) { act(a => a.addPromo(promo.trim()), "Promoción creada. Actívala cuando quieras"); setPromo(""); } }}><span className="ico"><Icon n="plus" c="s" /></span><label htmlFor="promoIn" className="sr">Nueva promoción</label><input id="promoIn" className="field-in" style={{ textAlign: "left", color: "var(--ink)" }} placeholder="Nueva promoción. Ej.: entre semana, 10% menos" value={promo} onChange={e => setPromo(e.target.value)} autoComplete="off" /></form></div>
      <p className="sec-f">En Reportes verás qué noches y temporadas se llenan menos.</p></section>
    <PresentacionPDF />
    <PreciosExtras />
  </>;
}

/* ---------- INGRESOS ---------- */
export function Pagos() {
  const { S, openSheet } = useMC();
  const G = id => S.guests[id] || {};
  const ym = isoOf(T0).slice(0, 7), y = String(T0.getFullYear());
  const sum = f => S.payments.filter(f).reduce((s, p) => s + p.amount, 0);
  const pre = S.reservas.filter(r => r.state === "pre").sort((a, b) => a.in < b.in ? -1 : 1);
  const saldos = S.reservas.filter(r => ["confirmada","casa"].includes(r.state) && r.total > 0 && r.paid < r.total).sort((a, b) => a.in < b.in ? -1 : 1);
  const canc = new Set(S.reservas.filter(r => r.state === "cancelada").map(r => r.id));
  const deCanc = sum(p => p.date.startsWith(ym) && canc.has(p.res)), devMes = -sum(p => p.date.startsWith(ym) && p.refund);
  const byMonth = {}; S.payments.slice().sort((a, b) => a.date < b.date ? 1 : -1).forEach(p => { (byMonth[p.date.slice(0, 7)] ||= []).push(p); });
  return <>
    <Head title="Ingresos" lead="Lo que entra por las reservas. La reserva se confirma con el abono (lo normal es el 70 %) y el resto se cobra hasta 7 días antes de la llegada.">
      <div className="stats"><div className="stat"><b>{money(sum(p => p.date.startsWith(ym)))}</b><span>en {MESL[T0.getMonth()]}</span></div><div className="stat"><b>{money(sum(p => p.date.startsWith(y)))}</b><span>en {y}</span></div><div className="stat"><b>{S.payments.filter(p => p.date.startsWith(ym) && !p.refund).length}</b><span>pagos este mes</span></div></div>
      {(deCanc > 0 || devMes > 0) && <p className="sec-f">{deCanc > 0 ? `De lo cobrado en ${MESL[T0.getMonth()]}, ${money(deCanc)} es de reservas canceladas (no reembolsable).` : ""}{devMes > 0 ? ` Ya se descontaron ${money(devMes)} devueltos.` : ""}</p>}</Head>
    <section className="sec"><div className="group"><L className="row press" to="reportes"><span className="ico"><Icon n="reportes" c="s" w="f" /></span><span className="grow"><span className="t">Ver los gráficos del año</span><span className="st">Ingresos por mes, temporadas y qué noches se llenan</span></span><Icon n="chev" c="s chev" /></L></div></section>
    {(S.approvals || []).some(a => a.state === "pendiente") && <section className="sec"><div className="sec-h">Cobros por aprobar</div><div className="group">{S.approvals.filter(a => a.state === "pendiente").map(a => { const r = S.reservas.find(x => x.id === a.res);
      return <button key={a.id} className="row press" onClick={() => openSheet("aprob", { id: a.id })}><span className="ico" style={{ background: "var(--s-pre-bg)" }}><Icon n="alert" c="s" w="f" /></span><span className="grow"><span className="t">{r ? G(r.g).name : "Reserva"} · {money(a.pay.monto || (a.pay.monto_original && a.pay.tasa ? a.pay.monto_original / a.pay.tasa : 0))}</span><span className="st">{a.detail}</span></span><Icon n="chev" c="s chev" /></button>; })}</div></section>}
    {saldos.length > 0 && <section className="sec"><div className="sec-h">Saldos pendientes · {money(saldos.reduce((t, r) => t + (r.total - r.paid), 0))}</div><div className="group">{saldos.map(r => { const v = addDays(r.in, -7), pg = pagoDe(r);
      return <button key={r.id} className="row press" onClick={() => openSheet("res", { id: r.id })}><span className={`ico saldo-ico ${pg.cls}`}>{pg.pct}%</span>
        <span className="grow"><span className="t">{G(r.g).name} · falta {money(r.total - r.paid)}</span><span className="st">{TODAY > v ? `Venció el ${fdate(v)}` : `Vence el ${fdate(v)}`} · llega el {fdate(r.in)}</span></span><Icon n="chev" c="s chev" /></button>; })}</div>
      <p className="sec-f">El saldo vence 7 días antes de la llegada. Recepción recibe la tarea de cobrarlo 10 días antes.</p></section>}
    {pre.length > 0 && <section className="sec"><div className="sec-h">Esperan el pago</div><div className="group">{pre.map(r =>
      <div key={r.id} className="row"><span className="grow"><span className="t">{G(r.g).name}</span><span className="st">{frange(r.in, r.out)}{r.hold ? ` · vence en ${left(r.hold)}` : ""}</span></span><button className="btn small press" onClick={() => openSheet("pay", { id: r.id })}>Registrar</button></div>)}</div></section>}
    {Object.keys(byMonth).length ? Object.entries(byMonth).map(([m, ps]) => { const [yy, mm] = m.split("-"); return (
      <section key={m} className="sec"><div className="sec-h">{MESL[+mm - 1]} {yy} · {money(ps.reduce((s, p) => s + p.amount, 0))}</div><div className="group">{ps.map(p => { const r = S.reservas.find(x => x.id === p.res); return (
        <button key={p.id} className="row press" onClick={() => r && openSheet("res", { id: r.id })}><span className="ico"><Icon n={p.refund ? "swap" : "check"} c="s" w="b" /></span><span className="grow"><span className="t">{r ? G(r.g).name : "Reserva"}</span><span className="st">{p.kind} · {p.method} · {fdate(p.date)}</span></span><span className="val">{money(p.amount)}</span></button>); })}</div></section>); })
      : <section className="sec"><div className="group"><Empty icon="pagos">Todavía no hay pagos registrados.</Empty></div></section>}
  </>;
}

/* ---------- Gráficos ---------- */
// Barras verticales de una sola serie. Cada barra es un botón: al pasar o tocar muestra el detalle.
function Columns({ data, fmt, label }) {
  const [on, setOn] = useState(null);
  const max = Math.max(...data.map(d => d.v), 0);
  const top = max > 0 ? niceMax(max) : 1;
  const peak = data.reduce((b, d, i) => d.v > (data[b]?.v ?? -1) ? i : b, 0);
  const cur = on ?? null;
  return <figure className="chart" aria-label={label}>
    <div className="cols" onMouseLeave={() => setOn(null)}>
      <div className="grid" aria-hidden="true">{[1, .5, 0].map(f => <span key={f} style={{ bottom: `${f * 100}%` }}><em>{fmt(top * f)}</em></span>)}</div>
      {data.map((d, i) => <button key={d.k} className={`col ${d.dim ? "dim" : ""} ${cur === i ? "on" : ""}`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(cur === i ? null : i)}
        aria-label={`${d.full}: ${fmt(d.v)}${d.note ? `, ${d.note}` : ""}`}>
        <span className="bar" style={{ height: `${d.v / top * 100}%` }}>{i === peak && d.v > 0 && cur == null && <b className="peak">{fmt(d.v)}</b>}</span>
        <span className="lab">{d.label}</span>
        {cur === i && <span className="tip" role="tooltip"><b>{d.full}</b>{fmt(d.v)}{d.note && <small>{d.note}</small>}</span>}
      </button>)}
    </div>
  </figure>;
}
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(s => n <= s) || 10) * p; }
// Filas con barra: para comparar pocas categorías (temporadas, días).
function Rows({ data, fmt }) {
  const max = Math.max(1e-9, ...data.map(d => d.v));
  return <div className="group bars">{data.map(d => <div key={d.k} className={`bar-row ${d.hi ? "hi" : ""}`}><span>{d.label}</span><span className="tr"><i style={{ width: `${d.v / max * 100}%` }} /></span><b>{fmt(d.v)}</b>{d.note && <small className="bar-note">{d.note}</small>}</div>)}</div>;
}
function NumbersTable({ head, rows }) {
  return <details className="nums"><summary>Ver los números</summary><div className="nums-in"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div></details>;
}

/* ---------- REPORTES ---------- */
const DOW = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export function Reportes() {
  const { S, role, openSheet } = useMC();
  const [y, setY] = useState(T0.getFullYear());
  const Y = String(y);
  const sold = S.reservas.filter(r => SOLD.includes(r.state));
  // Ingresos por mes (fecha del pago).
  const inc = Array(12).fill(0), cnt = Array(12).fill(0);
  S.payments.forEach(p => { if (p.date.startsWith(Y)) { const m = +p.date.slice(5, 7) - 1; inc[m] += p.amount; if (!p.refund) cnt[m]++; } });
  // Noches vendidas y lo cobrado repartido por noche.
  const nightsM = Array(12).fill(0); const seas = { alta: { n: 0, $: 0, all: 0 }, media: { n: 0, $: 0, all: 0 }, baja: { n: 0, $: 0, all: 0 } };
  const dowN = Array(7).fill(0), dowAll = Array(7).fill(0);
  const until = y < T0.getFullYear() ? `${Y}-12-31` : y === T0.getFullYear() ? TODAY : null;   // para los porcentajes, solo noches que ya pasaron

  sold.forEach(r => { const ns = nightsList(r); const per = ns.length ? r.paid / ns.length : 0;
    ns.forEach(s => { if (!s.startsWith(Y)) return; nightsM[+s.slice(5, 7) - 1]++; const k = season(s); seas[k].$ += per; if (until && s < until) seas[k].n++; if (until && s < until) dowN[(parse(s).getDay() + 6) % 7]++; }); });
  if (until) for (let s = `${Y}-01-01`; s < until; s = addDays(s, 1)) { seas[season(s)].all++; dowAll[(parse(s).getDay() + 6) % 7]++; }
  const total = inc.reduce((a, b) => a + b, 0), nightsY = nightsM.reduce((a, b) => a + b, 0);
  const pastNights = until ? Object.values(seas).reduce((a, s) => a + s.all, 0) : 0, soldPast = until ? Object.values(seas).reduce((a, s) => a + s.n, 0) : 0;
  const occ = pastNights ? Math.round(soldPast / pastNights * 100) : null;
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const dowP = DOW.map((d, i) => ({ k: d, label: d, v: pct(dowN[i], dowAll[i]) }));
  // Pistas para promociones.
  const tips = [];
  if (until && soldPast > 0) {
    const low = dowP.slice().sort((a, b) => a.v - b.v).slice(0, 2);
    if (low[0].v < 40) tips.push(<>Los <b>{low.map(d => d.label.toLowerCase()).join(" y ")}</b> son las noches más vacías ({low[0].v}% y {low[1].v}% ocupadas). Una promoción entre semana podría llenarlas.</>);
    const sb = pct(seas.baja.n, seas.baja.all);
    if (seas.baja.all > 0 && sb < 30) tips.push(<>En <b>temporada baja</b> la casa se llena solo el {sb}% de las noches. Es el mejor momento para promociones.</>);
    const pastM = inc.map((v, i) => [v, i]).filter(([, i]) => `${Y}-${String(i + 1).padStart(2, "0")}` < TODAY.slice(0, 7));
    if (pastM.length > 2) { const [v, i] = pastM.sort((a, b) => a[0] - b[0])[0]; tips.push(<><b>{MESL[i][0].toUpperCase() + MESL[i].slice(1)}</b> fue el mes con menos ingresos ({money(v)}). Vale la pena preparar algo para ese mes el próximo año.</>); }
  }
  const monthData = inc.map((v, i) => ({ k: i, label: MES[i][0].toUpperCase(), full: `${MESL[i]} ${y}`, v, note: cnt[i] ? `${cnt[i]} ${cnt[i] === 1 ? "pago" : "pagos"}` : "sin pagos", dim: y === T0.getFullYear() && i > T0.getMonth() }));
  return <>
    <Head title="Reportes" lead="Ingresos y ocupación del año, para decidir cuándo sacar promociones.">
      <div className="stats"><div className="stat"><b>{money(total)}</b><span>ingresos en {y}</span></div><div className="stat"><b>{nightsY}</b><span>noches vendidas</span></div><div className="stat"><b>{occ == null ? "—" : <>{occ}<small>%</small></>}</b><span>ocupación{y === T0.getFullYear() ? " hasta hoy" : ""}</span></div></div></Head>
    {["direccion","admin"].includes(role) && <div className="btns" style={{ marginTop: 18 }}><button className="btn plain press" onClick={() => openSheet("reporte")}><Icon n="receipt" w="f" />Reporte del mes en PDF</button><L className="btn plain press" to="flujo"><Icon n="reportes" w="f" />Flujo de caja</L><L className="btn plain press" to="rentabilidad"><Icon n="money" w="f" />Rentabilidad por estadía</L></div>}
    <div className="year-nav"><button className="icon-btn press" onClick={() => setY(y - 1)} aria-label="Año anterior"><Icon n="chevL" c="s" /></button><b>{y}</b><button className="icon-btn press" onClick={() => setY(y + 1)} disabled={y >= T0.getFullYear() + 1} aria-label="Año siguiente"><Icon n="chev" c="s" /></button></div>

    {tips.length > 0 && <section className="sec"><div className="sec-h">Ideas para promociones</div><div className="group">{tips.map((t, i) => <div key={i} className="row" style={{ alignItems: "flex-start" }}><span className="ico" style={{ background: "var(--sol)", color: "var(--alga)" }}><Icon n="sparkle" c="s" w="f" /></span><span className="grow" style={{ whiteSpace: "normal", fontWeight: 600 }}>{t}</span></div>)}</div></section>}

    <section className="sec"><div className="sec-h">Ingresos por mes</div><div className="card chart-card"><Columns data={monthData} fmt={v => money(v)} label={`Ingresos por mes en ${y}`} />
      <NumbersTable head={["Mes", "Ingresos", "Pagos"]} rows={inc.map((v, i) => [MESL[i], money(v), cnt[i]])} /></div>
      <p className="sec-f">Por la fecha en que entró cada pago.</p></section>

    <section className="sec"><div className="sec-h">Noches vendidas por mes</div><div className="card chart-card"><Columns data={nightsM.map((v, i) => ({ k: i, label: MES[i][0].toUpperCase(), full: `${MESL[i]} ${y}`, v, note: `de ${new Date(y, i + 1, 0).getDate()} noches` }))} fmt={v => `${Math.round(v)}`} label={`Noches vendidas por mes en ${y}`} />
      <NumbersTable head={["Mes", "Noches", "Ocupación"]} rows={nightsM.map((v, i) => [MESL[i], v, `${pct(v, new Date(y, i + 1, 0).getDate())}%`])} /></div>
      <p className="sec-f">Incluye las reservas confirmadas que todavía no llegan.</p></section>

    <section className="sec"><div className="sec-h">Por temporada</div>
      <Rows fmt={v => money(v)} data={Object.keys(SEASONS).map(k => ({ k, label: SEASONS[k].replace("Temporada ", "").replace(/^./, c => c.toUpperCase()), v: seas[k].$, note: until ? `${pct(seas[k].n, seas[k].all)}% de las noches ocupadas` : `${seas[k].$ ? "" : "Sin datos"}` }))} />
      <p className="sec-f">{Object.keys(SEASONS).map(k => `${SEASONS[k]}: ${SEASON_DESC[k].toLowerCase()}`).join(" ")} Lo cobrado de cada reserva se reparte entre sus noches.</p></section>

    {until && <section className="sec"><div className="sec-h">Qué noches se llenan</div>
      <Rows fmt={v => `${v}%`} data={dowP.map(d => ({ ...d, hi: d.v === Math.max(...dowP.map(x => x.v)) && d.v > 0 }))} />
      <p className="sec-f">Porcentaje de noches ocupadas según el día en que empieza la noche{y === T0.getFullYear() ? ", hasta hoy" : ""}.</p></section>}

    <TableroSolicitudes y={y} />
  </>;
}

/* ---------- Tablero de solicitudes (en Reportes) ----------
   De dónde llegan las solicitudes del año, cuántas terminan en reserva y qué tan rápido se
   responden. Una solicitud es toda reserva creada ese año (todas empiezan como solicitud, salvo
   las que se anotan ya pagadas con «Nueva reserva», que cuentan como solicitudes que se pagaron). */
const ESTADOS_FIN = [
  { k: "pagada", label: "Se pagaron", st: SOLD },
  { k: "curso", label: "Todavía en conversación", st: SOLICITUD },
  { k: "no_siguio", label: "No siguieron", st: ["no_siguio"] },
  { k: "sin_cupo", label: "Sin cupo", st: ["rechazada"] },
  { k: "vencida", label: "Se venció el apartado o la fecha", st: ["vencida"] },
  { k: "cancelada", label: "Canceladas", st: ["cancelada"] }
];
const finDe = r => ESTADOS_FIN.find(e => e.st.includes(r.state))?.k || "curso";
const RESP = [
  { k: "1h", label: "Menos de 1 hora", max: 1 },
  { k: "12h", label: "De 1 a 12 horas", max: 12 },
  { k: "24h", label: "De 12 a 24 horas", max: 24 },
  { k: "mas", label: "Más de 24 horas", max: Infinity }
];
function TableroSolicitudes({ y }) {
  const { S } = useMC();
  const sol = S.reservas.filter(r => r.created && new Date(r.created).getFullYear() === y);
  if (!sol.length) return <section className="sec"><div className="sec-h">Solicitudes</div><div className="group"><Empty icon="solicitudes">Todavía no hay solicitudes en {y}.</Empty></div></section>;
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  const pagada = r => finDe(r) === "pagada";
  const cerradas = sol.filter(r => finDe(r) !== "curso");
  const conv = pct(cerradas.filter(pagada).length, cerradas.length);
  // Primera respuesta: la primera nota de la conversación (0019) menos la hora en que llegó.
  const primera = {}; (S.notes || []).forEach(n => { if (!primera[n.res] || n.at < primera[n.res]) primera[n.res] = n.at; });
  const horas = sol.filter(r => primera[r.id]).map(r => (primera[r.id] - r.created) / 36e5).filter(h => h >= 0);
  const med = horas.length ? horas.slice().sort((a, b) => a - b)[Math.floor(horas.length / 2)] : null;
  const fmtH = h => h == null ? "—" : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;
  // Por mes
  const porMes = Array(12).fill(0), pagMes = Array(12).fill(0);
  sol.forEach(r => { const m = new Date(r.created).getMonth(); porMes[m]++; if (pagada(r)) pagMes[m]++; });
  const mesData = porMes.map((v, i) => ({ k: i, label: MES[i][0].toUpperCase(), full: `${MESL[i]} ${y}`, v, note: v ? `${pagMes[i]} se ${pagMes[i] === 1 ? "pagó" : "pagaron"} (${pct(pagMes[i], v)}%)` : "ninguna", dim: y === T0.getFullYear() && i > T0.getMonth() }));
  // Por canal
  const canal = {}; sol.forEach(r => { const c = r.channel || "Sin canal"; canal[c] = canal[c] || { n: 0, p: 0, cerr: 0 }; canal[c].n++; if (finDe(r) !== "curso") canal[c].cerr++; if (pagada(r)) canal[c].p++; });
  const canalData = Object.entries(canal).sort((a, b) => b[1].n - a[1].n).map(([k, c]) => ({ k, label: k, v: c.n, note: c.cerr ? `${pct(c.p, c.cerr)}% terminan en reserva` : "todas en curso" }));
  const mejor = canalData.filter(c => canal[c.k].cerr >= 3).sort((a, b) => pct(canal[b.k].p, canal[b.k].cerr) - pct(canal[a.k].p, canal[a.k].cerr))[0];
  // Cómo terminan
  const finData = ESTADOS_FIN.map(e => ({ k: e.k, label: e.label, v: sol.filter(r => finDe(r) === e.k).length })).filter(d => d.v > 0).map(d => ({ ...d, note: `${pct(d.v, sol.length)}%`, hi: d.k === "pagada" }));
  const respData = RESP.map((b, i) => ({ k: b.k, label: b.label, v: horas.filter(h => h < b.max && (i === 0 || h >= RESP[i - 1].max)).length })).map(d => ({ ...d, note: `${pct(d.v, horas.length)}%` }));
  return <>
    <section className="sec"><div className="sec-h">Solicitudes</div>
      <div className="card kpis">
        <div className="kpi"><b>{sol.length}</b><span>solicitudes en {y}</span></div>
        <div className="kpi"><b>{cerradas.length ? <>{conv}<small>%</small></> : "—"}</b><span>terminan en reserva</span></div>
        <div className="kpi"><b>{fmtH(med)}</b><span>tarda la primera respuesta (mitad de los casos)</span></div>
      </div>
      <p className="sec-f">El porcentaje cuenta solo las que ya se cerraron (pagaron, no siguieron, sin cupo, vencidas o canceladas).{mejor ? ` El canal que más termina en reserva es ${mejor.label}.` : ""}</p></section>

    <section className="sec"><div className="sec-h">Solicitudes por mes</div><div className="card chart-card"><Columns data={mesData} fmt={v => `${v}`} label={`Solicitudes por mes en ${y}`} />
      <NumbersTable head={["Mes", "Solicitudes", "Se pagaron", "%"]} rows={porMes.map((v, i) => [MESL[i], v, pagMes[i], v ? `${pct(pagMes[i], v)}%` : "—"])} /></div>
      <p className="sec-f">Por el día en que llegó cada solicitud.</p></section>

    <section className="sec"><div className="sec-h">De dónde llegan</div><Rows fmt={v => `${v}`} data={canalData} />
      <p className="sec-f">Cuántas llegaron por cada canal y, de las que ya se cerraron, cuántas se pagaron.</p></section>

    <section className="sec"><div className="sec-h">Cómo terminan</div><Rows fmt={v => `${v}`} data={finData} /></section>

    {horas.length > 0 && <section className="sec"><div className="sec-h">Qué tan rápido respondemos</div><Rows fmt={v => `${v}`} data={respData} />
      <p className="sec-f">Desde que llega la solicitud hasta la primera nota de la conversación. La meta es responder en menos de {RESPONDER_H} horas. Cuenta desde que se usan las notas en Solicitudes.</p></section>}
  </>;
}

/* ---------- EQUIPO ---------- */
export function Equipo() {
  const { S, role, openSheet } = useMC();
  return <>
    <Head title="Equipo" lead="Un rol por puesto del organigrama. Cada persona entra con su propio usuario y ve solo lo que le toca. Una persona puede tener dos roles." />
    <section className="sec"><div className="sec-h">Roles</div><div className="group inset-av">{Object.entries(ROLES).filter(([k, r]) => !r.legacy || S.team.some(p => (p.roles || []).includes(k))).map(([k, r]) => { const people = S.team.filter(p => (p.roles || []).includes(k)); return (
      <button key={k} className="row press" onClick={() => openSheet("role", { id: k })}><span className="avatar m" style={{ background: `var(--r-${k})`, color: `var(--r-${k}-ink)` }}><Icon n={r.icon} c="s" w="d" /></span><span className="grow"><span className="t">{r.name}</span><span className="st">{people.length ? people.map(p => p.name).join(", ") : "Sin personas todavía"}</span></span><Icon n="chev" c="s chev" /></button>); })}</div></section>
    <section className="sec"><div className="sec-h">Personas</div><div className="group inset-av">{S.team.length ? S.team.map(p =>
      <button key={p.id} className="row press" onClick={() => openSheet("person", { id: p.id })}><span className="avatar m" style={{ background: "var(--accent-bg)", color: "var(--accent-ink)" }}>{initials(p.name)}</span><span className="grow"><span className="t">{p.name}</span><span className="st">{(p.roles || []).length ? p.roles.map(x => ROLES[x]?.name).join(" y ") : "Sin rol: no puede entrar todavía"}</span></span>{S.dispositivos && (p.roles || []).length > 0 && (() => { const e = estadoApp(S, p.id); return <span className={`tag ${e.c}`}>{e.t}</span>; })()}<Icon n="chev" c="s chev" /></button>) : <Empty icon="huespedes">Todavía no hay personas.</Empty>}</div>
      {(S.dispositivos || []).length > 0 && ["direccion","admin"].includes(role) && <p className="sec-f">«Con avisos»: tiene el panel en su teléfono y le llegan los avisos. A quien diga «Sin la app», pídele que abra el panel en su teléfono y siga los pasos de Hoy.</p>}
      <p className="sec-f">Para sumar a alguien: Supabase › Authentication › Users › Invite user. Aparece aquí y le asignas el rol.</p></section>
  </>;
}

/* ---------- MÁS ---------- */
export function Mas() {
  const { R, openSheet } = useMC();
  return <>
    <Head title="Más" />
    {menuDe(R.more).map(g => <section key={g.t} className="sec"><div className="sec-h">{g.t}</div><div className="group inset-ico">{g.items.map(({ v, sub }) => [v, ...sub].map((t, i) => i
      ? <L key={t} className="row press mas-sub" to={t}><span className="grow"><span className="t">{VIEWS[t]}</span></span><Icon n="chev" c="s chev" /></L>
      : <L key={t} className="row press" to={t}><span className="ico mas-ico"><Icon n={t} c="s" /></span><span className="grow"><span className="t">{VIEWS[t]}</span></span><Icon n="chev" c="s chev" /></L>))}</div></section>)}
    <section className="sec"><div className="group"><button className="row press" onClick={() => openSheet("profile")}><span className="grow"><span className="t" style={{ color: "var(--accent-ink)" }}>Mi perfil</span></span><Icon n="chev" c="s chev" /></button></div></section>
  </>;
}

/* ---------- CONTROL (solo Dirección): lo que hay que mirar ---------- */
export function Control() {
  const { S, act, openSheet } = useMC();
  const G = id => S.guests[id] || {};
  const who = uid => uid ? ((S.team.find(p => p.id === uid) || {}).name || "Alguien del equipo") : "El sistema";
  const [log, setLog] = useState(null);
  useEffect(() => { let on = true; act(async a => { const d = await a.bitacoraReciente(7); if (on) setLog(d); }, null, { quiet: true }).then(er => { if (er && on) setLog([]); }); return () => { on = false; }; }, []);
  const pend = (S.approvals || []).filter(a => a.state === "pendiente");
  const rech = (S.approvals || []).filter(a => a.state === "rechazada" && a.doneAt > Date.now() - 30 * 864e5);
  // Reservas cobradas que no cuadran con su cotización.
  const paidStates = ["confirmada","casa","finalizada"];
  const desc = S.reservas.filter(r => paidStates.includes(r.state)).map(r => {
    const q = r.quoteId && (S.quotes || []).find(x => x.id === r.quoteId); const qt = q ? q.totals[r.plan] : null; const why = [];
    // «Sin cotización» solo para lo cobrado con el sistema nuevo (pagos con comprobante): las reservas de antes no tenían cotización con código.
    if (!r.quoteId && S.payments.some(p => p.res === r.id && p.proof)) why.push("confirmada sin cotización");
    else if (qt != null && Math.abs(qt - (r.total || 0)) > 0.009) why.push(`total ${money(r.total)} y la cotización dice ${money(qt)}`);
    if ((r.paid || 0) < (r.total || 0) - 0.009) why.push(`faltan ${money(r.total - r.paid)} por cobrar`);
    if ((r.paid || 0) > (r.total || 0) + 0.009) why.push(`se cobró ${money(r.paid - r.total)} de más`);
    return why.length ? { r, why } : null; }).filter(Boolean).sort((a, b) => a.r.in < b.r.in ? 1 : -1);
  // Efectivo: quién lo tiene.
  const cash = {}; S.payments.filter(p => (p.method || "").startsWith("Efectivo")).forEach(p => { const k = p.cashWith || "Sin anotar";
    const c = cash[k] ||= { usd: 0, bs: 0, n: 0, last: "" }; c.usd += p.amount; if (p.currency === "Bs" && p.orig) c.bs += p.orig; c.n++; if (p.date > c.last) c.last = p.date; });
  const raros = (log || []).map(e => ({ e, l: histLine(e, S) })).filter(x => x.l && x.l.raro);
  return <>
    <Head title="Control" lead="Solo Dirección ve esta pantalla. Lo que no cuadra, lo que espera aprobación y quién tiene el efectivo.">
      <div className="stats"><div className="stat"><b>{pend.length}</b><span>por aprobar</span></div><div className="stat"><b>{desc.length}</b><span>no cuadran</span></div><div className="stat"><b>{money(Object.values(cash).reduce((s, c) => s + c.usd, 0))}</b><span>en efectivo</span></div></div>
    </Head>
    <section className="sec"><div className="sec-h">Cobros por aprobar</div><div className="group">{pend.length ? pend.map(a => { const r = S.reservas.find(x => x.id === a.res);
      return <button key={a.id} className="row press" onClick={() => openSheet("aprob", { id: a.id })}><span className="ico" style={{ background: "var(--s-pre-bg)" }}><Icon n="clock" c="s" w="f" /></span><span className="grow"><span className="t">{r ? G(r.g).name : "Reserva"} · pidió {who(a.by)}</span><span className="st">{a.detail} · {ago(a.at)}</span></span><Icon n="chev" c="s chev" /></button>; })
      : <div className="row"><span className="st">Nada esperando aprobación.</span></div>}</div></section>
    <section className="sec"><div className="sec-h">Reservas que no cuadran</div><div className="group res">{desc.length ? desc.map(({ r, why }) => <ResRow key={r.id} r={r} extra={<span className="st" style={{ color: "var(--ink)", fontWeight: 700 }}>{why.join(" · ")}</span>} />)
      : <div className="row"><span className="st">Todas las reservas cobradas cuadran con su cotización.</span></div>}</div></section>
    <section className="sec"><div className="sec-h">Efectivo por persona</div><div className="group">{Object.keys(cash).length ? Object.entries(cash).sort((a, b) => b[1].usd - a[1].usd).map(([k, c]) => <div key={k} className="row"><span className="ico"><Icon n="pagos" c="s" w="f" /></span><span className="grow"><span className="t">{k}</span><span className="st">{c.n} {c.n === 1 ? "pago" : "pagos"}{c.bs ? ` · incluye Bs. ${Math.round(c.bs).toLocaleString("es-VE")}` : ""} · último {fdate(c.last)}</span></span><span className="val">{money(c.usd)}</span></div>)
      : <div className="row"><span className="st">No hay pagos en efectivo registrados.</span></div>}</div></section>
    <section className="sec"><div className="sec-h">Fuera de lo normal · últimos 7 días</div>{log == null ? <p className="sec-f">Cargando…</p> : <div className="group hist">{raros.length ? raros.map(({ e, l }) => { const r = e.reserva_id && S.reservas.find(x => x.id === e.reserva_id);
      return <button key={e.id} className="row press raro" onClick={() => e.huesped_id && openSheet("hist", { id: e.huesped_id })}><span className="ico"><Icon n="alert" c="s" w="f" /></span><span className="grow"><span className="t">{l.t}{r ? ` · ${G(r.g).name}` : ""}</span>{l.s && <span className="st">{l.s}</span>}<span className="st">{who(e.quien)} · {new Date(e.cuando).toLocaleString("es-VE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></span></button>; })
      : <div className="row"><span className="st">Nada fuera de lo normal esta semana.</span></div>}</div>}</section>
    {rech.length > 0 && <section className="sec"><div className="sec-h">Cobros rechazados · últimos 30 días</div><div className="group">{rech.map(a => { const r = S.reservas.find(x => x.id === a.res);
      return <button key={a.id} className="row press" onClick={() => openSheet("aprob", { id: a.id })}><span className="grow"><span className="t">{r ? G(r.g).name : "Reserva"} · rechazó {who(a.doneBy)}</span><span className="st">{a.detail}{a.note ? ` · ${a.note}` : ""}</span></span><Icon n="chev" c="s chev" /></button>; })}</div></section>}
  </>;
}

export const VIEW_CMP = { gastos: Gastos, inventario: Inventario, nomina: Nomina, fijos: Fijos, control: Control, solicitudes: Solicitudes, hoy: Hoy, reservas: Reservas, calendario: Calendario, huespedes: Huespedes, tareas: Tareas, cocina: Cocina, casa: Casa, pagos: Pagos, tarifas: Tarifas, reportes: Reportes, flujo: Flujo, rentabilidad: Rentabilidad, equipo: Equipo, mas: Mas };
