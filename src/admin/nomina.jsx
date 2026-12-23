// Nómina y gastos fijos (spec docs/specs/nomina.md · migración 0040).
import { useState } from "react";
import { useMC, Icon, Head, Chips, Seg, Err, Empty } from "./ui.jsx";
import { T0, TODAY, MES, MESL, ROLES, money, fdate, addDays } from "./util.js";
import { saldos, bs } from "./hoydir.jsx";
import { cajaNombre } from "./gastos.jsx";

const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const finMes = (y, m) => new Date(y, m + 1, 0).getDate();
const num = v => { const s = String(v ?? "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };
export const FREQ = { quincenal: "Quincenal", mensual: "Mensual", semanal: "Semanal" };
const r2 = n => Math.round(n * 100) / 100;
export const sueldoPeriodo = p => r2(p.freq === "quincenal" ? p.salary / 2 : p.freq === "semanal" ? p.salary * 12 / 52 : p.salary);

// Períodos de una persona desde que entró hasta `hasta` (quincenas 1–15 y 16–fin, meses, o semanas que cierran el viernes).
export function periodos(p, hasta = addDays(TODAY, 40)) {
  const out = []; const ini = new Date((p.since || TODAY) + "T12:00");
  if (p.freq === "semanal") {
    let d = new Date(ini); while (d.getDay() !== 5) d.setDate(d.getDate() + 1); // primer viernes
    for (let k = 0; k < 120 && iso(d) <= hasta; k++) { const a = new Date(d); a.setDate(a.getDate() - 6); out.push({ from: iso(a < ini ? ini : a), to: iso(d) }); d.setDate(d.getDate() + 7); }
    return out;
  }
  let y = ini.getFullYear(), m = ini.getMonth();
  for (let k = 0; k < 60; k++) {
    const last = finMes(y, m), mk = (a, b) => ({ from: `${y}-${pad(m + 1)}-${pad(a)}`, to: `${y}-${pad(m + 1)}-${pad(b)}` });
    const ps = p.freq === "quincenal" ? [mk(1, 15), mk(16, last)] : [mk(1, last)];
    for (const x of ps) { if (x.to < iso(ini)) continue; if (x.from < iso(ini)) x.from = iso(ini); if (x.to > hasta) return out; out.push(x); }
    m++; if (m > 11) { m = 0; y++; }
  }
  return out;
}
// Lo que toca pagar hoy (períodos vencidos sin pagar) y el próximo pago.
export function porPagar(S) {
  const pend = [], prox = [];
  (S.nom?.people || []).filter(p => p.active).forEach(p => { const hechos = new Set((S.nom.pays || []).filter(x => x.person === p.id).map(x => x.from));
    periodos(p).forEach(x => { if (hechos.has(x.from)) return; (x.to <= TODAY ? pend : prox).push({ p, ...x }); }); });
  return { pend, prox: prox.sort((a, b) => a.to < b.to ? -1 : 1) };
}
const deuda = (S, id) => (S.nom?.loans || []).filter(l => l.person === id && l.left > 0);
const rango = (a, b) => { const x = new Date(a + "T12:00"), y = new Date(b + "T12:00"); return x.getMonth() === y.getMonth() ? `${x.getDate()} al ${y.getDate()} de ${MESL[y.getMonth()]}` : `${x.getDate()} ${MES[x.getMonth()].toLowerCase()} al ${y.getDate()} ${MES[y.getMonth()].toLowerCase()}`; };

export function Nomina() {
  const { S, openSheet } = useMC();
  const people = (S.nom?.people || []).filter(p => p.active);
  const { pend, prox } = porPagar(S);
  const mes = `${T0.getFullYear()}-${pad(T0.getMonth() + 1)}`;
  const mensual = people.reduce((s, p) => s + p.salary, 0);
  const porCobrar = (S.nom?.loans || []).reduce((s, l) => s + l.left, 0);
  const pagadoMes = (S.nom?.pays || []).filter(x => x.to.startsWith(mes)).reduce((s, x) => s + x.net, 0);
  return <>
    <Head eyebrow={<>{MESL[T0.getMonth()][0].toUpperCase() + MESL[T0.getMonth()].slice(1)} {T0.getFullYear()}</>} title="Nómina">
      <div className="stats compact">
        <div className="stat"><b>{money(mensual)}</b><span>nómina al mes</span></div>
        <div className="stat"><b>{money(pagadoMes)}</b><span>pagado este mes</span></div>
        <div className="stat"><b>{money(porCobrar)}</b><span>préstamos por cobrar</span></div>
      </div>
    </Head>
    {!people.length && <section className="sec"><div className="card gx-start"><h3>Arma la nómina</h3><p>Agrega a cada persona con su sueldo en dólares y cada cuánto cobra. Puede ser alguien del equipo o alguien sin usuario del panel.</p>
      <button className="btn small press" onClick={() => openSheet("persona", {})}><Icon n="plus" w="b" />Agregar persona</button></div></section>}

    {pend.length > 0 && <section className="sec"><div className="sec-h"><h2>Toca pagar</h2><span className="dh-sum">{money(pend.reduce((s, x) => s + sueldoPeriodo(x.p), 0))}</span></div>
      <div className="group dh-list">{pend.map(x => <button key={x.p.id + x.from} className="row press" onClick={() => openSheet("pagoNom", { id: x.p.id, from: x.from, to: x.to })}>
        <span className="grow"><span className="t">{x.p.name}</span><span className="st">{rango(x.from, x.to)}{deuda(S, x.p.id).length ? " · tiene descuentos" : ""}</span></span>
        <span className="dh-r"><b>{money(sueldoPeriodo(x.p))}</b><small className="due">Pagar</small></span></button>)}</div></section>}

    {people.length > 0 && <section className="sec"><div className="sec-h"><h2>Personas</h2><button onClick={() => openSheet("persona", {})}>Agregar</button></div>
      <div className="group dh-list">{people.map(p => { const d = deuda(S, p.id).reduce((s, l) => s + l.left, 0); const t = S.team.find(x => x.id === p.perfil);
        const sig = prox.find(x => x.p.id === p.id);
        return <div key={p.id} className="row gx-per">
          <button className="grow nm-who" onClick={() => openSheet("persona", { id: p.id })}><span className="t">{p.name}</span><span className="st">{[p.job || (t && ROLES[t.roles?.[0]]?.name), `${money(p.salary)} al mes · ${FREQ[p.freq].toLowerCase()}`, !p.perfil && "sin usuario"].filter(Boolean).join(" · ")}</span></button>
          <span className="gx-cols"><span><small>Debe</small><b>{d ? money(d) : "—"}</b></span><span><small>Próximo pago</small><b>{sig ? fdate(sig.to) : "—"}</b></span></span>
          <span className="gx-btns"><button className="btn small plain press" onClick={() => openSheet("prestamo", { id: p.id })}>Préstamo</button></span>
        </div>; })}</div></section>}

    {(S.nom?.pays || []).length > 0 && <section className="sec"><div className="sec-h"><h2>Pagos</h2></div>
      <div className="group dh-list">{(S.nom.pays || []).slice(0, 20).map(x => { const p = (S.nom.people || []).find(y => y.id === x.person); const cut = x.cuts.reduce((s, c) => s + +c.monto, 0);
        return <button key={x.id} className="row press" onClick={() => x.mov && openSheet("mov", { id: x.mov })}>
          <span className="grow"><span className="t">{p?.name || "—"}</span><span className="st">{rango(x.from, x.to)}{cut ? ` · descuentos ${money(cut)}` : ""}{x.adj ? ` · ${x.adj > 0 ? "+" : "−"}${money(Math.abs(x.adj))} ${x.why}` : ""}</span></span>
          <span className="dh-r"><b>{money(x.net)}</b><small>pagado</small></span></button>; })}</div></section>}
  </>;
}

export function PersonaSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const p = (S.nom?.people || []).find(x => x.id === id);
  const [perfil, setPerfil] = useState(p?.perfil || ""), [nombre, setNombre] = useState(p?.name || ""), [cargo, setCargo] = useState(p?.job || "");
  const [sueldo, setSueldo] = useState(p ? String(p.salary) : ""), [freq, setFreq] = useState(p?.freq || "quincenal"), [desde, setDesde] = useState(p?.since || TODAY);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const usados = new Set((S.nom?.people || []).filter(x => x.active && x.id !== id && x.perfil).map(x => x.perfil));
  const equipo = S.team.filter(t => !usados.has(t.id));
  const submit = async e => { e.preventDefault(); setErr(""); const v = num(sueldo);
    if (!perfil && nombre.trim().length < 2) return setErr("Escribe el nombre."); if (isNaN(v) || v < 0) return setErr("Escribe el sueldo en dólares.");
    setBusy(true); const e2 = await act(a => a.guardarPersona({ id: id || null, perfil_id: perfil || null, nombre: nombre.trim(), cargo: cargo.trim(), sueldo_usd: v, frecuencia: freq, desde }), id ? "Guardado" : "Persona agregada");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  const baja = async () => { const e2 = await act(a => a.guardarPersona({ id, activo: false, perfil_id: p.perfil, nombre: p.name }), "Salió de la nómina"); if (!e2) closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><div className="sec-h">¿Tiene usuario del panel?</div>
      <Chips value={perfil} onChange={v => { setPerfil(v); if (v) setNombre(S.team.find(t => t.id === v)?.name || ""); }} label="Persona" options={[["", "No, sin usuario"], ...equipo.map(t => [t.id, t.name])]} /></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="pnN">Nombre</label><input id="pnN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} disabled={!!perfil} maxLength={60} /></div>
      <div className="row"><label className="k" htmlFor="pnC">Cargo</label><input id="pnC" className="field-in" value={cargo} onChange={e => setCargo(e.target.value)} placeholder="Ej.: Apoyo de limpieza" maxLength={60} /></div>
      <div className="row"><label className="k" htmlFor="pnS">Sueldo al mes</label><span className="pre">$</span><input id="pnS" className="field-in money iv-num" inputMode="decimal" value={sueldo} onChange={e => setSueldo(e.target.value)} placeholder="0" /></div>
      {!id && <div className="row"><label className="k" htmlFor="pnD">Desde</label><input id="pnD" type="date" className="field-in" value={desde} onChange={e => setDesde(e.target.value)} /></div>}
    </div></section>
    <section className="sec"><div className="sec-h">Cobra</div><Seg value={freq} onChange={setFreq} label="Frecuencia" options={Object.entries(FREQ)} />
      <p className="sec-f">{freq === "quincenal" ? "Los días 15 y el último de cada mes, la mitad del sueldo." : freq === "semanal" ? "Cada viernes." : "El último día de cada mes."}</p></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : id ? "Guardar" : "Agregar a la nómina"}</button>
      {id && <button type="button" className="btn plain press" onClick={baja}>Ya no trabaja aquí</button>}</div>
  </form>;
}

// Cuenta de la casa de donde sale el dinero (con su saldo) + moneda.
function Cuenta({ S, cur, setCur, caja, setCaja }) {
  const sal = saldos(S); const casa = (S.cajas || []).filter(c => c.active && c.kind === "casa" && c.cur === cur);
  return <section className="sec"><div className="sec-h">Sale de</div>
    <Seg value={cur} onChange={v => { setCur(v); setCaja(""); }} label="Moneda" options={[["USD", "Dólares"], ["VES", "Bolívares"]]} />
    <div className="gx-cajas" style={{ marginTop: 10 }}>{casa.length ? casa.map(c => <button key={c.id} type="button" className="gx-caja press" aria-pressed={caja === c.id} onClick={() => setCaja(c.id)}><span>{cajaNombre(S, c)}</span><small>{c.cur === "VES" ? bs(sal[c.id]) : money(sal[c.id])}</small></button>)
      : <p className="sec-f">No hay cuentas de la casa en {cur === "VES" ? "bolívares" : "dólares"}. Créalas en Gastos.</p>}</div></section>;
}
const Foto = ({ foto, setFoto, txt = "Comprobante" }) => <section className="sec"><div className="sec-h">{txt} <span className="gx-req">obligatorio</span></div>
  <label className={`gx-foto press ${foto ? "on" : ""}`}><input type="file" accept="image/*,application/pdf" className="sr" onChange={e => setFoto(e.target.files?.[0] || null)} /><Icon n="camera" c="s" /><span>{foto ? foto.name : "Tomar foto o elegir archivo"}</span></label></section>;

export function PrestamoSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const p = (S.nom?.people || []).find(x => x.id === id);
  const [tipo, setTipo] = useState("prestamo"), [monto, setMonto] = useState(""), [cuota, setCuota] = useState(""), [nota, setNota] = useState("");
  const [cur, setCur] = useState("USD"), [caja, setCaja] = useState(""), [foto, setFoto] = useState(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!p) return <p className="sec-f">Esta persona ya no está.</p>;
  const m = num(monto), c = tipo === "adelanto" ? m : num(cuota), tasa = S.tasa?.usd || null;
  const pagos = m > 0 && c > 0 ? Math.ceil(m / c) : null;
  const submit = async e => { e.preventDefault(); setErr("");
    if (!(m > 0)) return setErr("Escribe el monto."); if (tipo === "prestamo" && !(c > 0 && c <= m)) return setErr("La cuota tiene que estar entre 0 y el monto.");
    if (!caja) return setErr("Elige la cuenta."); if (!foto) return setErr("Falta el comprobante.");
    setBusy(true); const e2 = await act(a => a.darPrestamo({ persona_id: id, tipo, monto: m, cuota: c, caja_origen: caja, nota: nota.trim() }, foto), tipo === "adelanto" ? "Adelanto registrado" : "Préstamo registrado");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <div className="gx-amt"><span className="gx-q">{p.name}</span><Seg value={tipo} onChange={setTipo} label="Tipo" options={[["prestamo", "Préstamo"], ["adelanto", "Adelanto"]]} />
      <label className="gx-big"><span className="pre">$</span><input inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} placeholder="0" aria-label="Monto en dólares" /></label>
      <span className="gx-eq">{cur === "VES" && tasa && m > 0 ? `Sale ${bs(m * tasa)} de la cuenta` : tipo === "adelanto" ? "Se descuenta completo en el próximo pago" : " "}</span></div>
    {tipo === "prestamo" && <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="prC">Descontar por pago</label><span className="pre">$</span><input id="prC" className="field-in money iv-num" inputMode="decimal" value={cuota} onChange={e => setCuota(e.target.value)} placeholder="0" /></div>
      <div className="row"><label className="k" htmlFor="prN">Nota</label><input id="prN" className="field-in" value={nota} onChange={e => setNota(e.target.value)} placeholder="Opcional" maxLength={200} /></div></div>
      {pagos && <p className="sec-f">Se termina de pagar en {pagos} {pagos === 1 ? "pago" : "pagos"} ({FREQ[p.freq].toLowerCase()}).</p>}</section>}
    <Cuenta S={S} cur={cur} setCur={setCur} caja={caja} setCaja={setCaja} />
    <Foto foto={foto} setFoto={setFoto} />
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : `Registrar ${tipo === "adelanto" ? "adelanto" : "préstamo"}${m > 0 ? ` · ${money(m)}` : ""}`}</button></div>
  </form>;
}

