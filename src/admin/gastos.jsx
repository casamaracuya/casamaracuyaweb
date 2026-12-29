// Gastos, cajas y dinero del equipo (spec docs/specs/gastos.md · migración 0038).
import { useBorrador } from "./borrador.jsx";
import { useState } from "react";
import { useMC, Icon, Head, Chips, Seg, Err, Empty } from "./ui.jsx";
import { T0, TODAY, MES, MESL, ROLES, money, fdate, frange } from "./util.js";
import { saldos, bs } from "./hoydir.jsx";
import { leerFotoComprobante } from "../lib/api.js";
import { QueCompraste, filasCompra } from "./inventario.jsx";
import { Presupuesto, AvisoPresupuesto } from "./presupuesto.jsx";
import { PorPagar } from "./cxp.jsx";
import { ParaEstadia } from "./rentabilidad.jsx";

const pad = n => String(n).padStart(2, "0");
const Mes = s => s[0].toUpperCase() + s.slice(1);
export const TIPO = { gasto: "Gasto", asignacion: "Asignación", devolucion: "Devolución", inyeccion: "Aporte de Dirección", cambio: "Cambio de divisas", ajuste: "Ajuste", prestamo: "Préstamo o adelanto" };
const FILTROS = [["todo", "Todo"], ["gasto", "Gastos"], ["asignacion", "Asignaciones"], ["devolucion", "Devoluciones"], ["inyeccion", "Aportes"], ["cambio", "Cambios"]];
const METODOS_CASA = ["Zelle", "Binance (USDT)", "Pago móvil", "Efectivo"];
const enMon = (cur, v) => cur === "VES" ? bs(v) : money(v);
const num = v => { const s = String(v || "").trim(); if (!s) return 0; const t = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s; return Number(t) || 0; };

// Nombre de una caja para mostrar: las de la casa por su nombre; las del equipo, «Caja de Robert (Bs.)».
export const cajaNombre = (S, c) => !c ? "" : c.kind === "empleado" ? `Caja de ${S.team.find(t => t.id === c.owner)?.name || "equipo"}${c.cur === "VES" ? " (Bs.)" : ""}` : c.name;

