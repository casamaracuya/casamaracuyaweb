// Flujo de caja (spec docs/specs/flujo-caja.md · migración 0047): cuánto dinero habría en los
// próximos 30, 60 o 90 días, con un aviso si baja del colchón mínimo (o de cero, si no hay colchón).
// Solo lo ven Dirección y Administración. El cálculo está en flujo-calc.js.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMC, Icon, Head, Seg, Switch, Err } from "./ui.jsx";
import { TODAY, addDays, fdate, frange, money } from "./util.js";
import { proyectar, colchonSugerido } from "./flujo-calc.js";

const ROJO = "#B5432F";
const corto = n => money(n);
const signo = n => (n > 0 ? "+ " : n < 0 ? "− " : "") + money(Math.abs(n)).replace("− ", "");

// El aviso para el Hoy: si en los próximos 30 días el saldo baja del colchón (o de cero).
export function avisoFlujo(S) {
  if (S.colchon === undefined) return null;
  const P = proyectar(S, { dias: 30, colchon: S.colchon });
  return P.bajo ? { fecha: P.bajo.fecha, saldo: P.bajo.saldo, colchon: P.colchon } : null;
}

function useAncho() {
  const ref = useRef(null); const [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w];
}
const paso = v => { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return ([1, 2, 2.5, 5, 10].find(s => n <= s) || 10) * p; };

