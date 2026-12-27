// «Descargar en Excel» del Reporte del mes: el balance y todos los movimientos de un mes,
// para revisarlos, filtrarlos o pasárselos a quien lleve las cuentas.
// Hojas: Resumen · Movimientos (gastos, asignaciones, aportes, cambios…) · Ingresos (pagos de reservas) · Saldos ·
// Por pagar hoy · Flujo 90 días (la proyección desde hoy, por semana) · Rentabilidad (cada estadía del mes).
// Cuadra con el PDF: usa buildReport() para los totales.
import { libroExcel, bajarArchivo } from "./excel.js";
import { buildReport } from "./docs.jsx";
import { TIPO, cajaNombre } from "./gastos.jsx";
import { saldos } from "./hoydir.jsx";
import { abiertas, faltaDe } from "./cxp.jsx";
import { proyectar } from "./flujo-calc.js";
import { rentaMes } from "./rentabilidad-calc.js";
import { PLAN, TODAY } from "./util.js";

const pad2 = n => String(n).padStart(2, "0");
const usd = v => ({ v, f: "usd" });

export function excelMes(S, y, mo) {
  const R = buildReport(S, y, mo);
  const pre = `${y}-${pad2(mo + 1)}`;
  const persona = id => (S.team || []).find(t => t.id === id)?.name || "";
  const caja = id => (S.cajas || []).find(c => c.id === id);
  const catN = k => S.cats?.[k]?.name || k || "";
  const padre = k => S.cats?.[k]?.parent ? catN(S.cats[k].parent) : catN(k);

  // ---- Resumen ----
  const resumen = [
    [{ v: `Casa Maracuyá · Balance de ${R.mes}`, b: true }], [],
    [{ v: "Concepto", b: true }, { v: "Monto", b: true }],
    ["Ingresos (pagos de reservas)", usd(R.A.ing)],
    ["Gastos", usd(R.A.gas)],
    [{ v: "Ganancia del mes", b: true }, { v: R.A.gan, f: "usd", b: true }],
    [],
    ["Aportes de Dirección", usd(R.aportes)],
    ["Nómina pagada (neto)", usd(R.nominaMes)],
    ["Por cobrar de reservas activas", usd(R.porCobrar)],
    ["Préstamos del equipo por cobrar", usd(R.prestamos)],
    ["Ocupación", { v: R.occ / 100, f: "pct" }],
    ["Noches ocupadas", `${R.nights} de ${R.days}`],
    [],
    [{ v: "Gastos por categoría", b: true }, { v: "Monto", b: true }, { v: "% del total", b: true }, { v: "Presupuesto", b: true }, { v: "Diferencia", b: true }],
    ...R.cats.map(c => [c.name, usd(c.v), { v: c.pct / 100, f: "pct" }, c.b ? usd(c.b) : "—", c.b ? usd(c.b - c.v) : ""]),
    ...(R.cats.length ? [] : [["Sin gastos anotados este mes"]]),
    [],
    [{ v: "Últimos seis meses", b: true }, { v: "Ingresos", b: true }, { v: "Gastos", b: true }, { v: "Ganancia", b: true }],
    ...R.meses.map(m => [`${pad2(m.mo + 1)}/${m.y}`, usd(m.ing), usd(m.gas), usd(m.gan)]),
    [],
    [`Emitido el ${R.emitido}. Montos en dólares; los gastos en bolívares se pasan a $ con la tasa del día en que se anotaron.`],
  ];

  // ---- Movimientos ----
  const movs = (S.movs || []).filter(m => m.date.startsWith(pre)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at || 0) - (b.at || 0));
  const filasMov = movs.map(m => {
    const c = caja(m.from) || caja(m.to); const bsMon = c?.cur === "VES";
    return [{ v: m.date, f: "fecha" }, TIPO[m.type] || m.type, m.type === "gasto" ? padre(m.cat) : "", m.type === "gasto" && S.cats?.[m.cat]?.parent ? catN(m.cat) : (m.sub || ""),
      m.concept, cajaNombre(S, caja(m.from)), cajaNombre(S, caja(m.to)),
      { v: m.amount, f: bsMon ? "bs" : "usd" }, bsMon ? "Bs." : "$", m.rate ? { v: m.rate, f: "tasa" } : "", usd(m.usd),
      persona(m.by), m.proof ? "Sí" : "No", m.check || ""];
  });
  const totGasto = movs.filter(m => m.type === "gasto").reduce((s, m) => s + m.usd, 0);

  // ---- Ingresos ----
  const pagos = (S.payments || []).filter(p => p.date.startsWith(pre)).sort((a, b) => a.date < b.date ? -1 : 1);
  const filasPago = pagos.map(p => { const r = (S.reservas || []).find(x => x.id === p.res); const g = r && S.guests?.[r.g];
    return [{ v: p.date, f: "fecha" }, g?.name || "", r?.code || "", p.method || "", usd(p.amount),
      p.orig != null && p.currency !== "USD" ? { v: p.orig, f: "bs" } : "", p.currency === "USD" ? "$" : p.currency || "", p.rate ? { v: p.rate, f: "tasa" } : "",
      p.kind || "", persona(p.by), p.check || ""]; });

  // ---- Saldos de cuentas y cajas (hoy) ----
  const sal = saldos(S);
  const filasSal = (S.cajas || []).filter(c => c.active).map(c => [cajaNombre(S, c), c.kind === "casa" ? "Cuenta de la casa" : "Caja del equipo", c.cur === "VES" ? "Bs." : "$",
    { v: sal[c.id] || 0, f: c.cur === "VES" ? "bs" : "usd" }]);

  const hojas = [
    { name: "Resumen", cols: [44, 18, 16, 16, 16], rows: resumen, head: 0 },
    { name: "Movimientos", head: 1, cols: [12, 20, 20, 20, 34, 24, 24, 15, 8, 12, 14, 18, 12, 14],
      rows: [["Fecha", "Tipo", "Categoría", "Subcategoría", "Concepto", "Sale de", "Entra a", "Monto", "Moneda", "Tasa", "Equivale en $", "Anotado por", "Factura", "Verificación"],
        ...filasMov, ...(movs.length ? [[], ["", "", "", "", { v: "Total de gastos del mes", b: true }, "", "", "", "", "", { v: totGasto, f: "usd", b: true }]] : [["No hay movimientos este mes"]])] },
    { name: "Ingresos", head: 1, cols: [12, 26, 14, 16, 14, 16, 8, 12, 12, 18, 14],
      rows: [["Fecha", "Huésped", "Reserva", "Método", "Monto en $", "Monto en Bs.", "Moneda", "Tasa", "Tipo", "Registrado por", "Verificación"],
        ...filasPago, ...(pagos.length ? [[], ["", "", "", { v: "Total del mes", b: true }, { v: R.A.ing, f: "usd", b: true }]] : [["No hay pagos este mes"]])] },
    { name: "Saldos hoy", head: 1, cols: [30, 20, 8, 16], rows: [["Cuenta o caja", "Tipo", "Moneda", "Saldo"], ...filasSal] },
    ...(S.cxp ? [{ name: "Por pagar hoy", head: 1, cols: [26, 14, 12, 12, 8, 14, 14, 22, 12],
      rows: [["Proveedor", "N.º factura", "Fecha", "Vence", "Moneda", "Monto", "Falta", "Concepto", "Estado"],
        ...abiertas(S).map(c => [(S.provs || []).find(p => p.id === c.prov)?.name || "", c.num, { v: c.date, f: "fecha" }, { v: c.due, f: "fecha" }, c.cur === "VES" ? "Bs." : "$",
          { v: c.amount, f: c.cur === "VES" ? "bs" : "usd" }, { v: faltaDe(S, c), f: c.cur === "VES" ? "bs" : "usd" }, c.concept, c.state === "abonada" ? "Abonada" : c.due < R.emitido ? "Vencida" : "Pendiente"]),
        ...(abiertas(S).length ? [] : [["No hay facturas por pagar"]])] }] : []),
    ...(S.colchon !== undefined ? [flujoHoja(S)] : []),
    rentaHoja(S, y, mo),
  ];
  return { blob: libroExcel(hojas), nombre: `Casa Maracuya - Balance ${pad2(mo + 1)}-${y}.xlsx`, filas: movs.length + pagos.length };
}