export function PagoNominaSheet({ id, from, to }) {
  const { S, act, closeSheet } = useMC();
  const p = (S.nom?.people || []).find(x => x.id === id);
  const prestamos = p ? deuda(S, id) : [];
  const [cuts, setCuts] = useState(() => Object.fromEntries(prestamos.map(l => [l.id, String(Math.min(l.fee, l.left))])));
  const [adj, setAdj] = useState(""), [why, setWhy] = useState("");
  const [cur, setCur] = useState("USD"), [caja, setCaja] = useState(""), [foto, setFoto] = useState(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!p) return <p className="sec-f">Esta persona ya no está.</p>;
  const sueldo = sueldoPeriodo(p), tasa = S.tasa?.usd || null;
  const totCut = prestamos.reduce((s, l) => s + (num(cuts[l.id]) || 0), 0), a = num(adj) || 0;
  const neto = r2(sueldo - totCut + a);
  const submit = async e => { e.preventDefault(); setErr("");
    for (const l of prestamos) { const v = num(cuts[l.id]) || 0; if (v < 0 || v > l.left) return setErr(`El descuento pasa de lo que debe (${money(l.left)}).`); }
    if (a && why.trim().length < 3) return setErr("Escribe el motivo del ajuste."); if (neto <= 0) return setErr("El neto quedó en cero o menos: revisa los descuentos.");
    if (!caja) return setErr("Elige la cuenta."); if (!foto) return setErr("Falta el comprobante.");
    setBusy(true); const e2 = await act(x => x.pagarNomina({ persona_id: id, desde: from, hasta: to, descuentos: prestamos.map(l => ({ prestamo_id: l.id, monto: num(cuts[l.id]) || 0 })), ajuste: a, motivo: why.trim(), caja_origen: caja }, foto), `Pago a ${p.name} registrado`);
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <div className="gx-amt"><span className="gx-q">{p.name}</span><span className="gx-eq">{rango(from, to)} · {FREQ[p.freq].toLowerCase()}</span></div>
    <section className="sec"><dl className="dh-led card nm-led">
      <div><dt>Sueldo del período</dt><dd>{money(sueldo)}</dd></div>
      {prestamos.map(l => <div key={l.id}><dt>{l.kind === "adelanto" ? "Adelanto" : "Cuota del préstamo"} <small>debe {money(l.left)}</small></dt>
        <dd className="nm-cut">−$<input inputMode="decimal" value={cuts[l.id]} onChange={e => setCuts(c => ({ ...c, [l.id]: e.target.value }))} aria-label="Descuento" /></dd></div>)}
      <div><dt>Ajuste (bono o días menos)</dt><dd className="nm-cut">$<input inputMode="decimal" value={adj} onChange={e => setAdj(e.target.value)} placeholder="0" aria-label="Ajuste" /></dd></div>
      <div className="tot"><dt>A pagar</dt><dd>{money(neto)}{cur === "VES" && tasa ? <small> · {bs(neto * tasa)}</small> : null}</dd></div>
    </dl>
      {a !== 0 && <div className="group" style={{ marginTop: 10 }}><div className="row"><label className="k" htmlFor="pgW">Motivo del ajuste</label><input id="pgW" className="field-in" value={why} onChange={e => setWhy(e.target.value)} placeholder={a > 0 ? "Ej.: Bono de fin de año" : "Ej.: 2 días sin venir"} maxLength={200} /></div></div>}
      <p className="sec-f">En el ajuste, un bono va en positivo; para descontar (días menos), escribe el número con «−».</p></section>
    <Cuenta S={S} cur={cur} setCur={setCur} caja={caja} setCaja={setCaja} />
    <Foto foto={foto} setFoto={setFoto} />
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : `Registrar pago · ${money(neto)}`}</button></div>
  </form>;
}