export function Gastos() {
  const { S, role, me, openSheet } = useMC();
  const [f, setF] = useState("todo");
  const pre = `${T0.getFullYear()}-${pad(T0.getMonth() + 1)}`;
  const jefe = ["direccion", "admin"].includes(role);
  const tasa = S.tasa?.usd || null, sal = saldos(S);
  const cajas = (S.cajas || []).filter(c => c.active), casa = cajas.filter(c => c.kind === "casa");
  const mias = cajas.filter(c => c.kind === "empleado" && c.owner === me?.id);
  const usd = c => c.cur === "VES" ? (tasa ? sal[c.id] / tasa : 0) : sal[c.id];
  const gMes = (S.movs || []).filter(m => m.type === "gasto" && m.date.startsWith(pre));
  const gastadoUsd = gMes.filter(m => cajas.find(c => c.id === m.from)?.cur !== "VES").reduce((s, m) => s + m.amount, 0);
  const gastadoBs = gMes.filter(m => cajas.find(c => c.id === m.from)?.cur === "VES").reduce((s, m) => s + m.amount, 0);
  const gente = {}; cajas.filter(c => c.kind === "empleado").forEach(c => { (gente[c.owner] ||= { id: c.owner, cajas: [] }).cajas.push(c); });
  const equipo = Object.values(gente).map(p => { const t = S.team.find(x => x.id === p.id) || {}; return { ...p, name: t.name || "Equipo", role: ROLES[t.roles?.[0]]?.name || "",
    usd: p.cajas.filter(c => c.cur === "USD").reduce((s, c) => s + sal[c.id], 0), ves: p.cajas.filter(c => c.cur === "VES").reduce((s, c) => s + sal[c.id], 0) }; });
  const quien = id => S.team.find(t => t.id === id)?.name || "";
  const cajaN = id => cajaNombre(S, cajas.find(x => x.id === id)) || "la casa";
  const dueno = id => cajas.find(x => x.id === id)?.owner;
  const movs = (S.movs || []).filter(m => m.type !== "ajuste" && (f === "todo" || m.type === f)).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at).slice(0, 40);
  const sinNada = !cajas.length;

  return <>
    <Head eyebrow={<>{Mes(MESL[T0.getMonth()])} {T0.getFullYear()}</>} title="Gastos">
      <div className="stats compact">
        <div className="stat"><b>{money(gastadoUsd)}</b><span>gastado este mes{gastadoBs ? ` · ${bs(gastadoBs)}` : ""}</span></div>
        {jefe ? <div className="stat"><b>{money(casa.reduce((s, c) => s + usd(c), 0))}</b><span>en cuentas de la casa</span></div>
          : <div className="stat"><b>{money(mias.filter(c => c.cur === "USD").reduce((s, c) => s + sal[c.id], 0))}</b><span>en tu caja</span></div>}
        {jefe ? <div className="stat"><b>{money(equipo.reduce((s, p) => s + p.usd + (tasa ? p.ves / tasa : 0), 0))}</b><span>en manos del equipo</span></div>
          : <div className="stat"><b>{bs(mias.filter(c => c.cur === "VES").reduce((s, c) => s + sal[c.id], 0))}</b><span>en tu caja en bolívares</span></div>}
      </div>
    </Head>

    {(jefe || mias.length > 0) && !sinNada && <div className="gx-acts">
      {(jefe || mias.length > 0) && <button className="btn press" onClick={() => openSheet("gasto", {})}><Icon n="plus" w="b" />Anotar gasto</button>}
      <div className="gx-more">
        {jefe && casa.length > 0 && equipo.length > 0 && <button className="btn small plain press" onClick={() => openSheet("gasto", { tipo: "asignacion" })}>Asignar dinero</button>}
        {jefe && casa.length > 0 && <button className="btn small plain press" onClick={() => openSheet("gasto", { tipo: "inyeccion" })}>Aporte</button>}
        {jefe && casa.some(c => c.cur === "USD") && casa.some(c => c.cur === "VES") && <button className="btn small plain press" onClick={() => openSheet("gasto", { tipo: "cambio" })}>Cambio de divisas</button>}
        {(mias.length > 0 || (jefe && equipo.length > 0)) && casa.length > 0 && <button className="btn small plain press" onClick={() => openSheet("gasto", { tipo: "devolucion" })}>Devolver a la casa</button>}
      </div>
    </div>}

    {sinNada && (jefe ? <section className="sec"><div className="card gx-start"><h3>Empecemos en cero</h3>
      <p>Crea las cuentas de la casa (Zelle, Binance, banco en bolívares, efectivo) y la caja de quien maneja dinero. Todas arrancan en 0; desde ese día, los pagos de las reservas entran solos a la cuenta del mismo método.</p>
      <div className="gx-more"><button className="btn small press" onClick={() => openSheet("caja", { tipo: "casa" })}>Nueva cuenta de la casa</button><button className="btn small plain press" onClick={() => openSheet("caja", { tipo: "empleado" })}>Nueva caja del equipo</button></div></div></section>
      : <Empty icon="gastos">Todavía no tienes una caja asignada. Pídesela a Administración.</Empty>)}

    {jefe && !sinNada && <PorPagar />}

    {jefe && !sinNada && <Presupuesto />}

    {jefe && casa.length > 0 && <section className="sec"><div className="sec-h"><h2>Cuentas de la casa</h2><button onClick={() => openSheet("caja", { tipo: "casa" })}>Agregar</button></div>
      <div className="group dh-list">{casa.map(c => <div key={c.id} className="row">
        <span className="grow"><span className="t">{c.name}</span><span className="st">{c.cur === "VES" ? "Bolívares" : "Dólares"}{c.method ? ` · recibe los pagos por ${c.method}` : ""}</span></span>
        <span className="dh-money"><b className={sal[c.id] < 0 ? "neg" : ""}>{enMon(c.cur, sal[c.id])}</b>{c.cur === "VES" && tasa && <small>≈ {money(sal[c.id] / tasa)}</small>}</span></div>)}</div></section>}

    {jefe && cajas.length > 0 && <section className="sec"><div className="sec-h"><h2>Dinero en manos del equipo</h2><button onClick={() => openSheet("caja", { tipo: "empleado" })}>Agregar caja</button></div>
      <div className="group dh-list">{equipo.length ? equipo.map(p => <div key={p.id} className="row gx-per">
        <span className="grow"><span className="t">{p.name}</span><span className="st">{p.role}</span></span>
        <span className="gx-cols"><span><small>Dólares</small><b className={p.usd < 0 ? "neg" : ""}>{p.cajas.some(c => c.cur === "USD") ? money(p.usd) : "—"}</b></span><span><small>Bolívares</small><b className={p.ves < 0 ? "neg" : ""}>{p.cajas.some(c => c.cur === "VES") ? bs(p.ves) : "—"}</b></span></span>
        {casa.length > 0 && <span className="gx-btns"><button className="btn small plain press" onClick={() => openSheet("gasto", { tipo: "asignacion", para: p.id })}>Asignar</button></span>}
      </div>) : <div className="row"><span className="st">Nadie del equipo tiene caja todavía.</span></div>}</div></section>}

    {!jefe && mias.length > 0 && <section className="sec"><div className="sec-h"><h2>Tu caja</h2></div>
      <div className="group dh-list">{mias.map(c => <div key={c.id} className="row"><span className="grow"><span className="t">{c.cur === "VES" ? "Bolívares" : "Dólares"}</span></span>
        <span className="dh-money"><b className={sal[c.id] < 0 ? "neg" : ""}>{enMon(c.cur, sal[c.id])}</b></span></div>)}</div>
      <p className="sec-f">Cada gasto lleva la foto de la factura. Lo que sobre, devuélvelo a la casa.</p></section>}

    {(S.movs || []).length > 0 && <section className="sec"><div className="sec-h"><h2>Movimientos</h2></div>
      <Chips value={f} onChange={setF} label="Filtrar movimientos" options={FILTROS} />
      <div className="group dh-list" style={{ marginTop: 12 }}>{movs.length ? movs.map(m => { const c = S.cats?.[m.cat]; const d = new Date(m.date + "T12:00");
        const caja = (S.cajas || []).find(x => x.id === (m.from || m.to));
        const monto = enMon(caja?.cur, m.amount);
        return <button key={m.id} className="row press gx-mov" onClick={() => openSheet("mov", { id: m.id })}>
          <span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
          <span className="grow"><span className="t">{m.concept || c?.name || TIPO[m.type]}</span>
            <span className="st">{m.type === "gasto" ? (c?.name || "Sin categoría") : TIPO[m.type]}{m.from ? ` · de ${cajaN(m.from)}` : ""}{m.to ? ` · a ${cajaN(m.to)}` : ""}{quien(m.by) && m.by !== dueno(m.from || m.to) ? ` · lo anotó ${quien(m.by)}` : ""}</span></span>
          <span className="dh-r"><b className={m.type === "gasto" ? "" : "gx-neutral"}>{m.type === "gasto" ? "−" : m.type === "inyeccion" ? "+" : ""}{monto}</b>
            {m.check && !m.check.startsWith("Coincide") && <small className="due">Revisar factura</small>}</span>
        </button>; }) : <div className="row"><span className="st">No hay movimientos de este tipo.</span></div>}</div></section>}

    {jefe && cajas.length > 0 && <section className="sec"><div className="sec-h"><h2>Categorías</h2><button onClick={() => openSheet("categoria", {})}>Agregar</button></div>
      <div className="gx-tags">{Object.entries(S.cats || {}).filter(([, c]) => !c.parent).map(([k, c]) => { const hijas = Object.values(S.cats).filter(x => x.parent === k);
        return <span key={k} className="tag">{c.name}{hijas.length > 0 && <small> · {hijas.map(x => x.name).join(", ")}</small>}</span>; })}</div></section>}
  </>;
}