export async function descargarExcelMes(S, y, mo) {
  const { blob, nombre } = excelMes(S, y, mo);
  await bajarArchivo(blob, nombre);
}

// La proyección de los próximos 90 días desde hoy, por semana (es un estimado, no un saldo real).
function flujoHoja(S) {
  const P = proyectar(S, { dias: 90, colchon: S.colchon });
  return { name: "Flujo 90 días", head: 1, cols: [12, 12, 14, 14, 14, 44],
    rows: [["Desde", "Hasta", "Entra", "Sale", "Saldo al cierre", "Lo principal de la semana"],
      [{ v: P.serie[0].fecha, f: "fecha" }, "", "", "", { v: P.inicio, f: "usd" }, "Saldo de hoy"],
      ...P.semanas.map(w => [{ v: w.desde, f: "fecha" }, { v: w.hasta, f: "fecha" }, usd(w.entra), usd(w.sale), usd(w.saldo),
        w.det.slice(0, 3).map(e => `${e.txt} ${e.monto < 0 ? "−" : "+"}$${Math.round(Math.abs(e.monto)).toLocaleString("es-VE")}`).join(" · ")]),
      [], [P.colchon ? `Colchón mínimo: $${P.colchon.toLocaleString("es-VE")}` : "Sin colchón mínimo"],
      [P.bajo ? `Aviso: el ${P.bajo.fecha} el saldo quedaría en $${Math.round(P.bajo.saldo).toLocaleString("es-VE")}` : "El saldo no baja del colchón en estos 90 días"],
      ["Estimado con los saldos por cobrar, la nómina, los gastos fijos, las facturas y el presupuesto. No es un saldo real."]] };
}

