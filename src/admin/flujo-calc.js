// Flujo de caja (spec docs/specs/flujo-caja.md): cuánto dinero habría cada día de los próximos
// 30, 60 o 90 días si todo sale como está previsto. Todo en dólares; es un estimado.
//   Hoy:   el saldo de las cuentas de la casa y las cajas del equipo (lo que está en Bs., a la tasa del día).
//   Entra: los saldos que faltan cobrar de las reservas confirmadas, 7 días antes de la llegada.
//   Sale:  la nómina en cada fecha de pago, los gastos fijos en su día, las facturas en su vencimiento
//          y los gastos del día a día: lo que queda del presupuesto de cada categoría, repartido en el mes.
import { TODAY, addDays, pad, SOLICITUD, pasada } from "./util.js";
import { saldos } from "./hoydir.jsx";
import { periodos, sueldoPeriodo, estadoFijo } from "./nomina.jsx";
import { abiertas, faltaDe } from "./cxp.jsx";
import { madres, madreDe, presupuestoDe, gastadoPorMadre } from "./presupuesto.jsx";

export const SALDO_ANTES_D = 7; // el saldo de una reserva vence 7 días antes de la llegada
const r2 = n => Math.round(n * 100) / 100;
const finMes = pre => new Date(+pre.slice(0, 4), +pre.slice(5, 7), 0).getDate();
const sigMes = pre => { const y = +pre.slice(0, 4), m = +pre.slice(5, 7); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };
const nombreDe = (S, r) => (S.guests?.[r.g]?.name || "").trim() || r.code || "reserva";
const primero = s => (s || "").trim().split(/\s+/)[0];

// Lo que propone el panel como colchón: un mes de nómina y gastos fijos, redondeado hacia arriba a $100.
export function colchonSugerido(S) {
  const t = S.tasa?.usd || null;
  const nom = (S.nom?.people || []).filter(p => p.active).reduce((s, p) => s + (p.salary || 0), 0);
  const fij = (S.fijos || []).reduce((s, f) => s + (f.approx ? (f.cur === "VES" ? (t ? f.approx / t : 0) : f.approx) : 0), 0);
  const v = nom + fij;
  return v > 0 ? Math.ceil(v / 100) * 100 : null;
}