// Anotar gasto · Asignar · Aporte · Cambio · Devolver.
export function GastoSheet({ tipo = "gasto", para, fijo }) {
  const { S, role, me, act, closeSheet } = useMC();
  const jefe = ["direccion", "admin"].includes(role);
  const sal = saldos(S), activas = (S.cajas || []).filter(c => c.active);
  const casa = activas.filter(c => c.kind === "casa");
  const delEquipo = activas.filter(c => c.kind === "empleado" && (jefe || c.owner === me?.id));
  // 0040: pagar un gasto fijo llega con todo lleno (nombre, categoría, moneda y monto aproximado).
  const gf = fijo && (S.fijos || []).find(f => f.id === fijo);
  const [cur, setCur] = useState(() => gf ? gf.cur : (tipo === "gasto" && !jefe && !delEquipo.some(c => c.cur === "USD")) ? "VES" : "USD");
  const [amt, setAmt] = useState(gf?.approx ? String(gf.approx) : ""), [amt2, setAmt2] = useState("");
  const [concept, setConcept] = useState(gf?.name || ""), [cat, setCat] = useState(gf ? (S.cats?.[gf.cat]?.parent || gf.cat) : ""), [sub, setSub] = useState(gf && S.cats?.[gf.cat]?.parent ? gf.cat : "");
  const [fecha, setFecha] = useState(TODAY);
  const [origen, setOrigen] = useState(""), [destino, setDestino] = useState(para ? (delEquipo.find(c => c.owner === para && c.cur === "USD")?.id || "") : "");
  const [foto, setFoto] = useState(null), [lect, setLect] = useState(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [compra, setCompra] = useState([]);
  const [estadia, setEstadia] = useState(""); // 0048: para qué estadía es el gasto (opcional)
  // Borrador (solo para anotar un gasto nuevo; el pago de un gasto fijo ya viene lleno).
  const B = useBorrador(`gasto:${tipo}:${fijo || ""}`, { cur, amt, amt2, concept, cat, sub, fecha, origen, destino, compra, estadia }, {
    restaurar: v => { setCur(v.cur); setAmt(v.amt); setAmt2(v.amt2); setConcept(v.concept); setCat(v.cat); setSub(v.sub); setFecha(v.fecha); setOrigen(v.origen); setDestino(v.destino); setCompra(v.compra || []); setEstadia(v.estadia || ""); },
    vacio: v => !!fijo || (!String(v.amt).trim() && !v.concept.trim() && !(v.compra || []).length),
    resumen: v => `un gasto${v.concept.trim() ? ` («${v.concept.trim().slice(0, 30)}»)` : ""}`, foto: true });
  const tasa = S.tasa?.usd || null, n = num(amt), n2 = num(amt2);
  const mon = cur === "VES" ? "Bs." : "$";

  // Qué cajas se ofrecen como origen y destino según el tipo.
  const deMoneda = xs => xs.filter(c => c.cur === cur);
  const origenes = tipo === "gasto" ? deMoneda(jefe ? activas : delEquipo) : tipo === "asignacion" ? deMoneda(casa) : tipo === "devolucion" ? deMoneda(delEquipo) : tipo === "cambio" ? deMoneda(casa) : [];
  const destinos = tipo === "asignacion" ? deMoneda(delEquipo).filter(c => !para || c.owner === para) : tipo === "devolucion" ? deMoneda(casa) : tipo === "inyeccion" ? deMoneda(casa) : tipo === "cambio" ? casa.filter(c => c.cur !== cur) : [];
  const curDest = tipo === "cambio" ? (cur === "USD" ? "VES" : "USD") : cur;
  const cats = Object.entries(S.cats || {}).filter(([, c]) => !c.parent), subs = Object.entries(S.cats || {}).filter(([, c]) => c.parent && c.parent === cat);
  const persona = para && S.team.find(t => t.id === para);
  const titulo = gf ? `¿Cuánto se pagó de ${gf.name}?` : { gasto: "¿Cuánto se gastó?", asignacion: persona ? `¿Cuánto le asignas a ${persona.name}?` : "¿Cuánto vas a asignar?", inyeccion: "¿Cuánto aportas a la casa?", cambio: "¿Cuánto vas a cambiar?", devolucion: "¿Cuánto devuelves a la casa?" }[tipo];
  const eq = cur === "VES" ? (tasa && n ? `≈ ${money(n / tasa)} a la tasa BCV del dólar de hoy` : "") : (tasa && n ? `≈ ${bs(n * tasa)}` : "");

  const pick = async e => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setFoto(f); setLect(null);
    if (tipo !== "gasto") return;
    setLect({ estado: "leyendo" });
    const d = await leerFotoComprobante(f, "factura");
    if (d?.error) return setLect({ estado: ["sin_saldo", "sin_llave", "llave_invalida"].includes(d.error) ? "apagada" : "error" });
    setLect(d.es_comprobante === false ? { estado: "no", texto: d.nota || "No parece una factura" } : { estado: "ok", leido: d }); };
  // Compara lo escrito con lo que dice la factura (como en los pagos, 0036): avisa, pero deja guardar.
  const verif = (() => { if (!lect || lect.estado === "leyendo") return null;
    if (lect.estado === "apagada" || lect.estado === "error") return { tono: "info", titulo: "No se pudo revisar la factura", lineas: ["Se guarda la foto igual."], nota: "" };
    if (lect.estado === "no") return { tono: "warn", titulo: "No parece una factura", lineas: [lect.texto], nota: `Revisar: el archivo no parece una factura (${lect.texto})` };
    const d = lect.leido || {}, dif = [];
    const leido = d.monto ? `${d.moneda === "Bs" ? "Bs." : d.moneda === "USD" ? "$" : d.moneda} ${Number(d.monto).toLocaleString("es-VE")}` : "";
    if (d.seguridad === "baja") dif.push("la foto no se ve clara");
    if (d.moneda && !["USD", "Bs", "No se ve"].includes(d.moneda)) dif.push(`la factura es en ${{ COP: "pesos colombianos", EUR: "euros" }[d.moneda] || "otra moneda"}`);
    else if (d.monto > 0 && n > 0 && ["USD", "Bs"].includes(d.moneda)) {
      if ((d.moneda === "Bs") !== (cur === "VES")) dif.push(`la factura es en ${d.moneda === "Bs" ? "bolívares" : "dólares"}`);
      else if (Math.abs(d.monto - n) > Math.max(1, d.monto * 0.005)) dif.push(`la factura dice ${leido} y escribiste ${mon} ${n.toLocaleString("es-VE")}`);
    }
    if (d.fecha && fecha && d.fecha !== fecha && Math.abs(new Date(d.fecha) - new Date(fecha)) > 3 * 864e5) dif.push(`la factura es del ${fdate(d.fecha)}`);
    const lineas = leido ? [`Se lee: ${leido}${d.fecha ? ` · ${fdate(d.fecha)}` : ""}`] : [];
    if (!dif.length) return { tono: "ok", titulo: n > 0 ? "Coincide con la factura" : "Factura leída", lineas, nota: n > 0 ? "Coincide con la factura" : "" };
    return { tono: "warn", titulo: "No coincide del todo con la factura", lineas: [...lineas, ...dif.map(x => x[0].toUpperCase() + x.slice(1) + ".")], nota: `No coincide con la factura: ${dif.join("; ")}`.slice(0, 300), dif: true }; })();

  const listo = n > 0 && !!foto && (tipo === "inyeccion" || !!origen) && (tipo === "gasto" || !!destino) && (tipo !== "gasto" || !!cat) && (tipo !== "cambio" || n2 > 0);
  const submit = async e => { e.preventDefault(); setErr("");
    if (!listo) return setErr("Completa el monto, la caja, la foto" + (tipo === "gasto" ? " y la categoría" : "") + ".");
    if (fecha > TODAY) return setErr("La fecha no puede ser futura.");
    setBusy(true);
    const p = { tipo, fecha, monto: n, concepto: concept.trim(), caja_origen: tipo === "inyeccion" ? null : origen, caja_destino: tipo === "gasto" ? null : destino,
      categoria: tipo === "gasto" ? (sub || cat) : null, monto_destino: tipo === "cambio" ? n2 : null, tasa: tipo === "cambio" ? (cur === "USD" ? n2 / n : n / n2) : null, verificacion: verif?.nota || "" };
    const items = tipo === "gasto" ? filasCompra(compra) : [];
    const e2 = await act(async a => { const id = await (gf ? a.pagarGastoFijo({ ...p, gasto_fijo_id: gf.id, mes: fecha.slice(0, 7) }, foto) : items.length ? a.registrarCompra({ ...p, items }, foto) : a.registrarMovimiento(p, foto));
      if (estadia && !gf && tipo === "gasto" && id) { try { await a.marcarEstadia(id, estadia); } catch { /* el gasto ya quedó; la marca se puede poner luego */ } } return id; }, { gasto: "Gasto guardado", asignacion: "Dinero asignado", inyeccion: "Aporte registrado", cambio: "Cambio registrado", devolucion: "Devolución registrada" }[tipo]);
    setBusy(false); if (e2) setErr(e2); else { B.limpiar(); closeSheet(); } };

  const cajaBtn = (c, on, set) => <button key={c.id} type="button" className="gx-caja press" aria-pressed={on === c.id} onClick={() => set(c.id)}>
    <span>{cajaNombre(S, c)}</span>{(jefe || c.kind !== "casa") && <small>{enMon(c.cur, sal[c.id])}</small>}</button>;
  return <form className="form" onSubmit={submit}>{!fijo && B.aviso}
    <div className="gx-amt">
      <span className="gx-q">{titulo}</span>
      <Seg value={cur} onChange={v => { setCur(v); setOrigen(""); setDestino(""); }} label="Moneda" options={[["USD", "Dólares"], ["VES", "Bolívares"]]} />
      <label className="gx-big"><span className="pre">{mon}</span>
        <input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} placeholder="0" aria-label="Monto" /></label>
      <span className="gx-eq">{eq || " "}</span>
    </div>

    {tipo === "cambio" && <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="gxRec">Se recibió</label><span className="pre">{curDest === "VES" ? "Bs." : "$"}</span>
      <input id="gxRec" className="field-in money" inputMode="decimal" value={amt2} onChange={e => setAmt2(e.target.value)} placeholder="0" /></div>
      {n > 0 && n2 > 0 && <div className="row"><span className="k">Tasa del cambio</span><span className="field-in" style={{ textAlign: "right" }}>Bs. {(cur === "USD" ? n2 / n : n / n2).toLocaleString("es-VE", { maximumFractionDigits: 2 })} por dólar</span></div>}</div></section>}

    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="gxCon">Concepto</label><input id="gxCon" className="field-in" value={concept} onChange={e => setConcept(e.target.value)} placeholder={tipo === "gasto" ? "Ej.: Gasolina para la camioneta" : "Ej.: Caja chica de la semana"} autoComplete="off" maxLength={140} /></div>
      <div className="row"><label className="k" htmlFor="gxFe">Fecha</label><input id="gxFe" type="date" className="field-in" max={TODAY} value={fecha} onChange={e => setFecha(e.target.value)} /></div>
    </div></section>

    {tipo === "gasto" && <section className="sec"><div className="sec-h">Categoría</div>
      <Chips value={cat} onChange={v => { setCat(v); setSub(""); }} label="Categoría" options={cats.map(([k, c]) => [k, c.name])} />
      {subs.length > 0 && <div style={{ marginTop: 8 }}><Chips value={sub} onChange={setSub} label="Subcategoría" options={[["", "General"], ...subs.map(([k, c]) => [k, c.name])]} /></div>}
      <AvisoPresupuesto cat={sub || cat} usd={cur === "VES" ? (tasa && n > 0 ? n / tasa : 0) : n} fecha={fecha} /></section>}

    {tipo === "gasto" && !gf && <QueCompraste rows={compra} setRows={setCompra} cur={cur} />}
    {tipo === "gasto" && !gf && <ParaEstadia value={estadia} onChange={setEstadia} />}

    {tipo !== "inyeccion" && <section className="sec"><div className="sec-h">Sale de</div>
      {origenes.length ? <div className="gx-cajas">{origenes.map(c => cajaBtn(c, origen, setOrigen))}</div>
        : <p className="sec-f">No hay cajas en {cur === "VES" ? "bolívares" : "dólares"} para esto.</p>}</section>}
    {tipo !== "gasto" && <section className="sec"><div className="sec-h">{tipo === "inyeccion" ? "Entra a" : tipo === "cambio" ? "Entra a (la otra moneda)" : "Para"}</div>
      {destinos.length ? <div className="gx-cajas">{destinos.map(c => cajaBtn(c, destino, setDestino))}</div>
        : <p className="sec-f">No hay cajas en {curDest === "VES" ? "bolívares" : "dólares"} para esto.</p>}</section>}

    <section className="sec"><div className="sec-h">{tipo === "gasto" ? "Factura" : "Comprobante"} <span className="gx-req">obligatoria</span></div>
      <label className={`gx-foto press ${foto ? "on" : ""}`}><input type="file" accept="image/*,application/pdf" className="sr" onChange={pick} />
        <Icon n="camera" c="s" /><span>{foto ? foto.name : "Tomar foto o elegir archivo"}</span></label>
      {lect?.estado === "leyendo" && <p className="lectura leyendo" aria-live="polite">Revisando la factura…</p>}
      {verif && <div className={`quote ${verif.tono} verif`} aria-live="polite"><div className="q-h"><Icon n={verif.tono === "ok" ? "check" : verif.tono === "warn" ? "alert" : "receipt"} c="s" w="f" /><b>{verif.titulo}</b></div>
        {verif.lineas.map(l => <span key={l} className="q-f">{l}</span>)}
        {verif.dif && <span className="q-f">Puedes guardarlo igual: queda con esta nota para que se revise.</span>}</div>}
      {!foto && tipo === "gasto" && <p className="sec-f">La IA lee la factura y te avisa si el monto, la moneda o la fecha no coinciden con lo que escribiste.</p>}</section>

    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy || !listo}><Icon n="check" w="b" />
      {busy ? "Guardando…" : { gasto: "Guardar gasto", asignacion: "Asignar", inyeccion: "Registrar aporte", cambio: "Registrar cambio", devolucion: "Registrar devolución" }[tipo]}{!busy && n ? ` · ${mon} ${n.toLocaleString("es-VE")}` : ""}</button></div>
  </form>;
}