// Cuánto dejó cada estadía que terminó en el mes.
function rentaHoja(S, y, mo) {
  const M = rentaMes(S, y, mo, TODAY), T = M.total;
  const pc = p => p == null ? "" : { v: p / 100, f: "pct" };
  return { name: "Rentabilidad", head: 1, cols: [24, 12, 12, 10, 8, 14, 14, 14, 10, 14, 14],
    rows: [["Huésped", "Llegada", "Salida", "Plan", "Noches", "Cobrado", "Costos directos", "Dejó", "%", "Costos de la casa", "Después de la casa"],
      ...M.filas.map(x => [(S.guests?.[x.r.g]?.name || x.r.code || ""), { v: x.r.in, f: "fecha" }, { v: x.r.out, f: "fecha" }, PLAN[x.r.plan]?.short || x.r.plan, x.noches,
        usd(x.cobrado), usd(x.directos), usd(x.deja), pc(x.pct), usd(x.casa), usd(x.despues)]),
      ...(M.filas.length ? [[], [{ v: "Total del mes", b: true }, "", "", "", T.noches, { v: T.cobrado, f: "usd", b: true }, { v: T.directos, f: "usd", b: true }, { v: T.deja, f: "usd", b: true }, pc(T.pct), { v: T.casa, f: "usd", b: true }, { v: T.despues, f: "usd", b: true }]]
        : [["No hay estadías que terminen este mes"]]),
      [], ["Costos directos: lo usado del inventario con la reserva y los gastos marcados para ella. Costos de la casa: nómina y gastos fijos del mes, repartidos entre las noches vendidas."]] };
}