/* ---------- Gastos fijos ---------- */
const mesActual = () => TODAY.slice(0, 7);
// Estado de un gasto fijo este mes: pagado, vence en N días, vence hoy o vencido.
export function estadoFijo(S, f) {
  const mes = mesActual(); const pago = (S.movs || []).find(m => m.fijo === f.id && m.mesFijo === mes);
  const vence = `${mes}-${pad(f.day)}`; const dias = Math.round((new Date(vence + "T12:00") - new Date(TODAY + "T12:00")) / 864e5);
  return { mes, pago, vence, dias, txt: pago ? `Pagado el ${fdate(pago.date)}` : dias < 0 ? `Vencido desde el ${f.day}` : dias === 0 ? "Vence hoy" : `Vence el ${f.day}${dias <= 3 ? ` · en ${dias} ${dias === 1 ? "día" : "días"}` : ""}` };
}
export function Fijos() {
  const { S, role, me, openSheet } = useMC();
  const jefe = ["direccion", "admin"].includes(role);
  const lista = (S.fijos || []).filter(f => jefe || f.resp === me?.id).map(f => ({ f, e: estadoFijo(S, f) })).sort((a, b) => (!!a.e.pago - !!b.e.pago) || a.f.day - b.f.day);
  const pend = lista.filter(x => !x.e.pago);
  return <>
    <Head eyebrow={<>{MESL[T0.getMonth()][0].toUpperCase() + MESL[T0.getMonth()].slice(1)} {T0.getFullYear()}</>} title="Gastos fijos" lead={jefe ? "Lo que se paga todos los meses, cada uno con su responsable." : "Los pagos fijos que están a tu cargo."} />
    {!lista.length ? (jefe ? <section className="sec"><div className="card gx-start"><h3>Agrega los pagos de cada mes</h3><p>Internet, luz, agua, gas, el plan del teléfono… con el día en que vence y quién se encarga de pagarlo. Esa persona recibe el aviso tres días antes.</p>
      <button className="btn small press" onClick={() => openSheet("fijo", {})}><Icon n="plus" w="b" />Nuevo gasto fijo</button></div></section> : <Empty icon="fijos">No tienes pagos fijos a tu cargo.</Empty>)
      : <section className="sec"><div className="sec-h"><h2>Este mes</h2>{pend.length > 0 && <span className="dh-sum">{pend.length} por pagar</span>}</div>
        <div className="group dh-list">{lista.map(({ f, e }) => { const resp = S.team.find(t => t.id === f.resp)?.name;
          return <div key={f.id} className="row nm-fijo">
            <button className="grow nm-who" onClick={() => jefe && openSheet("fijo", { id: f.id })}><span className="t">{f.name}</span>
              <span className="st">{[S.cats?.[f.cat]?.name, f.approx ? `~${f.cur === "VES" ? bs(f.approx) : money(f.approx)}` : null, jefe && (resp ? `a cargo de ${resp}` : "sin responsable")].filter(Boolean).join(" · ")}</span></button>
            <span className={`dh-r ${!e.pago && e.dias <= 3 ? "nm-urge" : ""}`}><b>{e.pago ? (e.pago && (S.cajas || []).find(c => c.id === e.pago.from)?.cur === "VES" ? bs(e.pago.amount) : money(e.pago.amount)) : "Pendiente"}</b><small className={!e.pago && e.dias <= 3 ? "due" : ""}>{e.txt}</small></span>
            {!e.pago && <span className="gx-btns"><button className="btn small press" onClick={() => openSheet("gasto", { fijo: f.id })}>Pagar</button></span>}
          </div>; })}</div></section>}
    {jefe && lista.length > 0 && <div className="btns"><button className="btn plain press" onClick={() => openSheet("fijo", {})}><Icon n="plus" w="b" />Nuevo gasto fijo</button></div>}
  </>;
}