// Nueva cuenta de la casa o caja de una persona del equipo. Empieza en 0.
export function CajaSheet({ tipo = "casa" }) {
  const { S, act, closeSheet } = useMC();
  const [t, setT] = useState(tipo), [nombre, setNombre] = useState(""), [moneda, setMoneda] = useState("USD");
  const [metodo, setMetodo] = useState(""), [dueno, setDueno] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const usados = (S.cajas || []).filter(c => c.active && c.method).map(c => c.method);
  const equipo = S.team.filter(p => !p.roles.includes("direccion"));
  const submit = async e => { e.preventDefault(); setErr("");
    if (t === "casa" && !nombre.trim()) return setErr("Escribe el nombre de la cuenta.");
    if (t === "empleado" && !dueno) return setErr("Elige la persona.");
    setBusy(true);
    const e2 = await act(a => a.crearCaja({ nombre: nombre.trim(), moneda, tipo: t, dueno, metodo }), t === "casa" ? "Cuenta creada en 0" : "Caja creada en 0");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><Seg value={t} onChange={setT} label="Tipo" options={[["casa", "Cuenta de la casa"], ["empleado", "Caja de una persona"]]} /></section>
    {t === "casa" ? <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="cjN">Nombre</label><input id="cjN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Zelle, Banco de Venezuela" maxLength={60} /></div></div></section>
      : <section className="sec"><div className="sec-h">Persona</div><Chips value={dueno} onChange={setDueno} label="Persona" options={equipo.map(p => [p.id, p.name])} /></section>}
    <section className="sec"><div className="sec-h">Moneda</div><Seg value={moneda} onChange={setMoneda} label="Moneda" options={[["USD", "Dólares"], ["VES", "Bolívares"]]} /></section>
    {t === "casa" && <section className="sec"><div className="sec-h">Recibe los pagos de las reservas por</div>
      <Chips value={metodo} onChange={setMetodo} label="Método" options={[["", "Ninguno"], ...METODOS_CASA.filter(m => !usados.includes(m)).map(m => [m, m])]} />
      <p className="sec-f">Desde hoy, cada pago de una reserva con ese método suma solo a esta cuenta.</p></section>}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Creando…" : "Crear en 0"}</button></div>
  </form>;
}

export function CategoriaSheet() {
  const { S, act, closeSheet } = useMC();
  const [nombre, setNombre] = useState(""), [padre, setPadre] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async e => { e.preventDefault(); setErr(""); if (nombre.trim().length < 2) return setErr("Escribe el nombre.");
    setBusy(true); const e2 = await act(a => a.crearCategoria(nombre.trim(), padre), "Categoría agregada"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="ctN">Nombre</label><input id="ctN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Decoración" maxLength={40} /></div></div></section>
    <section className="sec"><div className="sec-h">¿Va dentro de otra?</div>
      <Chips value={padre} onChange={setPadre} label="Categoría principal" options={[["", "No, es principal"], ...Object.entries(S.cats || {}).filter(([, c]) => !c.parent).map(([k, c]) => [k, c.name])]} /></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Agregar categoría"}</button></div>
  </form>;
}

// Detalle de un movimiento, con su factura.
export function MovSheet({ id }) {
  const { S, act } = useMC();
  const m = (S.movs || []).find(x => x.id === id); const [url, setUrl] = useState(null);
  if (!m) return <p className="sec-f">Este movimiento ya no está.</p>;
  const caja = (S.cajas || []).find(x => x.id === (m.from || m.to));
  const ver = async () => { let u = null; await act(async a => { u = await a.verFactura(m.proof); }, null, { quiet: true }); setUrl(u); if (u) window.open(u, "_blank", "noopener"); };
  const row = (k, v) => v ? <div className="row"><span className="k">{k}</span><span className="field-in" style={{ textAlign: "right" }}>{v}</span></div> : null;
  return <div className="form">
    <div className="gx-amt"><span className="gx-q">{m.concept || TIPO[m.type]}</span><span className="gx-big" style={{ fontSize: "2.6rem" }}>{enMon(caja?.cur, m.amount)}</span>
      {caja?.cur === "VES" && <span className="gx-eq">≈ {money(m.usd)} ese día{m.rate ? ` (Bs. ${m.rate.toLocaleString("es-VE")} por dólar)` : ""}</span>}</div>
    <section className="sec"><div className="group">
      {row("Tipo", TIPO[m.type])}{row("Fecha", fdate(m.date))}{row("Categoría", S.cats?.[m.cat]?.name)}
      {row("Sale de", m.from && cajaNombre(S, (S.cajas || []).find(c => c.id === m.from)))}{row("Entra a", m.to && cajaNombre(S, (S.cajas || []).find(c => c.id === m.to)))}
      {m.type === "cambio" && row("Se recibió", enMon((S.cajas || []).find(c => c.id === m.to)?.cur, m.amountTo))}
      {row("Para la estadía de", m.res && (() => { const r = (S.reservas || []).find(x => x.id === m.res); return r ? `${(S.guests?.[r.g]?.name || "").split(/\s+/)[0] || "un grupo"} · ${frange(r.in, r.out)}` : null; })())}
      {row("Lo anotó", S.team.find(t => t.id === m.by)?.name)}
    </div></section>
    {m.check && <div className={`quote ${m.check.startsWith("Coincide") ? "ok" : "warn"} verif`}><div className="q-h"><Icon n={m.check.startsWith("Coincide") ? "check" : "alert"} c="s" w="f" /><b>{m.check}</b></div></div>}
    <div className="btns"><button type="button" className="btn plain press" onClick={ver}><Icon n="receipt" w="f" />{url ? "Abrir otra vez la factura" : "Ver la factura"}</button></div>
    <p className="sec-f">Los movimientos no se editan ni se borran, para que las cuentas siempre cuadren.</p>
  </div>;
}