// Línea del saldo día por día, con la línea del colchón. Bajo el colchón, la línea se pinta en rojo.
function Linea({ serie, umbral, colchon }) {
  const [ref, W] = useAncho();
  const [on, setOn] = useState(null);
  const H = 210, top = 14, bot = 26, n = serie.length;
  const vals = serie.map(d => d.saldo);
  // Escala ajustada a los datos (es una línea, no barras): el cero solo entra si el saldo se acerca a él.
  const vmin = Math.min(...vals, umbral || Infinity), vmax = Math.max(...vals, umbral);
  let lo = vmin - Math.max((vmax - vmin) * 0.15, Math.abs(vmax) * 0.02, 50), hi = vmax + Math.max((vmax - vmin) * 0.15, Math.abs(vmax) * 0.02, 50);
  if (vmin <= Math.abs(vmax) * 0.3) lo = Math.min(lo, 0);
  const st = paso((hi - lo) / 3 || 1); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
  const ticks = []; for (let v = lo; v <= hi + st / 2; v += st) ticks.push(v);
  const x = i => n > 1 ? (i / (n - 1)) * W : 0, y = v => top + (hi - v) / (hi - lo || 1) * (H - top - bot);
  const d = serie.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.saldo).toFixed(1)}`).join("");
  const meses = serie.map((p, i) => ({ p, i })).filter(({ p, i }) => i > 3 && p.fecha.endsWith("-01"));
  const mover = e => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round((e.clientX - r.left) / r.width * (n - 1)); setOn(Math.max(0, Math.min(n - 1, i))); };
  const sel = on != null ? serie[on] : null, ult = serie[n - 1];
  return <figure className="fl-chart" ref={ref} aria-label={`Saldo estimado día por día hasta el ${fdate(ult.fecha)}`}>
    {W > 0 && <svg width={W} height={H} role="img" aria-hidden="true" onPointerMove={mover} onPointerDown={mover} onPointerLeave={() => setOn(null)}>
      <defs><clipPath id="flBajo"><rect x="0" y={y(umbral)} width={W} height={Math.max(0, H - bot - y(umbral))} /></clipPath></defs>
      {ticks.map(v => <g key={v}><line x1="0" x2={W} y1={y(v)} y2={y(v)} className={v === 0 ? "fl-cero" : "fl-grid"} /><text x="0" y={y(v) - 5} className="fl-tick">{corto(v)}</text></g>)}
      {colchon != null && <g><line x1="0" x2={W} y1={y(umbral)} y2={y(umbral)} stroke={ROJO} strokeWidth="1.5" strokeDasharray="5 4" /><text x={W} y={serie[n - 1].saldo >= umbral && y(serie[n - 1].saldo) > y(umbral) - 24 ? y(umbral) + 15 : y(umbral) - 6} textAnchor="end" className="fl-tick fl-col">Colchón {money(colchon)}</text></g>}
      <path d={`${d}L${W} ${H - bot}L0 ${H - bot}Z`} className="fl-area" />
      <path d={d} fill="none" stroke="var(--verde-tabla)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <path d={d} fill="none" stroke={ROJO} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" clipPath="url(#flBajo)" />
      <text x="0" y={H - 8} className="fl-tick">Hoy</text>
      {meses.map(({ p, i }) => <text key={p.fecha} x={x(i)} y={H - 8} textAnchor="middle" className="fl-tick">{fdate(p.fecha).split(" ").pop()}</text>)}
      {sel == null && <><circle cx={x(n - 1)} cy={y(ult.saldo)} r="4" fill="var(--verde-tabla)" stroke="var(--paper)" strokeWidth="2" /></>}
      {sel && <g><line x1={x(on)} x2={x(on)} y1={top} y2={H - bot} className="fl-cross" /><circle cx={x(on)} cy={y(sel.saldo)} r="5" fill={sel.saldo < umbral ? ROJO : "var(--verde-tabla)"} stroke="var(--paper)" strokeWidth="2" /></g>}
    </svg>}
    {sel && <div className="fl-tip" role="tooltip" style={{ left: Math.min(Math.max(x(on), 70), W - 70) }}><b>{fdate(sel.fecha)}</b>{money(sel.saldo)}</div>}
  </figure>;
}

export function Flujo() {
  const { S, openSheet } = useMC();
  const [h, setH] = useState(30), [pos, setPos] = useState(false), [abierta, setAbierta] = useState(null);
  const colchon = S.colchon ?? null;
  const P = useMemo(() => proyectar(S, { dias: 90, posibles: pos, colchon }), [S, pos, colchon]);
  const posibles = useMemo(() => proyectar(S, { dias: 90, posibles: true }).eventos.filter(e => e.tipo === "posible"), [S]);
  if (S.colchon === undefined) return <><Head title="Flujo de caja" /><section className="sec"><p className="sec-f">El flujo de caja se activa cuando se aplique la actualización de la base de datos.</p></section></>;
  const fin = addDays(TODAY, h);
  const serie = P.serie.slice(0, h + 1), semanas = P.semanas.filter(w => w.desde <= fin);
  const stat = (k, lab) => { const v = k === 0 ? P.inicio : P.en(k), dv = v - P.inicio;
    return <div className="stat"><b className={v < P.umbral ? "fl-neg" : ""}>{money(v)}</b><span>{lab}{k > 0 && <small className="fl-dif">{signo(dv)}</small>}</span></div>; };
  return <>
    <Head eyebrow="Estimado" title="Flujo de caja" lead="Cuánto dinero habría en las cuentas y cajas si todo sale como está previsto.">
      <div className="stats compact">{stat(0, "hoy")}{stat(30, "en 30 días")}{stat(90, "en 90 días")}</div>
    </Head>

    <section className="sec">{P.bajo
      ? <div className="fl-alerta" role="status"><Icon n="alert" c="s" w="f" /><span>El <b>{fdate(P.bajo.fecha)}</b> el saldo quedaría en <b>{money(P.bajo.saldo)}</b>, {P.colchon ? <>debajo de tu colchón de {money(P.colchon)}</> : <>en negativo</>}.
          {P.min.fecha !== P.bajo.fecha && <> Lo más bajo sería {money(P.min.saldo)} el {fdate(P.min.fecha)}.</>}</span></div>
      : <div className="fl-bien"><Icon n="check" c="s" w="b" /><span>En los próximos 90 días el saldo no baja {P.colchon ? <>de tu colchón de {money(P.colchon)}</> : <>de cero</>}. Lo más bajo: {money(P.min.saldo)} el {fdate(P.min.fecha)}.</span></div>}</section>

    <section className="sec"><div className="fl-ctrl"><Seg value={h} onChange={setH} label="Días" options={[[30, "30 días"], [60, "60 días"], [90, "90 días"]]} /></div>
      <div className="card chart-card"><Linea serie={serie} umbral={P.umbral} colchon={P.colchon} /></div>
      {posibles.length > 0 && <div className="group" style={{ marginTop: 12 }}><div className="row"><label className="grow" htmlFor="flPos"><span className="t">Incluir solicitudes como posibles</span>
        <span className="st">{posibles.length === 1 ? "1 solicitud sin pago" : `${posibles.length} solicitudes sin pago`} · {money(posibles.reduce((t, e) => t + e.monto, 0))}</span></label>
        <Switch id="flPos" checked={pos} onChange={setPos} label="Incluir solicitudes como posibles" /></div></div>}</section>

    <section className="sec"><div className="sec-h"><h2>Semana por semana</h2></div>
      <div className="group fl-sem">{semanas.map(w => { const o = abierta === w.desde;
        return <div key={w.desde} className={`fl-w ${o ? "on" : ""}`}>
          <button type="button" className="row press" aria-expanded={o} onClick={() => setAbierta(o ? null : w.desde)}>
            <span className="grow"><span className="t">{w.desde === TODAY ? (w.hasta === TODAY ? "Hoy" : `Hoy al ${fdate(w.hasta).replace(/^\S+ /, "")}`) : frange(w.desde, w.hasta)}</span>
              <span className="st">{[w.entra ? `entra ${money(w.entra)}` : null, w.sale ? `sale ${money(w.sale)}` : null].filter(Boolean).join(" · ") || "sin movimientos"}</span></span>
            <span className={`dh-r ${w.saldo < P.umbral ? "fl-neg" : ""}`}><b>{money(w.saldo)}</b><small>al cierre</small></span>
            <Icon n="chev" c="s chev" /></button>
          {o && <ul className="fl-det">{w.det.map((e, i) => <li key={i}><span>{e.txt}{e.tipo === "posible" && <small> · posible</small>}<small>{e.estimado ? "estimado con el presupuesto" : fdate(e.fecha)}</small></span><b>{signo(e.monto)}</b></li>)}
            {!w.det.length && <li><span>Nada previsto esta semana.</span></li>}</ul>}
        </div>; })}</div>
      <p className="sec-f">Toca una semana para ver qué entra y qué sale.</p></section>

    <section className="sec"><div className="group"><button type="button" className="row press" onClick={() => openSheet("colchon")}>
      <span className="grow"><span className="t">Colchón mínimo</span><span className="st">{P.colchon ? `Avisa si el saldo baja de ${money(P.colchon)}` : "Sin colchón: avisa solo si el saldo baja de cero"}</span></span>
      <span className="dh-r"><b>{P.colchon ? money(P.colchon) : "Poner"}</b></span><Icon n="chev" c="s chev" /></button></div></section>

    <section className="sec fl-notas">
      {P.sinPresupuesto.length > 0 && <p className="sec-f"><b>No se estiman</b> los gastos del día a día de {lista(P.sinPresupuesto)}, porque no tienen presupuesto. Pónselo en Gastos → Presupuesto.</p>}
      {P.sinMonto.length > 0 && <p className="sec-f"><b>Gastos fijos sin monto aproximado</b> (no se cuentan): {lista(P.sinMonto)}.</p>}
      {P.sinTasa && <p className="sec-f"><b>Sin la tasa del día</b>, lo que está en bolívares no se suma.</p>}
      <p className="sec-f">Es un estimado con lo que el panel sabe hoy: los saldos que faltan cobrar (7 días antes de cada llegada), la nómina, los gastos fijos, las facturas por pagar y el presupuesto de cada categoría. No es un saldo real.</p>
    </section>
  </>;
}
const lista = xs => xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`;

