// Presupuesto mensual por categoría (spec docs/specs/presupuesto.md · migración 0045).
// Dirección y Administración ponen cuánto quieren gastar al mes; el panel propone un monto
// con el promedio de los últimos meses. Quien anota un gasto recibe un aviso si con ese
// gasto la categoría se pasa (sin cifras si no es jefe).
import { useEffect, useState } from "react";
import { useMC, Icon, Seg, Err } from "./ui.jsx";
import { T0, MESL, money } from "./util.js";
import { presupuestoAviso } from "../lib/api.js";

const pad = n => String(n).padStart(2, "0");
const ymDe = (y, mo, k = 0) => { const d = new Date(y, mo + k, 1); return { y: d.getFullYear(), mo: d.getMonth(), pre: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }; };
const Mes = s => s[0].toUpperCase() + s.slice(1);

// Categorías madre activas, en su orden.
export const madres = S => Object.entries(S.cats || {}).filter(([, c]) => !c.parent).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
export const madreDe = (S, k) => S.cats?.[k]?.parent || k;
// El presupuesto que vale en un mes: el del mes, o el general.
export const presupuestoDe = (S, cat, pre) => { const b = S.budget?.[cat]; return b ? (b.m[pre] ?? b.all ?? null) : null; };
// Lo gastado por categoría madre en un mes, en dólares.
export function gastadoPorMadre(S, pre) {
  const o = {}; (S.movs || []).filter(m => m.type === "gasto" && m.date.startsWith(pre)).forEach(m => { const k = madreDe(S, m.cat); o[k] = (o[k] || 0) + m.usd; });
  return o;
}
// Lo que propone el panel: el promedio de los últimos 3 meses con gastos en esa categoría, redondeado hacia arriba a $10.
export function sugerido(S, cat, y, mo) {
  const vals = [];
  for (let i = 1; i <= 12 && vals.length < 3; i++) { const v = gastadoPorMadre(S, ymDe(y, mo, -i).pre)[cat] || 0; if (v > 0) vals.push(v); }
  return vals.length ? Math.ceil(vals.reduce((s, v) => s + v, 0) / vals.length / 10) * 10 : null;
}
export const estadoDe = (g, b) => !b ? "sin" : g > b ? "pasa" : g >= b * 0.8 ? "cerca" : "ok";

/* ---------- Gastos → Presupuesto ---------- */
export function Presupuesto() {
  const { S, openSheet } = useMC();
  const [k, setK] = useState(0);
  if (!S.budget) return null; // aún sin la migración 0045
  const cur = ymDe(T0.getFullYear(), T0.getMonth(), k);
  const gas = gastadoPorMadre(S, cur.pre);
  const filas = madres(S).map(([key, c]) => { const b = presupuestoDe(S, key, cur.pre), g = gas[key] || 0; return { key, name: c.name, b, g, est: estadoDe(g, b), propio: S.budget?.[key]?.m[cur.pre] != null }; });
  const conB = filas.filter(f => f.b), totB = conB.reduce((s, f) => s + f.b, 0), totG = conB.reduce((s, f) => s + f.g, 0);
  return <section className="sec"><div className="sec-h"><h2>Presupuesto</h2>
      <span className="pr-nav"><button type="button" className="press" onClick={() => setK(k - 1)} aria-label="Mes anterior"><Icon n="chevL" c="s" /></button>
        <span>{Mes(MESL[cur.mo])}{cur.y !== T0.getFullYear() ? ` ${cur.y}` : ""}</span>
        <button type="button" className="press" onClick={() => setK(k + 1)} disabled={k >= 2} aria-label="Mes siguiente"><Icon n="chev" c="s" /></button></span></div>
    {conB.length > 0 && <p className={`pr-tot ${totG > totB ? "pasa" : ""}`}>{totG > totB ? `Se pasó del presupuesto por ${money(totG - totB)}` : `Quedan ${money(totB - totG)} de ${money(totB)}`}{k === 0 ? " para el resto del mes" : ""}</p>}
    <div className="group">{filas.map(f => <button key={f.key} type="button" className={`row press pr-row ${f.est}`} onClick={() => openSheet("presupuesto", { cat: f.key, pre: cur.pre })}>
      <span className="grow"><span className="t">{f.name}{f.propio && <small className="pr-solo"> · solo este mes</small>}</span>
        {f.b ? <i className="pr-bar" style={{ "--w": `${Math.min(100, f.g / f.b * 100)}%` }} aria-hidden="true" /> : null}
        <span className="st">{f.b ? (f.est === "pasa" ? `Se pasó por ${money(f.g - f.b)}` : `${money(f.g)} de ${money(f.b)} · ${Math.round(f.g / f.b * 100)} %`) : `${money(f.g)} gastado · sin presupuesto`}</span></span>
      <Icon n="chev" c="s" /></button>)}</div>
    <p className="sec-f">Toca una categoría para ponerle o cambiarle el monto. Amarillo: va por encima del 80 %. Rojo: se pasó. Solo lo ven Dirección y Administración.</p>
  </section>;
}

