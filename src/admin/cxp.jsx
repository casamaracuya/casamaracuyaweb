// Cuentas por pagar y proveedores (spec docs/specs/cuentas-por-pagar.md · migración 0046).
// Dirección y Administración anotan las facturas que se deben y las pagan completas o por partes.
// Cada pago es un gasto ligado a su factura, en la categoría de la factura.
import { useState } from "react";
import { useMC, Icon, Seg, Chips, Err, Empty } from "./ui.jsx";
import { TODAY, addDays, fdate, money } from "./util.js";
import { leerFotoComprobante } from "../lib/api.js";
import { cajaNombre } from "./gastos.jsx";
import { saldos, bs } from "./hoydir.jsx";

const num = v => { const s = String(v ?? "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };
const enMon = (cur, v) => cur === "VES" ? bs(v) : money(v);
export const pagadoDe = (S, id) => (S.movs || []).filter(m => m.cxp === id).reduce((s, m) => s + (m.cxpAmt || 0), 0);
export const faltaDe = (S, c) => Math.max(0, Math.round((c.amount - pagadoDe(S, c.id)) * 100) / 100);
export const abiertas = S => (S.cxp || []).filter(c => ["pendiente", "abonada"].includes(c.state)).sort((a, b) => a.due < b.due ? -1 : 1);
const provN = (S, id) => (S.provs || []).find(p => p.id === id)?.name || "Proveedor";
const dias = d => Math.round((new Date(d + "T12:00:00") - new Date(TODAY + "T12:00:00")) / 864e5);
export const venceTxt = d => { const n = dias(d); return n < 0 ? `vencida hace ${-n} ${-n === 1 ? "día" : "días"}` : n === 0 ? "vence hoy" : n === 1 ? "vence mañana" : n <= 7 ? `vence en ${n} días` : `vence el ${fdate(d)}`; };
// Total por pagar en dólares (lo que está en Bs. se pasa con la tasa del día).
export const totalPorPagar = S => { const t = S.tasa?.usd || null; return abiertas(S).reduce((s, c) => s + (c.cur === "VES" ? (t ? faltaDe(S, c) / t : 0) : faltaDe(S, c)), 0); };

/* ---------- Gastos → Por pagar ---------- */
export function PorPagar() {
  const { S, openSheet } = useMC();
  if (!S.cxp) return null; // aún sin la migración 0046
  const ab = abiertas(S), venc = ab.filter(c => c.due < TODAY), prox = ab.filter(c => c.due >= TODAY && c.due <= addDays(TODAY, 7));
  return <section className="sec"><div className="sec-h"><h2>Por pagar</h2><button type="button" onClick={() => openSheet("cuentaNueva", {})}>Anotar factura</button></div>
    {ab.length > 0 && <p className={`pr-tot ${venc.length ? "pasa" : ""}`}>Se deben {money(totalPorPagar(S))}{venc.length ? ` · ${venc.length} vencida${venc.length > 1 ? "s" : ""}` : prox.length ? ` · ${prox.length} vence${prox.length > 1 ? "n" : ""} esta semana` : ""}</p>}
    <div className="group">{ab.length ? ab.map(c => <CxRow key={c.id} c={c} />) : <div className="row"><span className="st">No hay facturas por pagar. Anótalas cuando lleguen y aquí verás cuándo vence cada una.</span></div>}
      <button type="button" className="row press" onClick={() => openSheet("proveedores", {})}><span className="grow"><span className="t">Proveedores</span><span className="st">{(S.provs || []).filter(p => p.active).length || "Ninguno todavía"}{(S.provs || []).filter(p => p.active).length ? " · ver fichas e historial" : ""}</span></span><Icon n="chev" c="s" /></button></div>
  </section>;
}
function CxRow({ c }) {
  const { S, openSheet } = useMC();
  const falta = faltaDe(S, c), n = dias(c.due);
  return <button type="button" className={`row press cx-row ${n < 0 ? "venc" : n <= 7 ? "prox" : ""}`} onClick={() => openSheet("cuenta", { id: c.id })}>
    <span className="grow"><span className="t">{provN(S, c.prov)}</span>
      <span className="st">{[c.concept || S.cats?.[c.cat]?.name, c.num && `N.º ${c.num}`].filter(Boolean).join(" · ")}</span>
      <span className="cx-due">{venceTxt(c.due)}{c.state === "abonada" ? ` · abonada, faltan ${enMon(c.cur, falta)}` : ""}</span></span>
    <span className="dh-money"><b>{enMon(c.cur, falta)}</b>{c.state === "abonada" && <small>de {enMon(c.cur, c.amount)}</small>}</span></button>;
}

/* ---------- Ver una factura ---------- */
export function CuentaSheet({ id }) {
  const { S, act, openSheet, closeSheet } = useMC();
  const [anular, setAnular] = useState(false), [motivo, setMotivo] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const c = (S.cxp || []).find(x => x.id === id);
  if (!c) return <p className="sec-f">Esta factura ya no está.</p>;
  const pagos = (S.movs || []).filter(m => m.cxp === c.id).sort((a, b) => a.date < b.date ? -1 : 1);
  const pagado = pagadoDe(S, c.id), falta = faltaDe(S, c);
  const ver = async p => { let u = null; await act(async a => { u = await a.verFactura(p); }, null, { quiet: true }); if (u) window.open(u, "_blank", "noopener"); };
  const doAnular = async () => { setErr(""); if (motivo.trim().length < 3) return setErr("Escribe por qué se anula."); setBusy(true);
    const e = await act(a => a.anularCuenta(c.id, motivo.trim()), "Factura anulada"); setBusy(false); if (e) setErr(e); else closeSheet(); };
  const row = (k, v) => v ? <div className="row"><span className="k">{k}</span><span className="grow" style={{ textAlign: "right" }}>{v}</span></div> : null;
  return <div className="form">
    <div className="me-top"><span className={`tag ${c.state === "pagada" ? "good" : c.state === "anulada" ? "" : c.due < TODAY ? "warn" : "gold"}`}>{{ pendiente: "Pendiente", abonada: "Abonada", pagada: "Pagada", anulada: "Anulada" }[c.state]}</span>
      <span className="me-cnt">{provN(S, c.prov)}</span></div>
    <section className="sec"><div className="group">
      {row("Monto", enMon(c.cur, c.amount))}{c.state !== "anulada" && row("Pagado", enMon(c.cur, pagado))}{["pendiente", "abonada"].includes(c.state) && row("Falta", <b>{enMon(c.cur, falta)}</b>)}
      {row("Vence", `${fdate(c.due)}${["pendiente", "abonada"].includes(c.state) ? ` · ${venceTxt(c.due)}` : ""}`)}{row("Factura", [c.num && `N.º ${c.num}`, fdate(c.date)].filter(Boolean).join(" · "))}
      {row("Categoría", S.cats?.[c.cat]?.name)}{row("Concepto", c.concept)}{c.state === "anulada" && row("Motivo", c.why)}
      {c.photo && <button type="button" className="row press" onClick={() => ver(c.photo)}><span className="grow"><span className="t">Ver la factura</span></span><Icon n="chev" c="s" /></button>}
    </div></section>
    {pagos.length > 0 && <section className="sec"><div className="sec-h">Pagos</div><div className="group">{pagos.map(m => { const cj = (S.cajas || []).find(x => x.id === m.from);
      return <button key={m.id} type="button" className="row press" onClick={() => openSheet("mov", { id: m.id })}><span className="grow"><span className="t">{enMon(cj?.cur, m.amount)}</span><span className="st">{fdate(m.date)} · desde {cajaNombre(S, cj)}</span></span><Icon n="chev" c="s" /></button>; })}</div></section>}
    <Err msg={err} />
    {["pendiente", "abonada"].includes(c.state) && !anular && <div className="btns"><button type="button" className="btn press" onClick={() => openSheet("pagarCuenta", { id: c.id })}><Icon n="check" w="b" />{c.state === "abonada" ? "Pagar o abonar lo que falta" : "Pagar o abonar"}</button>
      {c.state === "pendiente" && <button type="button" className="btn plain press" onClick={() => setAnular(true)}>Anular</button>}</div>}
    {anular && <><section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="cxAn">Por qué</label><input id="cxAn" className="field-in" value={motivo} maxLength={200} onChange={e => setMotivo(e.target.value)} placeholder="Ej.: vino duplicada" autoFocus /></div></div></section>
      <div className="btns"><button type="button" className="btn press" disabled={busy} onClick={doAnular}>Anular factura</button><button type="button" className="btn plain press" onClick={() => setAnular(false)}>Cancelar</button></div></>}
  </div>;
}

/* ---------- Anotar una factura ---------- */
export function CuentaNuevaSheet({ prov: provIni }) {
  const { S, act, closeSheet } = useMC();
  const provs = (S.provs || []).filter(p => p.active);
  const [prov, setProv] = useState(provIni || ""), [nuevo, setNuevo] = useState(provs.length === 0 && !provIni);
  const [nombre, setNombre] = useState(""), [numero, setNumero] = useState(""), [fecha, setFecha] = useState(TODAY), [vence, setVence] = useState(addDays(TODAY, 15));
  const [cur, setCur] = useState("USD"), [monto, setMonto] = useState(""), [cat, setCat] = useState(() => provs.find(p => p.id === provIni)?.cat || ""), [concepto, setConcepto] = useState("");
  const [foto, setFoto] = useState(null), [lect, setLect] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const cats = Object.entries(S.cats || {}).filter(([, c]) => !c.parent);
  const elegir = id => { setProv(id); const p = provs.find(x => x.id === id); if (p?.cat && !cat) setCat(p.cat); };
  const pick = async e => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setFoto(f); setLect("Leyendo la factura…");
    const d = await leerFotoComprobante(f, "factura");
    if (!d || d.error || d.es_comprobante === false) return setLect(d?.es_comprobante === false ? "No parece una factura: revisa los datos." : "");
    if (d.monto > 0 && !monto) setMonto(String(d.monto).replace(".", ","));
    if (d.moneda === "Bs") setCur("VES"); else if (d.moneda === "USD") setCur("USD");
    if (d.fecha) setFecha(d.fecha); if (d.referencia && !numero) setNumero(String(d.referencia).slice(0, 40));
    setLect("Llené lo que se lee en la factura: revísalo."); };
  const guardar = async e => { e.preventDefault(); setErr(""); const n = num(monto);
    if (nuevo ? nombre.trim().length < 2 : !prov) return setErr(nuevo ? "Escribe el nombre del proveedor." : "Elige el proveedor.");
    if (!(n > 0)) return setErr("Escribe el monto de la factura."); if (!cat) return setErr("Elige la categoría.");
    if (vence < fecha) return setErr("El vencimiento no puede ser antes de la fecha de la factura.");
    setBusy(true);
    const e2 = await act(a => a.anotarCuenta({ proveedor_id: nuevo ? null : prov, proveedor_nombre: nuevo ? nombre.trim() : null, numero: numero.trim(), fecha, vence, moneda: cur, monto: n, categoria: cat, concepto: concepto.trim() }, foto), "Factura anotada");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={guardar}>
    <section className="sec"><div className="sec-h">Proveedor</div>
      {!nuevo ? <><select className="field-in cx-sel" aria-label="Proveedor" value={prov} onChange={e => elegir(e.target.value)}><option value="">Elige…</option>{provs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button type="button" className="link-btn" onClick={() => setNuevo(true)}>Es un proveedor nuevo</button></>
        : <><div className="group"><div className="row"><label className="k" htmlFor="cxN">Nombre</label><input id="cxN" className="field-in" value={nombre} maxLength={80} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Gas Falcón" autoFocus /></div></div>
          {provs.length > 0 && <button type="button" className="link-btn" onClick={() => setNuevo(false)}>Elegir uno que ya está</button>}</>}</section>
    <section className="sec"><div className="sec-h">Foto de la factura <span className="gx-req">opcional</span></div>
      <label className="btn small plain press cx-foto"><Icon n="receipt" w="f" />{foto ? "Cambiar foto" : "Tomar o subir foto"}<input type="file" accept="image/*,application/pdf" onChange={pick} hidden /></label>
      {lect && <p className="sec-f">{lect}</p>}</section>
    <section className="sec"><Seg value={cur} onChange={setCur} label="Moneda" options={[["USD", "Dólares"], ["VES", "Bolívares"]]} />
      <div className="group" style={{ marginTop: 8 }}>
      <div className="row"><label className="k" htmlFor="cxM">Monto</label><span className="pr-in"><span>{cur === "VES" ? "Bs." : "$"}</span><input id="cxM" className="field-in money" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} placeholder="0" /></span></div>
      <div className="row"><label className="k" htmlFor="cxNum">N.º de factura</label><input id="cxNum" className="field-in" value={numero} maxLength={40} onChange={e => setNumero(e.target.value)} placeholder="Opcional" /></div>
      <div className="row"><label className="k" htmlFor="cxF">Fecha</label><input id="cxF" type="date" className="field-in" max={TODAY} value={fecha} onChange={e => setFecha(e.target.value)} /></div>
      <div className="row"><label className="k" htmlFor="cxV">Vence</label><input id="cxV" type="date" className="field-in" min={fecha} value={vence} onChange={e => setVence(e.target.value)} /></div>
      <div className="row"><label className="k" htmlFor="cxC">Concepto</label><input id="cxC" className="field-in" value={concepto} maxLength={140} onChange={e => setConcepto(e.target.value)} placeholder="Ej.: Recarga de gas" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Categoría</div><Chips value={cat} onChange={setCat} label="Categoría" options={cats.map(([k, c]) => [k, c.name])} /></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Anotar factura"}</button></div>
    <p className="sec-f">Queda por pagar hasta que la pagues. Puedes pagarla completa o por partes, según lo que cuadres con el proveedor.</p>
  </form>;
}

/* ---------- Pagar o abonar ---------- */
export function PagarCuentaSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const c = (S.cxp || []).find(x => x.id === id);
  const casa = (S.cajas || []).filter(x => x.active && x.kind === "casa"), sal = saldos(S);
  const [caja, setCaja] = useState(() => casa.find(x => x.cur === c?.cur)?.id || casa[0]?.id || "");
  const cj = casa.find(x => x.id === caja), falta = c ? faltaDe(S, c) : 0, tasa = S.tasa?.usd || null;
  // Lo que falta, en la moneda de la cuenta elegida.
  const sugerido = !c || !cj ? 0 : cj.cur === c.cur ? falta : cj.cur === "USD" ? (tasa ? Math.round(falta / tasa * 100) / 100 : 0) : (tasa ? Math.round(falta * tasa * 100) / 100 : 0);
  const [monto, setMonto] = useState(() => String(sugerido || "").replace(".", ",")), [fecha, setFecha] = useState(TODAY);
  const [foto, setFoto] = useState(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!c) return <p className="sec-f">Esta factura ya no está.</p>;
  const n = num(monto);
  const abona = !cj || !(n > 0) ? 0 : cj.cur === c.cur ? n : cj.cur === "USD" ? n * (tasa || 0) : n / (tasa || 1);
  const pagar = async e => { e.preventDefault(); setErr("");
    if (!cj) return setErr("Elige de qué cuenta sale."); if (!(n > 0)) return setErr("Escribe cuánto pagas.");
    if (!foto && !c.photo) return setErr("Falta la foto del comprobante de pago o de la factura.");
    if (abona > falta + 0.01) return setErr(`Eso es más de lo que falta (${enMon(c.cur, falta)}).`);
    setBusy(true); const e2 = await act(a => a.pagarCuenta({ id: c.id, caja_origen: cj.id, monto: n, fecha, tasa: cj.cur !== c.cur || cj.cur === "VES" ? tasa : null }, foto),
      abona >= falta - 0.01 ? "Factura pagada" : "Abono guardado"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={pagar}>
    <p className="sec-f" style={{ marginTop: 0 }}>{provN(S, c.prov)} · faltan <b>{enMon(c.cur, falta)}</b> de {enMon(c.cur, c.amount)}</p>
    {casa.length === 0 ? <Empty icon="gastos">Primero crea las cuentas de la casa en Gastos.</Empty> : <>
    <section className="sec"><div className="sec-h">Sale de</div><div className="gx-cajas">{casa.map(x => <button key={x.id} type="button" className="gx-caja press" aria-pressed={caja === x.id}
      onClick={() => { setCaja(x.id); const s = x.cur === c.cur ? falta : x.cur === "USD" ? (tasa ? Math.round(falta / tasa * 100) / 100 : 0) : (tasa ? Math.round(falta * tasa * 100) / 100 : 0); setMonto(String(s || "").replace(".", ",")); }}>
      <span>{cajaNombre(S, x)}</span><small>{enMon(x.cur, sal[x.id] || 0)}</small></button>)}</div></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="pcM">Pagas</label><span className="pr-in"><span>{cj?.cur === "VES" ? "Bs." : "$"}</span><input id="pcM" className="field-in money" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} /></span></div>
      <div className="row"><label className="k" htmlFor="pcF">Fecha</label><input id="pcF" type="date" className="field-in" max={TODAY} value={fecha} onChange={e => setFecha(e.target.value)} /></div>
    </div>
      {cj && cj.cur !== c.cur && n > 0 && <p className="sec-f">{tasa ? `Con la tasa BCV de hoy (Bs. ${tasa.toLocaleString("es-VE")}) abona ${enMon(c.cur, abona)}.` : "Falta la tasa BCV de hoy para convertir."}</p>}
      {n > 0 && abona < falta - 0.01 && <p className="sec-f">Es un abono: quedarán {enMon(c.cur, falta - abona)} por pagar.</p>}</section>
    <section className="sec"><div className="sec-h">Comprobante del pago {c.photo ? <span className="gx-req">opcional</span> : <span className="gx-req">obligatorio</span>}</div>
      <label className="btn small plain press cx-foto"><Icon n="receipt" w="f" />{foto ? "Cambiar foto" : "Tomar o subir foto"}<input type="file" accept="image/*,application/pdf" onChange={e => { setFoto(e.target.files?.[0] || null); e.target.value = ""; }} hidden /></label>
      {!foto && c.photo && <p className="sec-f">Si no subes otra, el gasto queda con la foto de la factura.</p>}</section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : abona >= falta - 0.01 ? "Pagar factura" : "Guardar abono"}</button></div>
    <p className="sec-f">Queda anotado como gasto en {S.cats?.[c.cat]?.name || "su categoría"}, ligado a esta factura.</p></>}
  </form>;
}

/* ---------- Proveedores ---------- */
export function ProveedoresSheet() {
  const { S, openSheet } = useMC();
  const [q, setQ] = useState("");
  const provs = (S.provs || []).filter(p => p.active && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  const y = TODAY.slice(0, 4);
  return <div className="form">
    <div className="btns" style={{ marginTop: 0 }}><button type="button" className="btn small press" onClick={() => openSheet("proveedor", {})}><Icon n="plus" w="b" />Proveedor</button></div>
    {(S.provs || []).length > 5 && <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="pvQ">Buscar</label><input id="pvQ" className="field-in" value={q} onChange={e => setQ(e.target.value)} /></div></div></section>}
    <div className="group">{provs.length ? provs.map(p => { const cs = (S.cxp || []).filter(c => c.prov === p.id), deb = abiertas(S).filter(c => c.prov === p.id);
      const anio = (S.movs || []).filter(m => m.date.startsWith(y) && cs.some(c => c.id === m.cxp)).reduce((s, m) => s + m.usd, 0);
      return <button key={p.id} type="button" className="row press" onClick={() => openSheet("proveedor", { id: p.id })}><span className="grow"><span className="t">{p.name}</span>
        <span className="st">{[S.cats?.[p.cat]?.name, deb.length ? `se le ${deb.length > 1 ? "deben" : "debe"} ${deb.length} factura${deb.length > 1 ? "s" : ""}` : "al día", anio ? `${money(anio)} pagado en ${y}` : ""].filter(Boolean).join(" · ")}</span></span><Icon n="chev" c="s" /></button>; })
      : <div className="row"><span className="st">Todavía no hay proveedores. Se crean aquí o al anotar una factura.</span></div>}</div>
  </div>;
}

export function ProveedorSheet({ id }) {
  const { S, act, openSheet, closeSheet } = useMC();
  const p = id && (S.provs || []).find(x => x.id === id);
  const [f, setF] = useState(() => ({ nombre: p?.name || "", rif: p?.rif || "", telefono: p?.phone || "", email: p?.email || "", categoria: p?.cat || "", notas: p?.notes || "" }));
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = ch => setF(v => ({ ...v, ...ch }));
  const cats = Object.entries(S.cats || {}).filter(([, c]) => !c.parent);
  const cs = p ? (S.cxp || []).filter(c => c.prov === p.id).sort((a, b) => a.date < b.date ? 1 : -1) : [];
  const guardar = async e => { e.preventDefault(); setErr(""); if (f.nombre.trim().length < 2) return setErr("Escribe el nombre.");
    setBusy(true); const e2 = await act(a => a.guardarProveedor({ id: p?.id, ...f }), p ? "Proveedor guardado" : "Proveedor agregado"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  const fld = (k, l, ph, extra = {}) => <div className="row"><label className="k" htmlFor={`pv${k}`}>{l}</label><input id={`pv${k}`} className="field-in" value={f[k]} onChange={e => set({ [k]: e.target.value })} placeholder={ph} {...extra} /></div>;
  return <form className="form" onSubmit={guardar}>
    <section className="sec"><div className="group">{fld("nombre", "Nombre", "Ej.: Gas Falcón", { maxLength: 80 })}{fld("rif", "RIF", "Opcional · J-12345678-9", { maxLength: 20 })}
      {fld("telefono", "Teléfono", "Opcional", { inputMode: "tel", maxLength: 40 })}{fld("email", "Correo", "Opcional", { inputMode: "email", maxLength: 120 })}{fld("notas", "Notas", "Ej.: entrega los martes", { maxLength: 300 })}</div></section>
    <section className="sec"><div className="sec-h">Qué vende</div><Chips value={f.categoria} onChange={v => set({ categoria: v })} label="Categoría" options={cats.map(([k, c]) => [k, c.name])} /></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : p ? "Guardar" : "Agregar proveedor"}</button>
      {p && <button type="button" className="btn plain press" onClick={() => openSheet("cuentaNueva", { prov: p.id })}>Anotar factura</button>}</div>
    {p && <section className="sec"><div className="sec-h">Facturas</div><div className="group">{cs.length ? cs.map(c => <button key={c.id} type="button" className="row press" onClick={() => openSheet("cuenta", { id: c.id })}>
      <span className="grow"><span className="t">{enMon(c.cur, c.amount)}{c.num ? ` · N.º ${c.num}` : ""}</span><span className="st">{fdate(c.date)} · {{ pendiente: venceTxt(c.due), abonada: `abonada · faltan ${enMon(c.cur, faltaDe(S, c))}`, pagada: "pagada", anulada: "anulada" }[c.state]}</span></span><Icon n="chev" c="s" /></button>)
      : <div className="row"><span className="st">Sin facturas todavía.</span></div>}</div></section>}
  </form>;
}