const num = v => { const s = String(v ?? "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };
export function ColchonSheet() {
  const { S, act, closeSheet } = useMC();
  const [monto, setMonto] = useState(S.colchon ? String(S.colchon) : "");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const sug = colchonSugerido(S);
  const guardar = async e => { e.preventDefault(); const n = num(monto);
    if (!(n > 0)) return setErr("Escribe un monto mayor que cero.");
    setBusy(true); const e2 = await act(a => a.guardarColchon(n), "Colchón guardado"); setBusy(false);
    if (e2) setErr(e2); else closeSheet(); };
  const quitar = async () => { setBusy(true); const e2 = await act(a => a.guardarColchon(null), "Colchón quitado"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={guardar}>
    <p className="sec-f" style={{ marginTop: 0 }}>El saldo que quieres tener siempre, como mínimo. Si el flujo de caja prevé que baje de ahí, avisa con la fecha.</p>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="flC">Colchón</label>
      <span className="pr-in"><span>$</span><input id="flC" className="field-in money" inputMode="decimal" value={monto} onChange={e => { setMonto(e.target.value); setErr(""); }} placeholder="0" autoFocus /></span></div></div>
      {sug && <button type="button" className="pr-sug press" onClick={() => setMonto(String(sug))}><span>Propuesta del panel: <b>{money(sug)}</b></span><small>un mes de nómina y gastos fijos · Usar</small></button>}</section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Guardar"}</button>
      {S.colchon != null && <button type="button" className="btn plain press" disabled={busy} onClick={quitar}>Quitar colchón</button>}</div>
  </form>;
}
