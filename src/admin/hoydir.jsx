// «Hoy» de Dirección (spec docs/specs/gastos.md): un resumen del negocio, sin solicitudes ni seguimientos.
import { TarjetaApp } from "./avisos.jsx";
import { useState } from "react";
import { madres, presupuestoDe, gastadoPorMadre, estadoDe } from "./presupuesto.jsx";
import { Link } from "react-router-dom";
import { useMC, Icon, Head } from "./ui.jsx";
import { T0, TODAY, MES, MESL, DIAL, HOLDS, PLAN, frange, rel, money, monthStats, nights, initials, ROLES, addDays } from "./util.js";

const pad = n => String(n).padStart(2, "0");
export const bs = n => "Bs. " + Math.round(n).toLocaleString("es-VE");

// Saldo de cada caja: lo que entró menos lo que salió (en su propia moneda).
export function saldos(S) {
  const s = {}; (S.cajas || []).forEach(c => { s[c.id] = 0; });
  // Los pagos de las reservas entran solos a la cuenta de la casa que tiene ese método (Zelle → Zelle…).
  (S.payments || []).forEach(p => { const c = (S.cajas || []).find(c => c.kind === "casa" && c.method && c.method === p.method);
    if (c && (!c.since || p.date >= c.since)) s[c.id] += c.cur === "VES" ? (p.currency !== "USD" && p.orig != null ? (p.amount < 0 ? -1 : 1) * Math.abs(p.orig) : 0) : p.amount; });
  (S.movs || []).forEach(m => {
    if (m.from && m.from in s) s[m.from] -= m.amount;
    if (m.to && m.to in s) s[m.to] += m.type === "cambio" ? (m.amountTo || 0) : m.amount;
  });
  return s;
}
// Lo que se gastó en un mes, en dólares (cada gasto guarda su equivalente con la tasa de su día).
export const gastosMes = (S, pre) => (S.movs || []).filter(m => m.type === "gasto" && m.date.startsWith(pre));

const Mes = s => s[0].toUpperCase() + s.slice(1);
const ym = (y, mo, k) => { const d = new Date(y, mo + k, 1); return { y: d.getFullYear(), mo: d.getMonth(), pre: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }; };

