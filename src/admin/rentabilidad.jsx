// Rentabilidad por estadía (spec docs/specs/rentabilidad.md · migración 0048).
// Reportes → Rentabilidad: el mes con cuánto dejó cada estadía. En la ficha de la reserva, el detalle.
// Al anotar un gasto, se puede marcar para qué estadía es. Las cifras solo las ven Dirección y Administración.
import { useState } from "react";
import { useMC, Icon, Head, Chips } from "./ui.jsx";
import { T0, TODAY, MESL, PLAN, SEASONS, frange, money, addDays } from "./util.js";
import { rentaDe, rentaMes, costoCasaMes, nochesMes } from "./rentabilidad-calc.js";

const Mes = s => s[0].toUpperCase() + s.slice(1);
const pct = p => p == null ? "—" : `${p} %`;
const nombre = (S, r) => (S.guests?.[r.g]?.name || "").trim() || r.code || "Reserva";

export function Rentabilidad() {
  const { S, openSheet } = useMC();
  const [k, setK] = useState(0);
  const d = new Date(T0.getFullYear(), T0.getMonth() + k, 1), y = d.getFullYear(), mo = d.getMonth();
  const M = rentaMes(S, y, mo, TODAY), T = M.total;
  const casaMes = costoCasaMes(S, M.pre), nochesM = nochesMes(S, M.pre);
  const mesN = `${MESL[mo]}${y !== T0.getFullYear() ? ` ${y}` : ""}`;
  const fila = (x, label, sub) => <div key={x.k} className="row"><span className="grow"><span className="t">{label}</span><span className="st">{sub}</span></span>
    <span className="dh-r"><b>{money(x.porNoche)}</b><small>por noche · {pct(x.pct)}</small></span></div>;
  return <>
    <Head eyebrow={`${Mes(MESL[mo])} ${y}`} title="Rentabilidad" lead="Cuánto dejó cada estadía después de lo que se gastó en ella.">
      <div className="stats compact"><div className="stat"><b>{money(T.cobrado)}</b><span>cobrado</span></div>
        <div className="stat"><b className={T.deja < 0 ? "fl-neg" : ""}>{money(T.deja)}</b><span>dejó · {pct(T.pct)}</span></div>
        <div className="stat"><b className={T.despues < 0 ? "fl-neg" : ""}>{money(T.despues)}</b><span>después de la casa</span></div></div>
    </Head>
    <section className="sec"><div className="sec-h"><h2>Estadías</h2>
      <span className="pr-nav"><button type="button" className="press" onClick={() => setK(k - 1)} aria-label="Mes anterior"><Icon n="chevL" c="s" /></button>
        <span>{Mes(MESL[mo])}</span>
        <button type="button" className="press" onClick={() => setK(k + 1)} disabled={k >= 0} aria-label="Mes siguiente"><Icon n="chev" c="s" /></button></span></div>
      {M.filas.length ? <div className="group">{M.filas.map(x => <button key={x.r.id} type="button" className="row press" onClick={() => openSheet("renta", { id: x.r.id })}>
          <span className="grow"><span className="t">{nombre(S, x.r)}{x.r.state === "casa" && <small className="pr-solo"> · en casa</small>}</span>
            <span className="st">{frange(x.r.in, x.r.out)} · {PLAN[x.r.plan]?.short || x.r.plan} · {x.r.people} personas{x.sinCosto.length ? " · faltan costos" : ""}</span></span>
          <span className={`dh-r ${x.deja < 0 ? "fl-neg" : ""}`}><b>{money(x.deja)}</b><small>{pct(x.pct)} · {money(x.porNoche)}/noche</small></span>
          <Icon n="chev" c="s chev" /></button>)}</div>
        : <p className="sec-f">No hay estadías que terminen en {mesN}.</p>}
      {M.filas.length > 0 && <p className="sec-f">«Dejó» es lo cobrado menos los costos de la estadía: lo que se usó del inventario y los gastos marcados para ella. Toca una para ver el detalle.</p>}</section>

    {M.filas.length > 1 && <section className="sec"><div className="sec-h"><h2>Comparar</h2></div>
      <div className="group">{M.porPlan.map(x => fila(x, `Plan ${PLAN[x.k]?.short || x.k}`, `${x.n} ${x.n === 1 ? "estadía" : "estadías"} · ${x.noches} noches`))}</div>
      <div className="group" style={{ marginTop: 12 }}>{M.porTemporada.map(x => fila(x, SEASONS[x.k] || x.k, `${x.n} ${x.n === 1 ? "estadía" : "estadías"} · ${x.noches} noches`))}</div>
      <p className="sec-f">Lo que dejó por noche, en promedio. Por persona: {money(T.porPersona)} en {mesN}.</p></section>}

    <section className="sec"><p className="sec-f"><b>Costos de la casa de {mesN}:</b> {money(casaMes)} de nómina y gastos fijos{nochesM ? `, entre ${nochesM} noches vendidas: ${money(casaMes / nochesM)} por noche` : ""}.{k === 0 ? " El mes todavía no cierra: falta lo que se pague de aquí a fin de mes." : ""}</p></section>
  </>;
}

