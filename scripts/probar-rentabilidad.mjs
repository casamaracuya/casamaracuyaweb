// Pruebas del cálculo de la rentabilidad por estadía (src/admin/rentabilidad-calc.js).
// Uso: node scripts/probar-rentabilidad.mjs  → «PRUEBAS rentabilidad: N pruebas, 0 fallas».
import { build } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const out = join(mkdtempSync(join(tmpdir(), "renta-")), "renta.mjs");
await build({ entryPoints: ["src/admin/rentabilidad-calc.js"], bundle: true, platform: "node", format: "esm", jsx: "automatic", loader: { ".js": "jsx" },
  define: { "import.meta.env": JSON.stringify({ VITE_SUPABASE_URL: "https://x.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "x" }) }, outfile: out, logLevel: "warning" });
const { rentaDe, rentaMes, costoCasaMes, nochesMes } = await import(pathToFileURL(out).href);

let n = 0, fallas = 0;
const probar = (nombre, cond, detalle = "") => { n++; if (!cond) { fallas++; console.log(`FALLA · ${nombre}${detalle !== "" ? ` → ${detalle}` : ""}`); } else console.log(`OK    · ${nombre}`); };
const cerca = (a, b) => Math.abs(a - b) < 0.01;

// ---------- Datos de prueba (mayo de 2099) ----------
const base = () => ({
  reservas: [
    { id: "r1", g: "g1", plan: "plena", people: 6, in: "2099-05-08", out: "2099-05-11", state: "finalizada", total: 2760, paid: 2760 },
    { id: "r2", g: "g2", plan: "esencial", people: 4, in: "2099-05-20", out: "2099-05-23", state: "finalizada", total: 1500, paid: 1500 },
    { id: "r3", g: "g3", plan: "plena", people: 2, in: "2099-05-26", out: "2099-05-28", state: "cancelada", total: 900, paid: 300 },
  ],
  payments: [{ res: "r1", amount: 2000 }, { res: "r1", amount: 760 }, { res: "r2", amount: 1500 }, { res: "r3", amount: 300 }],
  inv: [{ id: "i1", name: "Pescado", unit: "kg", cost: 12 }, { id: "i2", name: "Queso", unit: "kg", cost: 16 }, { id: "i3", name: "Limones", unit: "unidad", cost: null }, { id: "i4", name: "Harina", unit: "kg", cost: 4 }],
  invRes: [
    { id: "v1", item: "i1", type: "uso", qty: -2, cost: null, res: "r1" },     // 2 kg × $12 = $24
    { id: "v2", item: "i2", type: "perdida", qty: -1, cost: null, res: "r1" }, // 1 kg × $16 = $16
    { id: "v3", item: "i3", type: "uso", qty: -8, cost: null, res: "r1" },     // sin costo: no suma
    { id: "v4", item: "i4", type: "entrada", qty: 5, cost: 4, mov: "m2" },     // $20 del gasto m2 entró al inventario
    { id: "v5", item: "i1", type: "uso", qty: -1, cost: 10, res: "r2" },       // costo del movimiento: $10
  ],
  cats: { comida: { name: "Comida" }, sueldos: { name: "Sueldos" }, servicios: { name: "Servicios" } },
  movs: [
    { id: "m1", type: "gasto", date: "2099-05-08", usd: 180, cat: "comida", concept: "Mercado del grupo", res: "r1" },
    { id: "m2", type: "gasto", date: "2099-05-20", usd: 100, cat: "comida", concept: "Harina y más", res: "r2" },
    { id: "m3", type: "gasto", date: "2099-05-31", usd: 600, cat: "sueldos", concept: "Nómina" },
    { id: "m4", type: "gasto", date: "2099-05-05", usd: 300, cat: "servicios", concept: "Internet", fijo: "f1" },
    { id: "m5", type: "gasto", date: "2099-05-06", usd: 999, cat: "servicios", concept: "Reparación" },    // ni nómina ni fijo: no es «de la casa»
    { id: "m6", type: "inyeccion", date: "2099-05-06", usd: 5000 },
  ],
});

let S = base();
let A = rentaDe(S, S.reservas[0]);
probar("Cobrado: $2.000 + $760 = $2.760", cerca(A.cobrado, 2760), A.cobrado);
probar("Inventario: pescado $24 + queso perdido $16", A.lineas.filter(l => l.tipo === "inventario").reduce((t, l) => t + l.monto, 0) === 40);
probar("Costos directos: $40 + gasto marcado $180 = $220", cerca(A.directos, 220), A.directos);
probar("Dejó $2.540, el 92 %", cerca(A.deja, 2540) && A.pct === 92, `${A.deja} ${A.pct}`);
probar("Un artículo sin costo no suma y se avisa", A.sinCosto.includes("Limones") && !A.lineas.some(l => l.txt.startsWith("Limones")));
probar("La pérdida se marca como tal", A.lineas.find(l => l.txt.startsWith("Queso"))?.extra === "pérdida");
probar("Por noche (3) y por persona (6)", cerca(A.porNoche, 846.67) && cerca(A.porPersona, 423.33), `${A.porNoche} ${A.porPersona}`);

const B = rentaDe(S, S.reservas[1]);
probar("Costo del movimiento de inventario manda sobre el del artículo ($10)", B.lineas.some(l => l.tipo === "inventario" && l.monto === 10));
probar("Gasto que entró al inventario: solo cuenta la parte que no ($100 − $20 = $80)", B.lineas.some(l => l.tipo === "gasto" && l.monto === 80) && cerca(B.directos, 90), B.directos);

// Costos de la casa: $600 de nómina + $300 de fijos = $900; 6 noches vendidas en mayo → $150 por noche.
probar("Costos de la casa del mes: solo nómina y fijos ($900)", costoCasaMes(S, "2099-05") === 900, costoCasaMes(S, "2099-05"));
probar("Noches vendidas: 3 + 3 (la cancelada no cuenta)", nochesMes(S, "2099-05") === 6);
probar("Cada estadía carga $150 por noche: $450", cerca(A.casa, 450) && cerca(A.despues, 2090), `${A.casa} ${A.despues}`);

S.payments.push({ res: "r1", amount: -100 });
A = rentaDe(S, S.reservas[0]);
probar("Una devolución resta de lo cobrado", cerca(A.cobrado, 2660) && cerca(A.deja, 2440));

// ---------- El mes ----------
S = base();
const M = rentaMes(S, 2099, 4, "2026-12-27");
probar("El mes trae las 2 estadías finalizadas (no la cancelada)", M.filas.length === 2 && M.filas.every(f => f.r.state === "finalizada"));
probar("Los totales cuadran con la suma de las estadías", cerca(M.total.cobrado, 4260) && cerca(M.total.deja, M.filas.reduce((t, f) => t + f.deja, 0)) && cerca(M.total.casa, 900), JSON.stringify(M.total));
probar("Promedio por noche del mes", cerca(M.total.porNoche, M.total.deja / 6));
probar("Por plan: una Plena y una Esencial", M.porPlan.length === 2 && M.porPlan.find(p => p.k === "plena")?.n === 1);
S.reservas.push({ id: "r4", g: "g1", plan: "plena", people: 4, in: "2099-05-29", out: "2099-06-02", state: "casa", total: 1000, paid: 500 });
probar("Una estadía en casa entra en el mes actual", rentaMes(S, 2099, 4, "2099-05-30").filas.some(f => f.r.id === "r4"));
probar("…pero no en un mes pasado", !rentaMes(S, 2099, 4, "2099-07-01").filas.some(f => f.r.id === "r4"));
const sinDatos = rentaDe({ ...base(), payments: [] }, base().reservas[0]);
probar("Sin pagos: no hay porcentaje (no divide entre cero)", sinDatos.pct === null);

console.log(`PRUEBAS rentabilidad: ${n} pruebas, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