export default function HoyDireccion({ al, AlertRow }) {
  const { S, R, me, openSheet } = useMC();
  const [k, setK] = useState(0); // 0 = este mes; -1 = el anterior…
  const d = new Date(), h = d.getHours(), hi = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
  const nombre = (me?.name || "").trim().split(/\s+/)[0] || R.name.toLowerCase();
  const cur = ym(T0.getFullYear(), T0.getMonth(), k), prev = ym(cur.y, cur.mo, -1);
  const { y, mo, pre } = cur, pm = prev.mo;
  const fin = (c) => { const m = monthStats(S, c.y, c.mo), g = gastosMes(S, c.pre), gas = g.reduce((s, x) => s + x.usd, 0); return { m, g, gas, gan: m.cash - gas }; };
  const A = fin(cur), P = fin(prev);
  const m = A.m, g = A.g, gas = A.gas, gan = A.gan, ganP = P.gan, gasP = P.gas, mp = P.m;
  const sinGastos = !g.length;
  // Tendencia: ganancia de los últimos 6 meses hasta el mes que se mira.
  const serie = [-5, -4, -3, -2, -1, 0].map(i => { const c = ym(y, mo, i); return { ...c, gan: fin(c).gan }; });
  const sMax = Math.max(1, ...serie.map(x => Math.abs(x.gan)));
  const aportes = (S.movs || []).filter(x => x.type === "inyeccion" && x.date.startsWith(pre)).reduce((s, x) => s + x.usd, 0);
  const activas = S.reservas.filter(r => ["confirmada", "casa"].includes(r.state));
  const porCobrar = activas.reduce((s, r) => s + Math.max(0, (r.total || 0) - (r.paid || 0)), 0);
  const en30 = addDays(TODAY, 30);
  const reservado = S.reservas.filter(r => ["confirmada", "casa"].includes(r.state) && r.in <= en30 && r.out > TODAY).reduce((s, r) => s + (r.total || 0), 0);
  const llegan = S.reservas.filter(r => HOLDS.includes(r.state) && r.state !== "casa" && r.in >= TODAY).sort((a, b) => a.in < b.in ? -1 : 1).slice(0, 3);
  const enCasa = S.reservas.find(r => r.state === "casa");
  const G = id => S.guests[id] || {};

  // En qué se fue el dinero, y cuánto subió cada categoría contra el mes anterior.
  // Por categoría madre (las subcategorías suman a su madre), y contra el presupuesto del mes (0045).
  const porCat = gastadoPorMadre(S, pre), catP = gastadoPorMadre(S, prev.pre);
  madres(S).forEach(([kk]) => { if (presupuestoDe(S, kk, pre) && !porCat[kk]) porCat[kk] = 0; });
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]); const catMax = cats[0]?.[1] || 1;
  const conB = cats.filter(([kk]) => presupuestoDe(S, kk, pre)), totB = conB.reduce((s, [kk]) => s + presupuestoDe(S, kk, pre), 0), totG = conB.reduce((s, [, v]) => s + v, 0);

  // Dinero en manos del equipo: cajas de empleados, agrupadas por persona.
  const sal = saldos(S), gente = {};
  (S.cajas || []).filter(c => c.kind === "empleado" && c.active).forEach(c => {
    const p = gente[c.owner] ||= { id: c.owner, usd: 0, ves: 0 };
    if (c.cur === "VES") p.ves += sal[c.id]; else p.usd += sal[c.id]; });
  const tasaUsd = S.tasa?.usd || null;
  const equipo = Object.values(gente).map(p => { const t = S.team.find(x => x.id === p.id) || {}; return { ...p, name: t.name || "Equipo", role: ROLES[t.roles?.[0]]?.name || "" }; })
    .sort((a, b) => (b.usd + (tasaUsd ? b.ves / tasaUsd : 0)) - (a.usd + (tasaUsd ? a.ves / tasaUsd : 0)));
  const enManos = equipo.reduce((s, p) => s + p.usd + (tasaUsd ? p.ves / tasaUsd : 0), 0);

  const stat = (n, l, to) => <Link className="stat press" to={`/admin/${to}`}><b>{n}</b><span>{l}</span></Link>;
  return <>
    <Head eyebrow={<>{DIAL[d.getDay()]} {d.getDate()} de {MESL[d.getMonth()]}</>} title={<>{hi},<br /><em>{nombre}</em></>}>
      <div className="stats compact">{stat(<>{m.occ}<small>%</small></>, `ocupación de ${MESL[mo]}`, "calendario")}{stat(money(reservado), "reservado próximos 30 días", "calendario")}{stat(money(porCobrar), "por cobrar", "pagos")}</div>
    </Head>
    <TarjetaApp />

    <section className="sec"><div className="card dh-mes">
      <div className="dh-mes-nav">
        <button className="press" onClick={() => setK(k - 1)} aria-label="Mes anterior"><Icon n="chevL" c="s" /></button>
        <span>{Mes(MESL[mo])} {y}</span>
        <button className="press" onClick={() => setK(k + 1)} disabled={k >= 0} aria-label="Mes siguiente"><Icon n="chev" c="s" /></button>
      </div>
      <div className="dh-mes-a">
        <span className="dh-k">Ganancia {k === 0 ? "de este mes" : `de ${MESL[mo]}`}</span>
        <b className={`dh-big ${gan < 0 ? "neg" : ""}`}>{gan < 0 ? "−" : ""}{money(Math.abs(gan))}</b>
        {(mp.cash || gasP) > 0 && <span className="dh-note">{Mes(MESL[pm])} cerró en {ganP < 0 ? "−" : ""}{money(Math.abs(ganP))}</span>}
        <div className="dh-trend" role="img" aria-label="Ganancia de los últimos seis meses">
          {serie.map((x, i) => <div key={x.pre} className={`dh-tb ${i === 5 ? "on" : ""} ${x.gan < 0 ? "neg" : ""}`} title={`${Mes(MESL[x.mo])}: ${money(x.gan)}`}>
            <span className="col"><i style={{ "--h": `${Math.max(3, Math.abs(x.gan) / sMax * 100)}%` }} /></span><small>{MES[x.mo].slice(0, 3)}</small></div>)}
        </div>
      </div>
      <div className="dh-mes-b">
        <dl className="dh-led">
          <div><dt>Ingresos por reservas</dt><dd>{money(m.cash)}</dd></div>
          <div><dt>Gastos</dt><dd>{sinGastos ? "—" : `−${money(gas)}`}</dd></div>
          <div className="tot"><dt>Ganancia</dt><dd>{gan < 0 ? "−" : ""}{money(Math.abs(gan))}</dd></div>
          {aportes > 0 && <div className="apart"><dt>Aportes de Dirección <small>no suman a la ganancia</small></dt><dd>{money(aportes)}</dd></div>}
        </dl>
        <button type="button" className="dh-rep press" onClick={() => openSheet("reporte")}><Icon n="receipt" c="xs" />Reporte del mes en PDF</button>
        {sinGastos && <p className="dh-warn">Aún no se registran gastos de {MESL[mo]}: la ganancia real será menor.</p>}
      </div>
    </div></section>

    <section className="sec"><div className="sec-h"><h2>Llegadas</h2><Link to="/admin/calendario">Calendario</Link></div>
      <div className="group dh-list">{[enCasa, ...llegan].filter(Boolean).map(r => { const debe = Math.max(0, (r.total || 0) - (r.paid || 0)); const dd = new Date(r.in + "T12:00");
        return <button key={r.id} className="row press" onClick={() => openSheet("res", { id: r.id })}>
          <span className="dh-date">{r.state === "casa" ? "Ahora" : <>{dd.getDate()} {MES[dd.getMonth()].toLowerCase()}</>}</span>
          <span className="grow"><span className="t">{G(r.g).name}</span><span className="st">{r.state === "casa" ? "En la casa" : rel(r.in)} · {nights(r)} noches · {r.people} pers.</span></span>
          <span className="dh-r"><b>{money(r.total || 0)}</b><small className={debe > 0 ? "due" : ""}>{debe > 0 ? `Falta ${money(debe)}` : "Pagada"}</small></span>
        </button>; })}
        {!enCasa && !llegan.length && <div className="row"><span className="st">No hay llegadas confirmadas.</span></div>}
      </div></section>

    <section className="sec"><div className="sec-h"><h2>Gastos {k === 0 ? "del mes" : `de ${MESL[mo]}`}</h2><Link to="/admin/gastos">Ver todo</Link></div>
      {totB > 0 && <p className={`pr-tot ${totG > totB ? "pasa" : ""}`}>{totG > totB ? `Se pasó del presupuesto por ${money(totG - totB)}` : `Quedan ${money(totB - totG)} de ${money(totB)}`}{k === 0 && totG <= totB ? " para el resto del mes" : ""}</p>}
      <div className="group dh-list">{cats.length ? cats.slice(0, 7).map(([kk, v]) => { const c = S.cats?.[kk] || { name: kk }; const b = presupuestoDe(S, kk, pre), est = estadoDe(v, b);
        return <div key={kk} className={`row dh-cat ${est}`}><span className="grow"><span className="t">{c.name}{b ? <small className="dh-bud"> · {est === "pasa" ? `se pasó por ${money(v - b)}` : `${Math.round(v / b * 100)} % de ${money(b)}`}</small> : null}</span>
          <i style={{ "--w": `${b ? Math.min(100, v / b * 100) : v / catMax * 100}%` }} /></span>
          <span className="dh-pc">{catP[kk] && v > catP[kk] * 1.25 ? <em title={`En ${MESL[pm]}: ${money(catP[kk])}`}>▲ {Math.round((v / catP[kk] - 1) * 100)} %</em> : gas ? `${Math.round(v / gas * 100)} %` : ""}</span><span className="dh-amt">{money(v)}</span></div>; })
        : <div className="row"><span className="st">Todavía no hay gastos este mes.</span></div>}</div></section>

    <section className="sec"><div className="sec-h"><h2>En manos del equipo</h2><span className="dh-sum">{money(enManos)}</span></div>
      <div className="group dh-list">{equipo.length ? equipo.map(p => <div key={p.id} className="row">
        <span className="grow"><span className="t">{p.name}</span><span className="st">{p.role}</span></span>
        <span className="dh-money"><b className={p.usd < 0 ? "neg" : ""}>{money(p.usd)}</b>{p.ves !== 0 && <small>{bs(p.ves)}</small>}</span></div>)
        : <div className="row"><span className="st">Nadie del equipo tiene dinero asignado.</span></div>}</div></section>

    {al.length > 0 && <section className="sec"><div className="sec-h"><h2>Para revisar</h2></div><div className="group inset-ico">{al.map((a, i) => <AlertRow key={i} a={a} />)}</div></section>}
  </>;
}