// El detalle de una estadía: en Reportes → Rentabilidad y en la ficha de la reserva.
export function BloqueRenta({ r, titulo = true }) {
  const { S } = useMC();
  const x = rentaDe(S, r);
  const kv = (k, v, cls = "") => <div className={`row ${cls}`}><span className="k">{k}</span><span className="val">{v}</span></div>;
  return <section className="sec">{titulo && <div className="sec-h">Rentabilidad</div>}
    <div className="group kv rt-kv">
      {kv("Cobrado", money(x.cobrado))}
      {x.lineas.map((l, i) => <div key={i} className="row rt-l"><span className="k">{l.txt}{l.extra && <small> · {l.extra}</small>}</span><span className="val">− {money(l.monto)}</span></div>)}
      {!x.lineas.length && <div className="row rt-l"><span className="k">Sin costos anotados para esta estadía</span></div>}
      {kv("Dejó", <>{money(x.deja)} <small>· {pct(x.pct)}</small></>, `rt-tot ${x.deja < 0 ? "fl-neg" : ""}`)}
      {kv(`Costos de la casa · ${x.noches} ${x.noches === 1 ? "noche" : "noches"}`, `− ${money(x.casa)}`)}
      {kv("Después de la casa", <>{money(x.despues)} <small>· {pct(x.pctCasa)}</small></>, `rt-tot ${x.despues < 0 ? "fl-neg" : ""}`)}
    </div>
    {x.sinCosto.length > 0 && <p className="sec-f"><b>Sin costo cargado</b> (no suman): {x.sinCosto.join(", ")}. Ponles el costo por unidad en Inventario.</p>}
    <p className="sec-f">{money(x.porNoche)} por noche · {money(x.porPersona)} por persona. Los costos de la casa son la nómina y los gastos fijos del mes, repartidos entre las noches vendidas.</p>
  </section>;
}
export function RentaSheet({ id }) {
  const { S } = useMC();
  const r = (S.reservas || []).find(x => x.id === id);
  if (!r) return <p className="sec-f">Esta reserva ya no está.</p>;
  return <div className="form"><p className="sec-f" style={{ marginTop: 0 }}>{frange(r.in, r.out)} · {PLAN[r.plan]?.short || r.plan} · {r.people} personas</p><BloqueRenta r={r} titulo={false} /></div>;
}

// Al anotar un gasto: «¿Es para una estadía?». Las que están en casa, llegan en 7 días o salieron hace 7 días.
export function estadiasCerca(S) {
  return (S.reservas || []).filter(r => r.state === "casa" || (r.state === "confirmada" && r.in <= addDays(TODAY, 7) && r.out >= TODAY) || (r.state === "finalizada" && r.out >= addDays(TODAY, -7)))
    .sort((a, b) => a.in < b.in ? -1 : 1);
}
export function ParaEstadia({ value, onChange }) {
  const { S } = useMC();
  const xs = estadiasCerca(S);
  if (!xs.length) return null;
  return <section className="sec"><div className="sec-h">¿Es para una estadía? <span className="gx-req">opcional</span></div>
    <Chips value={value} onChange={onChange} label="Estadía" options={[["", "No"], ...xs.map(r => [r.id, `${nombre(S, r).split(/\s+/)[0]} · ${frange(r.in, r.out)}`])]} />
    <p className="sec-f">Márcalo si es el mercado o una compra para ese grupo: así se sabe cuánto costó cada estadía.</p></section>;
}
