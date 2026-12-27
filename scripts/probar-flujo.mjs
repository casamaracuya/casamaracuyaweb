// Pruebas del cálculo del flujo de caja (src/admin/flujo-calc.js).
// Uso: node scripts/probar-flujo.mjs  → «PRUEBAS flujo: N pruebas, 0 fallas» (sale con error si alguna falla).
import { build } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const out = join(mkdtempSync(join(tmpdir(), "flujo-")), "flujo.mjs");
await build({ entryPoints: ["src/admin/flujo-calc.js"], bundle: true, platform: "node", format: "esm", jsx: "automatic", loader: { ".js": "jsx" },
  define: { "import.meta.env": JSON.stringify({ VITE_SUPABASE_URL: "https://x.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "x" }) }, outfile: out, logLevel: "warning" });
const { proyectar, colchonSugerido } = await import(pathToFileURL(out).href);

const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const T0 = new Date(); T0.setHours(0, 0, 0, 0);
const HOY = iso(T0);
const dia = n => { const d = new Date(T0); d.setDate(d.getDate() + n); return iso(d); };
const mes = k => { const d = new Date(T0.getFullYear(), T0.getMonth() + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const finDe = pre => `${pre}-${pad(new Date(+pre.slice(0, 4), +pre.slice(5, 7), 0).getDate())}`;
const r2 = n => Math.round(n * 100) / 100;

let n = 0, fallas = 0;
const probar = (nombre, cond, detalle = "") => { n++; if (!cond) { fallas++; console.log(`FALLA · ${nombre}${detalle ? ` → ${detalle}` : ""}`); } else console.log(`OK    · ${nombre}`); };
const cerca = (a, b) => Math.abs(a - b) < 0.05;

// ---------- Datos de prueba ----------
const base = () => ({
  tasa: { usd: 36.5 },
  cajas: [{ id: "zelle", cur: "USD", kind: "casa", method: "Zelle" }, { id: "bs", cur: "VES", kind: "casa", method: "Pago móvil" }],
  payments: [],
  movs: [
    { id: "m1", type: "inyeccion", to: "zelle", amount: 5000, date: dia(-40) },
    { id: "m2", type: "inyeccion", to: "bs", amount: 3650, date: dia(-40) },          // 3.650 Bs. = $100
  ],
  guests: { g1: { name: "Ana Pérez" }, g2: { name: "Luis Gómez" }, g3: { name: "Marta Ruiz" }, g4: { name: "Pedro Díaz" } },
  reservas: [
    { id: "r1", g: "g1", state: "confirmada", in: dia(17), out: dia(20), total: 1000, paid: 240 },  // saldo $760 el día 10
    { id: "r2", g: "g2", state: "confirmada", in: dia(3), out: dia(5), total: 500, paid: 100 },     // vence ya: hoy
    { id: "r3", g: "g3", state: "cancelada", in: dia(12), out: dia(14), total: 800, paid: 100 },    // cancelada: no cuenta
    { id: "r4", g: "g4", state: "nueva", in: dia(30), out: dia(33), total: 600, paid: 0 },          // solicitud: solo si se pide
  ],
  cats: { comida: { name: "Comida" }, sueldos: { name: "Sueldos" }, servicios: { name: "Servicios" }, otros: { name: "Otros" }, pescado: { name: "Pescado", parent: "comida" } },
  budget: { comida: { all: 900, m: {} }, sueldos: { all: 1000, m: {} } },
  provs: [{ id: "p1", name: "Gas Falcón" }, { id: "p2", name: "Pescadería" }],
  cxp: [
    { id: "c1", prov: "p1", due: dia(20), cur: "USD", amount: 85, cat: "servicios", state: "pendiente" },
    { id: "c2", prov: "p1", due: dia(25), cur: "VES", amount: 365, cat: "servicios", state: "pendiente" },  // 365 Bs. = $10
    { id: "c3", prov: "p2", due: dia(-2), cur: "USD", amount: 100, cat: "pescado", state: "abonada" },       // vencida, faltan $60
    { id: "c4", prov: "p2", due: dia(8), cur: "USD", amount: 50, cat: "comida", state: "pagada" },
  ],
  nom: { people: [{ id: "e1", name: "Robert Silva", salary: 300, freq: "mensual", since: `${mes(0)}-01`, active: true },
                  { id: "e2", name: "Inactivo", salary: 999, freq: "mensual", since: `${mes(0)}-01`, active: false }], pays: [], loans: [] },
  fijos: [{ id: "f1", name: "Internet", cat: "servicios", approx: 50, cur: "USD", day: 5 }, { id: "f2", name: "Luz", cat: "servicios", approx: null, cur: "VES", day: 10 }],
});
// El abono de la factura c3 ($40) y lo ya gastado este mes en Comida ($300).
const conGastos = S => { S.movs.push({ id: "m3", type: "gasto", from: "zelle", amount: 40, usd: 40, cat: "pescado", cxp: "c3", cxpAmt: 40, date: HOY },
  { id: "m4", type: "gasto", from: "zelle", amount: 260, usd: 260, cat: "comida", date: HOY }); return S; };

// ---------- Hoy ----------
let S = conGastos(base());
let P = proyectar(S, { dias: 90 });
probar("Saldo de hoy: $5.000 + 3.650 Bs. a 36,5 − $300 gastados = $4.800", cerca(P.inicio, 4800), P.inicio);
probar("La serie tiene un punto por día (hoy y 90 más)", P.serie.length === 91 && P.serie[0].fecha === HOY, P.serie.length);

// ---------- Entra ----------
const ev = (tipo, f = () => true) => P.eventos.filter(e => e.tipo === tipo && f(e));
probar("Saldo de Ana: $760 el día 10 (7 días antes de llegar)", ev("cobro", e => e.res === "r1").length === 1 && ev("cobro", e => e.res === "r1")[0].fecha === dia(10) && cerca(ev("cobro", e => e.res === "r1")[0].monto, 760));
probar("Saldo que ya venció (llega en 3 días): se cuenta hoy", ev("cobro", e => e.res === "r2")[0]?.fecha === HOY && cerca(ev("cobro", e => e.res === "r2")[0].monto, 400));
probar("Una reserva cancelada no entra", !P.eventos.some(e => e.res === "r3"));
probar("Las solicitudes no entran si no se pide", !P.eventos.some(e => e.res === "r4"));
const P2 = proyectar(S, { dias: 90, posibles: true });
probar("…con el interruptor, la solicitud entra como posible el día 23", P2.eventos.some(e => e.res === "r4" && e.tipo === "posible" && e.fecha === dia(23) && cerca(e.monto, 600)));
probar("…y el saldo final sube $600", cerca(P2.serie.at(-1).saldo - P.serie.at(-1).saldo, 600));

// ---------- Sale ----------
probar("Factura de Gas Falcón: −$85 el día 20", ev("factura", e => e.cxp === "c1")[0]?.fecha === dia(20) && cerca(ev("factura", e => e.cxp === "c1")[0].monto, -85));
probar("Factura en Bs. pasa a dólares: 365 Bs. = −$10", cerca(ev("factura", e => e.cxp === "c2")[0]?.monto, -10));
probar("Factura vencida con abono: lo que falta ($60), hoy", ev("factura", e => e.cxp === "c3")[0]?.fecha === HOY && cerca(ev("factura", e => e.cxp === "c3")[0].monto, -60));
probar("Factura pagada: no sale", !P.eventos.some(e => e.cxp === "c4"));
const nomina = ev("nomina");
probar("Nómina de Robert: −$300 al cierre de cada mes", nomina.length >= 3 && nomina.every(e => cerca(e.monto, -300)) && nomina[0].fecha === finDe(mes(0)), nomina.map(e => e.fecha).join(","));
probar("Quien no está activo no cobra", !P.eventos.some(e => e.txt.includes("Inactivo")));
S.nom.pays.push({ person: "e1", from: `${mes(0)}-01` });
P = proyectar(S, { dias: 90 });
probar("Un período ya pagado no vuelve a salir", ev("nomina").length === nomina.length - 1 && ev("nomina")[0].fecha === finDe(mes(1)));
const internet = ev("fijo", e => e.fijo === "f1");
probar("Internet: −$50 cada mes el día 5 (si ya pasó este mes, hoy)", internet.length >= 3 && internet.every(e => cerca(e.monto, -50)) && internet[0].fecha === (`${mes(0)}-05` < HOY ? HOY : `${mes(0)}-05`) && internet[1].fecha === `${mes(1)}-05`);
S.movs.push({ id: "m5", type: "gasto", from: "zelle", amount: 50, usd: 50, cat: "servicios", fijo: "f1", mesFijo: mes(0), date: HOY });
P = proyectar(S, { dias: 90 });
probar("Pagado este mes: Internet empieza el mes que viene", ev("fijo", e => e.fijo === "f1")[0]?.fecha === `${mes(1)}-05`);
probar("Un fijo sin monto aproximado no se estima y se avisa", !P.eventos.some(e => e.fijo === "f2") && P.sinMonto.includes("Luz"));

// ---------- Día a día (presupuesto), sin contar dos veces ----------
const sumaMes = (tipo, pre, cat) => -P.eventos.filter(e => e.tipo === tipo && e.fecha.startsWith(pre) && (!cat || e.cat === cat)).reduce((t, e) => t + e.monto, 0);
const reservadoComida = pre => -P.eventos.filter(e => e.fecha.startsWith(pre) && !e.estimado && e.cat && (e.cat === "comida" || e.cat === "pescado")).reduce((t, e) => t + e.monto, 0);
probar("Comida este mes: $900 − $300 gastados − facturas de Comida = lo que se reparte", cerca(sumaMes("gasto", mes(0), "comida") + reservadoComida(mes(0)), 600), `${r2(sumaMes("gasto", mes(0), "comida"))} + ${reservadoComida(mes(0))}`);
probar("Comida el mes que viene: los $900 completos, repartidos por día", cerca(sumaMes("gasto", mes(1), "comida"), 900 - reservadoComida(mes(1))) && P.eventos.filter(e => e.estimado && e.cat === "comida" && e.fecha.startsWith(mes(1))).length === +finDe(mes(1)).slice(8));
probar("Sueldos: el presupuesto de $1.000 menos la nómina de $300 = $700 (no se cuenta dos veces)", cerca(sumaMes("gasto", mes(1), "sueldos"), 700), r2(sumaMes("gasto", mes(1), "sueldos")));
probar("Categorías sin presupuesto: no se estiman y se avisa", P.sinPresupuesto.includes("Servicios") && P.sinPresupuesto.includes("Otros") && !P.sinPresupuesto.includes("Comida") && !P.eventos.some(e => e.estimado && e.cat === "otros"));
S.movs.push({ id: "m6", type: "gasto", from: "zelle", amount: 2000, usd: 2000, cat: "comida", date: HOY });
P = proyectar(S, { dias: 90 });
probar("Si ya se pasó del presupuesto este mes, no se estima más (no resta negativo)", sumaMes("gasto", mes(0), "comida") === 0);

// ---------- Cuadre ----------
let cuadra = true, prev = P.inicio;
P.semanas.forEach(w => { if (!cerca(prev + w.entra - w.sale, w.saldo)) cuadra = false; prev = w.saldo; });
probar("Cada semana: saldo anterior + entra − sale = saldo al cierre", cuadra);
probar("Las semanas cubren del primer al último día sin huecos", P.semanas[0].desde === HOY && P.semanas.at(-1).hasta === dia(90) && P.semanas.every((w, i) => i === 0 || w.desde === dia(Math.round((new Date(w.desde) - new Date(HOY)) / 864e5))));
probar("Las semanas van de lunes a domingo", P.semanas.slice(0, -1).every(w => new Date(w.hasta + "T12:00").getDay() === 0) && P.semanas.slice(1).every(w => new Date(w.desde + "T12:00").getDay() === 1));
probar("El detalle junta el día a día por categoría en una línea por semana", P.semanas.every(w => new Set(w.det.filter(e => e.estimado).map(e => e.cat)).size === w.det.filter(e => e.estimado).length));
probar("La suma del detalle es lo que entra y sale", P.semanas.every(w => cerca(w.det.reduce((t, e) => t + e.monto, 0), w.entra - w.sale)));
probar("Lo de 30 días es el saldo del día 30", P.en(30) === P.serie[30].saldo);

// ---------- Colchón ----------
probar("Sin colchón y sin bajar de cero: no hay aviso", proyectar(base(), { dias: 30 }).bajo === null);
probar("Colchón más alto que el saldo: avisa desde hoy", proyectar(base(), { dias: 30, colchon: 100000 }).bajo?.fecha === HOY);
S = base(); S.cxp.push({ id: "c9", prov: "p1", due: dia(15), cur: "USD", amount: 9000, cat: "otros", state: "pendiente" });
P = proyectar(S, { dias: 30 });
probar("Una factura grande el día 15 lo deja negativo: avisa ese día", P.bajo?.fecha === dia(15) && P.bajo.saldo < 0, P.bajo?.fecha);
probar("Colchón de $2.000 y factura grande: avisa el día 15", proyectar(S, { dias: 30, colchon: 2000 }).bajo?.fecha === dia(15));
probar("El colchón sugerido es un mes de nómina y fijos: $300 + $50 → $400", colchonSugerido(base()) === 400, colchonSugerido(base()));
S = base(); S.tasa = null;
P = proyectar(S, { dias: 30 });
probar("Sin tasa del día, lo que está en Bs. no se suma y se avisa", P.sinTasa && cerca(P.inicio, 5000));

console.log(`PRUEBAS flujo: ${n} pruebas, ${fallas} fallas`);
process.exit(fallas ? 1 : 0);