export function FijoSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const f = (S.fijos || []).find(x => x.id === id);
  const [nombre, setNombre] = useState(f?.name || ""), [cat, setCat] = useState(f?.cat || "servicios"), [cur, setCur] = useState(f?.cur || "USD");
  const [monto, setMonto] = useState(f?.approx != null ? String(f.approx) : ""), [dia, setDia] = useState(f ? String(f.day) : "5"), [resp, setResp] = useState(f?.resp || "");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const cats = Object.entries(S.cats || {}).filter(([, c]) => !c.parent);
  const submit = async e => { e.preventDefault(); setErr(""); const d = parseInt(dia, 10), m = monto.trim() ? num(monto) : null;
    if (nombre.trim().length < 2) return setErr("Escribe el nombre."); if (!(d >= 1 && d <= 28)) return setErr("El día va del 1 al 28."); if (m != null && !(m > 0)) return setErr("El monto no es válido.");
    setBusy(true); const e2 = await act(a => a.guardarGastoFijo({ id: id || null, nombre: nombre.trim(), categoria: cat, monto_aprox: m, moneda: cur, dia_mes: d, responsable: resp || null }), id ? "Guardado" : "Gasto fijo agregado");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  const quitar = async () => { const e2 = await act(a => a.guardarGastoFijo({ id, activo: false }), "Ya no se paga"); if (!e2) closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="fjN">Nombre</label><input id="fjN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej.: Internet" maxLength={60} /></div>
      <div className="row"><label className="k" htmlFor="fjD">Vence el día</label><input id="fjD" className="field-in money iv-num" inputMode="numeric" value={dia} onChange={e => setDia(e.target.value)} /></div>
      <div className="row"><label className="k" htmlFor="fjM">Monto aproximado</label><span className="pre">{cur === "VES" ? "Bs." : "$"}</span><input id="fjM" className="field-in money iv-num" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} placeholder="Opcional" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Moneda</div><Seg value={cur} onChange={setCur} label="Moneda" options={[["USD", "Dólares"], ["VES", "Bolívares"]]} /></section>
    <section className="sec"><div className="sec-h">Categoría</div><Chips value={cat} onChange={setCat} label="Categoría" options={cats.map(([k, c]) => [k, c.name])} /></section>
    <section className="sec"><div className="sec-h">¿Quién lo paga?</div><Chips value={resp} onChange={setResp} label="Responsable" options={[["", "Sin asignar"], ...S.team.map(t => [t.id, t.name])]} />
      <p className="sec-f">Esa persona ve este pago, recibe el aviso tres días antes y lo registra con su comprobante. Si no es de Dirección o Administración, lo paga desde su caja.</p></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : id ? "Guardar" : "Agregar gasto fijo"}</button>
      {id && <button type="button" className="btn plain press" onClick={quitar}>Ya no se paga</button>}</div>
  </form>;
}