// dias: 30, 60 o 90. posibles: sumar las solicitudes (sin pago) como posibles. colchon: monto o null.
export function proyectar(S, { dias = 90, posibles = false, colchon = null } = {}) {
  const hasta = addDays(TODAY, dias);
  const tasa = S.tasa?.usd || null;
  let sinTasa = false;
  const usd = (monto, cur) => { if (cur !== "VES") return monto; if (!tasa) { if (monto) sinTasa = true; return 0; } return monto / tasa; };
  const cuando = f => f < TODAY ? TODAY : f;
  const ev = [];
  const push = (fecha, monto, tipo, txt, extra = {}) => { const f = cuando(fecha); if (f > hasta || !(Math.abs(monto) >= 0.005)) return; ev.push({ fecha: f, monto: extra.estimado ? monto : r2(monto), tipo, txt, ...extra }); }; // el día a día se redondea al final, por semana

  // Hoy: todas las cajas y cuentas.
  const sal = saldos(S);
  const inicio = r2((S.cajas || []).reduce((s, c) => s + usd(sal[c.id] || 0, c.cur), 0));

  // Entra: saldos de reservas confirmadas o en casa.
  (S.reservas || []).forEach(r => {
    const falta = (r.total || 0) - (r.paid || 0);
    if (!(r.total > 0) || falta <= 0.005) return;
    if (["confirmada", "casa"].includes(r.state)) push(addDays(r.in, -SALDO_ANTES_D), falta, "cobro", `Saldo de ${nombreDe(S, r)}`, { res: r.id });
    else if (posibles && SOLICITUD.includes(r.state) && !pasada(r) && r.in >= TODAY) push(addDays(r.in, -SALDO_ANTES_D), falta, "posible", `Solicitud de ${nombreDe(S, r)}`, { res: r.id });
  });

  // Sale: nómina (los períodos sin pagar; los ya vencidos, hoy).
  (S.nom?.people || []).filter(p => p.active).forEach(p => {
    const hechos = new Set((S.nom.pays || []).filter(x => x.person === p.id).map(x => x.from));
    periodos(p, hasta).forEach(x => { if (!hechos.has(x.from)) push(x.to, -sueldoPeriodo(p), "nomina", `Nómina de ${primero(p.name)}`, { cat: "sueldos" }); });
  });

  // Sale: gastos fijos, cada mes en su día (los que no tienen monto aproximado no se pueden estimar).
  const sinMonto = [];
  (S.fijos || []).forEach(f => {
    if (!f.approx) { sinMonto.push(f.name); return; }
    const pagadoEsteMes = !!estadoFijo(S, f).pago;
    for (let pre = TODAY.slice(0, 7); `${pre}-01` <= hasta; pre = sigMes(pre)) {
      if (pre === TODAY.slice(0, 7) && pagadoEsteMes) continue;
      push(`${pre}-${pad(Math.min(f.day || 1, finMes(pre)))}`, -usd(f.approx, f.cur), "fijo", f.name, { cat: f.cat, fijo: f.id });
    }
  });

  // Sale: facturas por pagar, en su vencimiento (lo que falta de cada una).
  abiertas(S).forEach(c => push(c.due, -usd(faltaDe(S, c), c.cur), "factura", `Factura de ${(S.provs || []).find(p => p.id === c.prov)?.name || "proveedor"}`, { cat: c.cat, cxp: c.id }));

  // Sale: gastos del día a día. Lo que queda del presupuesto de cada categoría en el mes, después de lo
  // ya gastado y de lo que ya se cuenta arriba (nómina, fijos y facturas de esa categoría), repartido por día.
  const sinPresupuesto = [];
  const reservado = {}; // `${mes}|${madre}` → lo ya contado arriba
  ev.forEach(e => { if (e.cat) { const k = `${e.fecha.slice(0, 7)}|${madreDe(S, e.cat)}`; reservado[k] = (reservado[k] || 0) - e.monto; } });
  madres(S).forEach(([cat, c]) => {
    let alguno = false;
    for (let pre = TODAY.slice(0, 7); `${pre}-01` <= hasta; pre = sigMes(pre)) {
      const b = presupuestoDe(S, cat, pre); if (b == null) continue; alguno = true;
      const esEste = pre === TODAY.slice(0, 7);
      const resto = b - (esEste ? (gastadoPorMadre(S, pre)[cat] || 0) : 0) - (reservado[`${pre}|${cat}`] || 0);
      if (resto <= 0) continue;
      const desde = esEste ? TODAY : `${pre}-01`, ndias = finMes(pre) - +desde.slice(8) + 1, porDia = resto / ndias;
      for (let d = desde; d.startsWith(pre) && d <= hasta; d = addDays(d, 1)) push(d, -porDia, "gasto", c.name, { cat, estimado: true });
    }
    if (!alguno && cat !== "sueldos") sinPresupuesto.push(c.name);
  });

  ev.sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : b.monto - a.monto);

  // Día por día: el saldo al cierre de cada día.
  const serie = []; let s = inicio, i = 0;
  for (let d = TODAY; d <= hasta; d = addDays(d, 1)) { while (i < ev.length && ev[i].fecha === d) s += ev[i++].monto; serie.push({ fecha: d, saldo: r2(s) }); }

  // Por semana (lunes a domingo; la primera empieza hoy).
  const semanas = [];
  for (let d = TODAY; d <= hasta;) {
    const dow = new Date(d + "T12:00").getDay(), fin0 = addDays(d, (7 - dow) % 7), fin = fin0 > hasta ? hasta : fin0;
    const es = ev.filter(e => e.fecha >= d && e.fecha <= fin);
    const entra = r2(es.filter(e => e.monto > 0).reduce((t, e) => t + e.monto, 0)), sale = r2(-es.filter(e => e.monto < 0).reduce((t, e) => t + e.monto, 0));
    // El detalle junta los gastos del día a día de cada categoría en una sola línea.
    const det = [], est = {};
    es.forEach(e => { if (e.estimado) { (est[e.cat] ||= { ...e, monto: 0, fecha: d }).monto += e.monto; } else det.push(e); });
    Object.values(est).forEach(e => det.push({ ...e, monto: r2(e.monto), txt: `${e.txt} (día a día)` }));
    semanas.push({ desde: d, hasta: fin, entra, sale, saldo: serie.find(x => x.fecha === fin).saldo, det: det.sort((a, b) => Math.abs(b.monto) - Math.abs(a.monto)) });
    d = addDays(fin, 1);
  }

  const umbral = colchon > 0 ? colchon : 0;
  const bajo = serie.find(x => x.saldo < umbral) || null;
  const min = serie.reduce((m, x) => x.saldo < m.saldo ? x : m, serie[0]);
  const en = n => serie[Math.min(n, serie.length - 1)].saldo;
  return { inicio, hasta, eventos: ev, serie, semanas, umbral, colchon: colchon > 0 ? colchon : null, bajo, min, en, sinPresupuesto, sinMonto, sinTasa };
}
