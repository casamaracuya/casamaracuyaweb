// Rentabilidad por estadía (spec docs/specs/rentabilidad.md): cuánto dejó cada grupo.
//   Cobrado:   los pagos de la reserva menos las devoluciones.
//   Directos:  lo que se usó del inventario con esa reserva (uso, pérdida, daño) por su costo, y los
//              gastos marcados para esa estadía (sin la parte que entró al inventario, que ya cuenta al usarse).
//   La casa:   la nómina y los gastos fijos del mes, repartidos entre las noches vendidas del mes.
import { nightsList, SOLD, season, pad } from "./util.js";
import { madreDe } from "./presupuesto.jsx";

const r2 = n => Math.round(n * 100) / 100;
const finDe = pre => `${pre}-${pad(new Date(+pre.slice(0, 4), +pre.slice(5, 7), 0).getDate())}`;
const GASTA = ["uso", "perdida", "dano"];

// Nómina y gastos fijos pagados en el mes (lo que no se marcó para una estadía).
export function costoCasaMes(S, pre) {
  return r2((S.movs || []).filter(m => m.type === "gasto" && m.date.startsWith(pre) && !m.res && (m.fijo || madreDe(S, m.cat) === "sueldos")).reduce((t, m) => t + (m.usd || 0), 0));
}
// Noches vendidas en el mes (reservas confirmadas, en casa o finalizadas).
export function nochesMes(S, pre) {
  return (S.reservas || []).filter(r => SOLD.includes(r.state)).reduce((t, r) => t + nightsList(r).filter(s => s.startsWith(pre)).length, 0);
}

export function rentaDe(S, r, cache = {}) {
  const porNoche = pre => { if (!(pre in cache)) { const n = nochesMes(S, pre); cache[pre] = n ? costoCasaMes(S, pre) / n : 0; } return cache[pre]; };
  const cobrado = r2((S.payments || []).filter(p => p.res === r.id).reduce((t, p) => t + p.amount, 0));
  const inv = S.invRes || [], item = id => (S.inv || []).find(i => i.id === id);
  const lineas = [], sinCosto = new Set();
  inv.filter(m => m.res === r.id && GASTA.includes(m.type)).forEach(m => {
    const it = item(m.item), c = m.cost ?? it?.cost ?? null, q = Math.abs(m.qty);
    if (c == null) { sinCosto.add(it?.name || "artículo"); return; }
    lineas.push({ tipo: "inventario", txt: `${it?.name || "Artículo"} · ${q.toLocaleString("es-VE")} ${it?.unit || ""}`.trim(), extra: m.type === "uso" ? "" : m.type === "perdida" ? "pérdida" : "daño", monto: r2(q * c) });
  });
  // La parte de un gasto que entró al inventario ya cuenta cuando se usa: no se suma dos veces.
  const alInventario = id => inv.filter(m => m.mov === id && m.type === "entrada").reduce((t, m) => t + Math.abs(m.qty) * (m.cost ?? item(m.item)?.cost ?? 0), 0);
  (S.movs || []).filter(m => m.type === "gasto" && m.res === r.id).forEach(m => {
    const v = r2(Math.max(0, (m.usd || 0) - alInventario(m.id)));
    if (v > 0) lineas.push({ tipo: "gasto", txt: m.concept || S.cats?.[m.cat]?.name || "Gasto", extra: "gasto", monto: v, mov: m.id });
  });
  const directos = r2(lineas.reduce((t, l) => t + l.monto, 0));
  const noches = nightsList(r);
  const casa = r2(noches.reduce((t, s) => t + porNoche(s.slice(0, 7)), 0));
  const deja = r2(cobrado - directos), despues = r2(deja - casa);
  return { r, cobrado, directos, casa, deja, despues, pct: cobrado > 0 ? Math.round(deja / cobrado * 100) : null, pctCasa: cobrado > 0 ? Math.round(despues / cobrado * 100) : null,
    noches: noches.length, porNoche: noches.length ? r2(deja / noches.length) : 0, porPersona: r.people ? r2(deja / r.people) : 0,
    lineas: lineas.sort((a, b) => b.monto - a.monto), sinCosto: [...sinCosto] };
}

// Las estadías del mes: las que terminaron ese mes, y las que están en casa si el mes es el actual.
export function rentaMes(S, y, mo, hoy) {
  const pre = `${y}-${pad(mo + 1)}`, ini = `${pre}-01`, fin = finDe(pre);
  const est = (S.reservas || []).filter(r => (r.state === "finalizada" && r.out >= ini && r.out <= fin) || (r.state === "casa" && r.in <= fin && hoy && hoy.startsWith(pre)))
    .sort((a, b) => a.in < b.in ? -1 : 1);
  const cache = {};
  const filas = est.map(r => rentaDe(S, r, cache));
  const suma = (xs, k) => r2(xs.reduce((t, x) => t + x[k], 0));
  const tot = xs => { const c = suma(xs, "cobrado"), d = suma(xs, "deja"), n = xs.reduce((t, x) => t + x.noches, 0), p = xs.reduce((t, x) => t + (x.r.people || 0), 0);
    return { n: xs.length, cobrado: c, directos: suma(xs, "directos"), casa: suma(xs, "casa"), deja: d, despues: suma(xs, "despues"), noches: n,
      pct: c > 0 ? Math.round(d / c * 100) : null, porNoche: n ? r2(d / n) : 0, porPersona: p ? r2(d / p) : 0 }; };
  const grupos = (f) => { const o = {}; filas.forEach(x => { (o[f(x)] ||= []).push(x); }); return Object.entries(o).map(([k, xs]) => ({ k, ...tot(xs) })); };
  return { pre, filas, total: tot(filas), porPlan: grupos(x => x.r.plan), porTemporada: grupos(x => season(x.r.in)) };
}