const num = v => { const s = String(v ?? "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };

export function PresupuestoSheet({ cat, pre }) {
  const { S, act, closeSheet } = useMC();
  const [y, m] = pre.split("-").map(Number);
  const general = S.budget?.[cat]?.all ?? null, delMes = S.budget?.[cat]?.m[pre] ?? null;
  const [scope, setScope] = useState(delMes != null ? "mes" : "all");
  const [monto, setMonto] = useState(() => String((delMes ?? general) ?? ""));
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const sug = sugerido(S, cat, y, m - 1);
  const g = gastadoPorMadre(S, pre)[cat] || 0;
  const mesN = `${MESL[m - 1]}${y !== T0.getFullYear() ? ` ${y}` : ""}`;
  const guardar = async e => { e.preventDefault(); const n = num(monto);
    if (!(n > 0)) return setErr("Escribe un monto mayor que cero.");
    setBusy(true); const e2 = await act(a => a.guardarPresupuesto(cat, n, scope === "mes" ? `${pre}-01` : null), "Presupuesto guardado"); setBusy(false);
    if (e2) setErr(e2); else closeSheet(); };
  const quitar = async () => { setBusy(true); const e2 = await act(a => a.quitarPresupuesto(cat, scope === "mes" ? `${pre}-01` : null), scope === "mes" ? `${Mes(mesN)} vuelve al presupuesto general` : "Presupuesto quitado"); setBusy(false);
    if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={guardar}>
    <p className="sec-f" style={{ marginTop: 0 }}>{S.cats?.[cat]?.name} · en {mesN} van {money(g)}{general != null ? ` · general: ${money(general)} al mes` : ""}</p>
    <section className="sec"><Seg value={scope} onChange={v => { setScope(v); setMonto(String((v === "mes" ? (delMes ?? general) : general) ?? "")); setErr(""); }} label="Para"
      options={[["all", "Todos los meses"], ["mes", `Solo ${mesN}`]]} /></section>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="prM">Monto al mes</label>
      <span className="pr-in"><span>$</span><input id="prM" className="field-in money" inputMode="decimal" value={monto} onChange={e => { setMonto(e.target.value); setErr(""); }} placeholder="0" autoFocus /></span></div></div>
      {sug && <button type="button" className="pr-sug press" onClick={() => setMonto(String(sug))}><span>Propuesta del panel: <b>{money(sug)}</b></span><small>promedio de lo gastado en los últimos meses · Usar</small></button>}
      {!sug && <p className="sec-f">Todavía no hay meses con gastos en esta categoría para proponer un monto.</p>}</section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Guardar"}</button>
      {(scope === "mes" ? delMes != null : general != null) && <button type="button" className="btn plain press" disabled={busy} onClick={quitar}>{scope === "mes" ? "Volver al general" : "Quitar presupuesto"}</button>}</div>
  </form>;
}

/* ---------- El aviso al anotar un gasto ---------- */
export function AvisoPresupuesto({ cat, usd, fecha }) {
  const { S } = useMC();
  const [r, setR] = useState(null);
  useEffect(() => {
    if (!cat || !(usd > 0)) { setR(null); return; }
    let vivo = true; const t = setTimeout(() => presupuestoAviso(cat, usd, fecha).then(x => { if (vivo) setR(x); }), 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [cat, usd, fecha]);
  if (!r || !["pasa", "cerca"].includes(r.estado)) return null;
  const name = S.cats?.[madreDe(S, cat)]?.name || "Esta categoría";
  const conCifras = r.presupuesto != null;
  const txt = r.estado === "pasa"
    ? conCifras ? `Con este gasto, ${name} pasa el presupuesto del mes por ${money(r.exceso)} (${money(r.con_este)} de ${money(r.presupuesto)}).` : `Con este gasto, ${name} pasa el presupuesto del mes. Dirección lo verá en su Hoy.`
    : conCifras ? `Con este gasto, ${name} llega al ${Math.round(r.con_este / r.presupuesto * 100)} % del presupuesto del mes (${money(r.con_este)} de ${money(r.presupuesto)}).` : `Con este gasto, ${name} queda cerca del límite del mes.`;
  return <div className={`note pr-aviso ${r.estado}`} role="status"><Icon n="alert" c="s" w="f" /><span>{txt} Igual puedes guardarlo.</span></div>;
}
