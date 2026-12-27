// «Descargar en Excel» del inventario: una hoja de resumen y una por área, con todo lo que se tiene.
// Cada quien baja solo las áreas que lleva.
import { libroExcel, bajarArchivo } from "./excel.js";
import { AREAS_INV, enOrden } from "./inventario.jsx";
import { TODAY } from "./util.js";

const usd = v => v == null ? "" : { v, f: "usd" };
const estado = i => i.kind === "consumible" ? (i.min != null && i.qty <= i.min ? "Por acabarse" : "") : (i.ideal && i.qty < i.ideal ? `Faltan ${i.ideal - i.qty}` : "");

export function excelInventario(S, areas) {
  const de = a => enOrden((S.inv || []).filter(i => i.area === a));
  const valor = i => i.cost != null ? Math.round(i.qty * i.cost * 100) / 100 : null;
  const conItems = areas.filter(a => de(a).length);
  const tot = conItems.map(a => { const xs = de(a); return { a, n: xs.length, bajos: xs.filter(i => estado(i) === "Por acabarse").length, sin: xs.filter(i => i.cost == null).length, v: xs.reduce((s, i) => s + (valor(i) || 0), 0) }; });
  const hojas = [
    { name: "Resumen", head: 1, cols: [26, 12, 14, 16, 16],
      rows: [["Inventario", "Artículos", "Por acabarse", "Sin costo", "Valor"],
        ...tot.map(t => [AREAS_INV[t.a], t.n, t.bajos, t.sin, usd(Math.round(t.v * 100) / 100)]),
        [], [{ v: "Total", b: true }, tot.reduce((s, t) => s + t.n, 0), tot.reduce((s, t) => s + t.bajos, 0), tot.reduce((s, t) => s + t.sin, 0), { v: Math.round(tot.reduce((s, t) => s + t.v, 0) * 100) / 100, f: "usd", b: true }],
        [], [`Al ${TODAY.split("-").reverse().join("/")}. Valor = cantidad × costo por unidad (promedio). Lo que no tiene costo no suma.`]] },
    ...conItems.map(a => ({ name: AREAS_INV[a].slice(0, 31), head: 1, cols: [28, 16, 12, 10, 12, 12, 12, 14, 14, 16],
      rows: [["Artículo", "Ubicación", "Tipo", "Cantidad", "Unidad", "Mínimo", "Deberían ser", "Costo por unidad", "Valor", "Estado"],
        ...de(a).map(i => [i.name, i.place || "", i.kind === "equipo" ? "Se cuenta" : "Se gasta", i.qty, i.unit, i.min ?? "", i.ideal ?? "", usd(i.cost), usd(valor(i)), estado(i)]),
        [], ["", "", "", "", "", "", "", { v: "Total", b: true }, { v: Math.round(de(a).reduce((s, i) => s + (valor(i) || 0), 0) * 100) / 100, f: "usd", b: true }, ""]] }))
  ];
  if (!conItems.length) hojas[0].rows.push(["Todavía no hay artículos en el inventario."]);
  return { blob: libroExcel(hojas), nombre: `Casa Maracuya - Inventario ${TODAY.split("-").reverse().join("-")}.xlsx` };
}

export async function descargarInventario(S, areas) {
  const { blob, nombre } = excelInventario(S, areas);
  await bajarArchivo(blob, nombre);
}
