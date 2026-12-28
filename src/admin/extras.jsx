// La cuenta de extras de cada estadía (spec docs/specs/extras-estadia.md · migración 0051).
// Lo que se pide fuera del plan, la lavandería extra y los daños se anotan durante la estadía y se
// cobran al final, aparte del alojamiento: el total y el saldo de la reserva no cambian.
import { useState } from "react";
import { useMC, Icon, Chips, Err } from "./ui.jsx";
import { TODAY, money as money0, frange, fdate } from "./util.js";

export const PUEDEN_ANOTAR = ["direccion", "admin", "recepcion", "cocina", "servicio", "operaciones"];
export const VEN_CUENTA = ["direccion", "admin", "recepcion"];          // ven montos y cobran
const JEFES = ["direccion", "admin"];
export const TIPOS_EXTRA = { comida: "Comida", bebida: "Bebida", lavanderia: "Lavandería", dano: "Daño", otro: "Otro" };
const num = v => { const s = String(v ?? "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };
const r2 = n => Math.round(n * 100) / 100;
// Los extras llevan céntimos ($2,50): el formato general redondea a dólares enteros.
export const money = n => Math.abs(n % 1) > 0.004 ? (n < 0 ? "− $" : "$") + Math.abs(n).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : money0(n);
const cant = n => Number.isInteger(n) ? String(n) : String(n).replace(".", ",");

export const extrasDe = (S, id) => (S.extras || []).filter(x => x.res === id && !x.void);
export const debeExtras = (S, id) => r2(extrasDe(S, id).reduce((t, x) => t + x.qty * x.price, 0));
export const pagadoExtras = (S, id) => r2((S.payments || []).filter(p => p.res === id && p.kind === "Extras").reduce((t, p) => t + p.amount, 0));
export const faltaExtras = (S, id) => Math.max(0, r2(debeExtras(S, id) - pagadoExtras(S, id)));
// Durante la estadía: en casa, o confirmada si ya llegó el día; y unos días después de salir, para lo que quedó.
export const tieneCuenta = r => r.state === "casa" || (r.state === "confirmada" && r.in <= TODAY) || r.state === "finalizada";
export const enCasa = S => (S.reservas || []).filter(r => r.state === "casa");

// Bloque «Extras» en la ficha de la reserva.
export function BloqueExtras({ r }) {
  const { S, role, me, act, openSheet } = useMC();
  if (S.extrasPrecios == null || !PUEDEN_ANOTAR.includes(role) || !tieneCuenta(r)) return null;
  const xs = extrasDe(S, r.id), ve = VEN_CUENTA.includes(role), debe = debeExtras(S, r.id), falta = faltaExtras(S, r.id);
  if (!xs.length && r.state === "finalizada" && !ve) return null;
  const quitar = x => { const jefe = JEFES.includes(role), hoy = x.date === TODAY;
    const motivo = jefe && !hoy ? (window.prompt?.("¿Por qué se quita?") || "").trim() : "";
    if (jefe && !hoy && motivo.length < 3) return;
    act(a => a.anularExtra(x.id, motivo), `Quitado: ${x.name}`); };
  const puedeQuitar = x => JEFES.includes(role) || (x.by === me?.id && x.date === TODAY);
  return <section className="sec"><div className="sec-h">Extras{ve && debe > 0 && <span className="gx-req">{falta > 0 ? `faltan ${money(falta)}` : "cobrados"}</span>}</div>
    {xs.length > 0 && <div className="group dh-list">{xs.map(x => <div key={x.id} className="row"><span className="grow"><span className="t">{cant(x.qty)} × {x.name}</span>
        <span className="st">{fdate(x.date)}{x.note ? ` · ${x.note}` : ""}{x.kind === "dano" ? " · daño" : ""}</span></span>
      {ve && <span className="dh-r"><b>{money(x.qty * x.price)}</b></span>}
      {puedeQuitar(x) && <button type="button" className="btn small plain press xt-q" onClick={() => quitar(x)} aria-label={`Quitar ${x.name}`}><Icon n="close" c="s" /></button>}</div>)}
      {ve && <div className="row xt-tot"><span className="grow"><span className="t">Total</span>{pagadoExtras(S, r.id) > 0 && <span className="st">Pagado {money(pagadoExtras(S, r.id))}</span>}</span><span className="dh-r"><b>{money(debe)}</b></span></div>}</div>}
    {!xs.length && <p className="sec-f" style={{ marginTop: 0 }}>Nada anotado. Lo que pidan fuera del plan, la lavandería extra o un daño se anota aquí y se cobra al final, aparte del alojamiento.</p>}
    <div className="btns"><button type="button" className="btn small plain press" onClick={() => openSheet("extra", { id: r.id })}><Icon n="plus" w="b" />Anotar extra</button>
      {ve && falta > 0 && <button type="button" className="btn small press" onClick={() => openSheet("cobrarExtras", { id: r.id })}><Icon n="pagos" w="f" />Cobrar extras · {money(falta)}</button>}</div>
  </section>;
}

// Anotar un extra: de la lista de precios (todos) o con precio libre (Dirección y Administración).
export function ExtraSheet({ id }) {
  const { S, role, act, closeSheet } = useMC();
  const r = S.reservas.find(x => x.id === id), g = S.guests[r?.g] || {};
  const lista = (S.extrasPrecios || []).filter(p => p.active);
  const jefe = JEFES.includes(role), ve = VEN_CUENTA.includes(role);
  const [sel, setSel] = useState(lista[0]?.id || (jefe ? "libre" : "")), [q, setQ] = useState("1"), [nota, setNota] = useState("");
  const [nombre, setNombre] = useState(""), [precio, setPrecio] = useState(""), [tipo, setTipo] = useState("otro");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!r) return <p className="sec-f">Esta reserva ya no está.</p>;
  const p = lista.find(x => x.id === sel), n = num(q);
  const guardar = async e => { e.preventDefault(); setErr("");
    if (!(n > 0)) return setErr("Escribe la cantidad.");
    if (sel === "libre" && (nombre.trim().length < 2 || !(num(precio) > 0))) return setErr("Escribe qué es y su precio.");
    if (!sel) return setErr("Elige el extra.");
    setBusy(true);
    const e2 = await act(a => a.anotarExtra(sel === "libre" ? { reserva_id: r.id, nombre: nombre.trim(), tipo, precio_usd: num(precio), cantidad: n, nota: nota.trim() } : { reserva_id: r.id, precio_id: sel, cantidad: n, nota: nota.trim() }),
      `Anotado a ${(g.name || "la estadía").split(" ")[0]}`);
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={guardar}>
    <p className="sec-f" style={{ marginTop: 0 }}>{g.name} · {frange(r.in, r.out)}. Se suma a su cuenta de extras y se cobra al final, aparte del alojamiento.</p>
    {!lista.length && !jefe ? <p className="sec-f">Todavía no hay lista de precios. Pídele a Dirección que la arme en Tarifas › Extras.</p> : <>
      <section className="sec"><div className="sec-h">Qué es</div>
        <Chips value={sel} onChange={setSel} label="Extra" options={[...lista.map(x => [x.id, ve ? `${x.name} · ${money(x.price)}` : x.name]), ...(jefe ? [["libre", "Otro…"]] : [])]} /></section>
      {sel === "libre" && <section className="sec"><div className="group">
        <div className="row"><label className="k" htmlFor="xtN">Qué es</label><input id="xtN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Copa rota" maxLength={60} /></div>
        <div className="row"><label className="k" htmlFor="xtP">Precio</label><span className="pre">$</span><input id="xtP" className="field-in money" inputMode="decimal" value={precio} onChange={e => setPrecio(e.target.value)} placeholder="0" /></div></div>
        <div style={{ marginTop: 10 }}><Chips value={tipo} onChange={setTipo} label="Tipo" options={Object.entries(TIPOS_EXTRA)} /></div></section>}
      <section className="sec"><div className="group">
        <div className="row"><label className="k" htmlFor="xtQ">Cantidad</label><input id="xtQ" className="field-in money" inputMode="decimal" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="row"><label className="k" htmlFor="xtNo">Nota</label><input id="xtNo" className="field-in" value={nota} onChange={e => setNota(e.target.value)} placeholder="Opcional" maxLength={200} /></div></div>
        {ve && n > 0 && (p || num(precio) > 0) && <p className="sec-f">Suma {money(n * (p ? p.price : num(precio)))} a la cuenta.</p>}</section>
      <Err msg={err} />
      <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Anotar"}</button></div></>}
  </form>;
}

// Lista de precios (Tarifas › Extras): la arman Dirección y Administración.
export function PreciosExtras() {
  const { S, role, openSheet } = useMC();
  if (S.extrasPrecios == null || !JEFES.includes(role)) return null;
  const xs = S.extrasPrecios.filter(x => x.active);
  return <section className="sec"><div className="sec-h"><h2>Extras</h2></div>
    {xs.length ? <div className="group dh-list">{xs.map(x => <button key={x.id} type="button" className="row press" onClick={() => openSheet("precioExtra", { id: x.id })}>
      <span className="grow"><span className="t">{x.name}</span><span className="st">{TIPOS_EXTRA[x.kind]}</span></span><span className="dh-r"><b>{money(x.price)}</b></span><Icon n="chev" c="s chev" /></button>)}</div>
      : <p className="sec-f" style={{ marginTop: 0 }}>Lo que se cobra aparte del plan: refrescos, snacks, un plato adicional, la lavandería extra de batas, una copa rota… El equipo los elige de esta lista al anotarlos.</p>}
    <div className="btns"><button type="button" className="btn plain press" onClick={() => openSheet("precioExtra", {})}><Icon n="plus" w="b" />Agregar extra</button></div></section>;
}
export function PrecioExtraSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const x = (S.extrasPrecios || []).find(p => p.id === id);
  const [nombre, setNombre] = useState(x?.name || ""), [precio, setPrecio] = useState(x ? String(x.price) : ""), [tipo, setTipo] = useState(x?.kind || "bebida");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const guardar = async e => { e.preventDefault(); setErr("");
    if (nombre.trim().length < 2 || !(num(precio) > 0)) return setErr("Escribe el nombre y el precio.");
    setBusy(true); const e2 = await act(a => a.guardarPrecioExtra({ id: x?.id, nombre: nombre.trim(), tipo, precio_usd: num(precio) }), "Guardado"); setBusy(false);
    if (e2) setErr(e2); else closeSheet(); };
  const quitar = async () => { setBusy(true); const e2 = await act(a => a.guardarPrecioExtra({ id: x.id, activo: false }), "Quitado de la lista"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={guardar}>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="peN">Nombre</label><input id="peN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Refresco" maxLength={60} autoFocus={!x} /></div>
      <div className="row"><label className="k" htmlFor="peP">Precio</label><span className="pre">$</span><input id="peP" className="field-in money" inputMode="decimal" value={precio} onChange={e => setPrecio(e.target.value)} placeholder="0" /></div></div></section>
    <section className="sec"><div className="sec-h">Tipo</div><Chips value={tipo} onChange={setTipo} label="Tipo" options={Object.entries(TIPOS_EXTRA)} /></section>
    {x && <p className="sec-f">Cambiar el precio no cambia lo que ya se anotó.</p>}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Guardar"}</button>
      {x && <button type="button" className="btn plain press" disabled={busy} onClick={quitar}>Quitar de la lista</button>}</div>
  </form>;
}
