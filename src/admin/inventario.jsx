// Inventario por área (spec docs/specs/inventario.md · migración 0039).
// 0050 (docs/specs/inventario-mejoras.md): conteo del mes, costo promedio, unidad de compra y ubicación.
import { useState } from "react";
import { useMC, Icon, Head, Chips, Seg, Err, Empty } from "./ui.jsx";
import { T0, TODAY, MES, money, fdate, frange } from "./util.js";

export const AREAS_INV = { cocina: "Cocina", limpieza: "Housekeeping", mantenimiento: "Áreas verdes y piscina", servicio: "Servicio", operaciones: "Operaciones" };
const TODAS = ["direccion", "admin", "operaciones"];
export const areasDe = role => TODAS.includes(role) ? Object.keys(AREAS_INV) : AREAS_INV[role] ? [role] : [];
export const porAcabarse = (S, areas) => (S.inv || []).filter(i => areas.includes(i.area) && i.kind === "consumible" && i.min != null && i.qty <= i.min);
const fmt = n => Number(n || 0).toLocaleString("es-VE", { maximumFractionDigits: 2 });
const num = v => { const s = String(v || "").trim(); if (!s) return NaN; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); };
// «2 litros», «1 unidad», «3 kg».
export const und = (q, u) => Number(q) === 1 || ["kg", "g"].includes(u) ? u : u === "unidad" ? "unidades" : /[aeiou]$/.test(u) ? u + "s" : u + "es";
const MOV = { entrada: "Llegó", uso: "Se usó", perdida: "Faltante", dano: "Dañado", conteo: "Conteo" };
const pad = n => String(n).padStart(2, "0");
export const UBICACIONES = ["Cava", "Nevera", "Congelador", "Despensa", "Depósito", "Lavandería", "Cuarto de máquinas"];
// Lo que tiene sentido en cada área: dónde se guarda y en qué se cuenta.
const LUGARES = {
  cocina: ["Cava", "Nevera", "Congelador", "Despensa", "Alacena"],
  limpieza: ["Lavandería", "Depósito", "Habitaciones", "Baños"],
  mantenimiento: ["Cuarto de máquinas", "Depósito", "Piscina", "Jardín", "Muelle"],
  servicio: ["Bar", "Comedor", "Depósito", "Terraza"],
  operaciones: ["Depósito", "Cuarto de máquinas", "Camioneta", "Oficina"]
};
const UNIDADES = {
  cocina: ["unidad", "kg", "g", "litro", "paquete", "botella", "caja", "lata"],
  limpieza: ["unidad", "litro", "galón", "rollo", "paquete", "juego"],
  mantenimiento: ["unidad", "kg", "litro", "galón", "saco", "pastilla"],
  servicio: ["unidad", "juego", "paquete", "botella", "caja"],
  operaciones: ["unidad", "litro", "galón", "caja", "paquete"]
};
export const lugaresDe = a => LUGARES[a] || UBICACIONES;
// En orden de ubicación (para recorrer el lugar al contar) y luego por nombre.
export const enOrden = xs => xs.slice().sort((a, b) => (!a.place - !b.place) || (a.place || "").localeCompare(b.place || "", "es") || a.name.localeCompare(b.name, "es"));
// El conteo del mes: los últimos días del mes y los primeros del siguiente, si el área todavía no contó.
export function tocaContar(S, area) {
  const d = new Date(T0), dia = d.getDate(), fin = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  if (!(dia >= fin - 1 || dia <= 3)) return false;
  const desde = dia <= 3 ? new Date(d.getFullYear(), d.getMonth() - 1, new Date(d.getFullYear(), d.getMonth(), 0).getDate() - 1) : new Date(d.getFullYear(), d.getMonth(), fin - 1);
  return !(S.conteos || []).some(c => c.area === area && c.at >= desde.getTime());
}

// Dónde vive el inventario de cada área: el de Cocina, dentro de Cocina (pestaña Despensa); el resto, en Inventario.
export const rutaInv = a => a === "cocina" ? "cocina#despensa" : "inventario";
// Ejemplos de cada área (para los textos de ayuda y los campos vacíos).
const EJ = {
  cocina: { g: "harina, aceite o café", c: "ollas, sartenes o la licuadora", gp: "Ej.: Harina PAN", cp: "Ej.: Ollas" },
  limpieza: { g: "jabón, cloro o papel higiénico", c: "toallas, sábanas o almohadas", gp: "Ej.: Jabón líquido", cp: "Ej.: Toallas blancas" },
  mantenimiento: { g: "cloro de piscina, abono o gasolina", c: "herramientas, mangueras o kayaks", gp: "Ej.: Cloro de piscina", cp: "Ej.: Manguera" },
  servicio: { g: "servilletas, velas o hielo", c: "copas, vajilla o cubiertos", gp: "Ej.: Servilletas", cp: "Ej.: Copas de vino" },
  operaciones: { g: "gasoil, bombillos o pilas", c: "linternas, extensiones o radios", gp: "Ej.: Gasoil", cp: "Ej.: Linterna" }
};
const sinTilde = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// La pantalla Inventario: todas las áreas que llevas, menos Cocina (que está en Cocina › Despensa).
export function Inventario() {
  const { role } = useMC();
  return <InventarioDe areas={areasDe(role).filter(a => a !== "cocina")} />;
}
// Cocina › Despensa.
export function Despensa() { return <InventarioDe areas={["cocina"]} dentro />; }

function InventarioDe({ areas, dentro }) {
  const { S, role, act, openSheet } = useMC();
  const [area, setArea] = useState(areas[0] || "cocina");
  const [q, setQ] = useState(""), [xl, setXl] = useState(false);
  const pre = `${T0.getFullYear()}-${pad(T0.getMonth() + 1)}`;
  if (!areas.length) return <Empty icon="inventario">{areasDe(role).includes("cocina") ? "El inventario de Cocina está en Cocina › Despensa." : "Tu rol no lleva inventario."}</Empty>;
  const todos = enOrden((S.inv || []).filter(i => i.area === area));
  const items = q.trim() ? todos.filter(i => sinTilde(`${i.name} ${i.place}`).includes(sinTilde(q.trim()))) : todos;
  const ej = EJ[area] || EJ.cocina;
  const rapido = (i, t) => act(a => a.registrarInventario({ item_id: i.id, tipo: t, cantidad: 1, nota: "" }), `${i.name}: ${t === "uso" ? "se usó" : "llegó"} 1 ${i.unit}`);
  const bajar = async () => { setXl(true); try { const { descargarInventario } = await import("./inventario-excel.js"); await descargarInventario(S, areasDe(role)); } finally { setXl(false); } };
  const jefe = ["direccion", "admin"].includes(role);
  const conteos = (S.conteos || []).filter(c => c.area === area).slice(0, 4);
  const ids = new Set(items.map(i => i.id));
  const movs = (S.invMovs || []).filter(m => ids.has(m.item));
  const bajosTodos = porAcabarse(S, [area]), bajos = bajosTodos.filter(i => items.includes(i));
  const consum = items.filter(i => i.kind === "consumible"), equipos = items.filter(i => i.kind === "equipo");
  const mesMov = movs.filter(m => new Date(m.at).toISOString().slice(0, 7) === pre);
  const danos = movs.filter(m => ["perdida", "dano"].includes(m.type)).slice(0, 8);
  const danosMes = mesMov.filter(m => ["perdida", "dano"].includes(m.type)).length;
  const gastado = mesMov.filter(m => m.type === "entrada" && m.cost).reduce((s, m) => s + m.qty * m.cost, 0);
  const it = id => items.find(i => i.id === id);
  const fila = i => { const bajo = i.kind === "consumible" && i.min != null && i.qty <= i.min;
    const ref = i.kind === "consumible" ? (i.min ? i.min * 2 : null) : i.ideal;
    return <div key={i.id} className="row iv-row"><button type="button" className="press iv-open" onClick={() => openSheet("item", { id: i.id })}>
      <span className="grow"><span className="t">{i.name}</span>{i.place && <span className="st">{i.place}</span>}
        {ref ? <i className={`iv-bar ${bajo ? "bajo" : ""}`} style={{ "--w": `${Math.min(100, i.qty / ref * 100)}%` }} /> : null}</span>
      <span className="dh-r"><b>{i.kind === "equipo" && i.ideal ? `${fmt(i.qty)} de ${fmt(i.ideal)}` : `${fmt(i.qty)} ${und(i.qty, i.unit)}`}</b>
        {bajo ? <small className="due">Por acabarse · mínimo {fmt(i.min)}</small> : i.kind === "equipo" && i.ideal && i.qty < i.ideal ? <small className="due">Faltan {fmt(i.ideal - i.qty)}</small> : null}</span>
    </button>
      {i.kind === "consumible" && <span className="iv-q"><button type="button" className="press" disabled={i.qty < 1} onClick={() => rapido(i, "uso")} aria-label={`Usé 1 ${i.unit} de ${i.name}`}>−</button>
        <button type="button" className="press" onClick={() => rapido(i, "entrada")} aria-label={`Llegó 1 ${i.unit} de ${i.name}`}>+</button></span>}
    </div>; };

  const resumen = <div className="stats compact">
        <div className="stat"><b>{bajosTodos.length}</b><span>por acabarse</span></div>
        <div className="stat"><b>{danosMes}</b><span>faltantes o daños este mes</span></div>
        <div className="stat"><b>{money(gastado)}</b><span>comprado este mes</span></div>
      </div>;
  return <>
    {!dentro && <Head eyebrow={AREAS_INV[area]} title="Inventario">{resumen}</Head>}
    {areas.length > 1 && <div style={{ marginTop: 18 }}><Chips value={area} onChange={a => { setArea(a); setQ(""); }} label="Inventario" options={areas.map(a => [a, AREAS_INV[a]])} /></div>}

    {!todos.length && <section className="sec"><div className="card gx-start"><h3>Empecemos</h3>
      <p>Agrega lo que lleva {AREAS_INV[area]}: lo que se gasta, como {ej.g} (con un mínimo para que avise), y lo que se cuenta, como {ej.c}.</p>
      <button className="btn small press" onClick={() => openSheet("nuevoItem", { area, areas })}><Icon n="plus" w="b" />Nuevo artículo</button></div></section>}
    {todos.length > 0 && <section className="sec iv-tools"><label className="iv-buscar"><Icon n="search" c="s" /><span className="sr">Buscar en el inventario</span>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`Buscar en ${AREAS_INV[area]}`} /></label>
      {q.trim() && !items.length && <p className="sec-f">No hay nada que se llame «{q.trim()}».</p>}</section>}

    {bajos.length > 0 && <section className="sec"><div className="sec-h"><h2>Por acabarse</h2></div>
      <div className="group dh-list">{bajos.map(fila)}</div><p className="sec-f">Cuando llegue la compra, tócalo y marca «Llegó». Si se compra con Gastos, sube solo.</p></section>}
    {consum.some(i => !bajos.includes(i)) && <section className="sec"><div className="sec-h"><h2>Se gasta</h2></div><div className="group dh-list">{consum.filter(i => !bajos.includes(i)).map(fila)}</div></section>}
    {equipos.length > 0 && <section className="sec"><div className="sec-h"><h2>Se cuenta</h2></div><div className="group dh-list">{equipos.map(fila)}</div></section>}

    {S.conteos && todos.length > 0 && !q.trim() && <section className="sec"><div className="sec-h"><h2>Conteos</h2></div>
      {tocaContar(S, area) && <div className="note" style={{ marginTop: 0 }}><Icon n="clock" c="s" w="f" /><span>Toca el conteo del mes: cuenta lo que hay de verdad y el panel ajusta las diferencias.</span></div>}
      {conteos.length > 0 && <div className="group dh-list">{conteos.map(c => { const d = new Date(c.at);
        return <button key={c.id} className="row press" onClick={() => openSheet("conteoVer", { id: c.id })}><span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
          <span className="grow"><span className="t">{c.dif ? `${c.dif} ${c.dif === 1 ? "diferencia" : "diferencias"}` : "Todo cuadró"}</span><span className="st">{c.n} contados{S.team.find(p => p.id === c.by) ? ` · ${S.team.find(p => p.id === c.by).name}` : ""}</span></span>
          {jefe && c.dif > 0 && <span className={`dh-r ${c.usd < 0 ? "fl-neg" : ""}`}><b>{c.usd < 0 ? "− " : "+ "}{money(Math.abs(c.usd)).replace("− ", "")}</b></span>}</button>; })}</div>}
      <div className="btns"><button type="button" className="btn press" onClick={() => openSheet("conteo", { area })}><Icon n="check" w="b" />Contar todo</button></div></section>}

    {danos.length > 0 && <section className="sec"><div className="sec-h"><h2>Faltantes y daños</h2></div>
      <div className="group dh-list">{danos.map(m => { const d = new Date(m.at); const r = m.res && S.reservas.find(x => x.id === m.res);
        return <button key={m.id} className="row press" onClick={() => openSheet("item", { id: m.item })}>
          <span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
          <span className="grow"><span className="t">{MOV[m.type]}: {fmt(-m.qty)} {it(m.item)?.name}</span><span className="st">{[m.note, r && `estadía de ${S.guests[r.g]?.name || ""}`].filter(Boolean).join(" · ")}</span></span>
        </button>; })}</div></section>}

    {todos.length > 0 && <div className="btns"><button className="btn plain press" onClick={() => openSheet("nuevoItem", { area, areas })}><Icon n="plus" w="b" />Nuevo artículo</button>
      <button type="button" className="btn plain press" disabled={xl} onClick={bajar}><Icon n="receipt" w="f" />{xl ? "Preparando…" : "Descargar en Excel"}</button></div>}
    {todos.length > 0 && <p className="sec-f">− y + restan o suman 1 sin abrir el artículo. Para otra cantidad, una pérdida o un daño, tócalo.</p>}
  </>;
}

// Un artículo: Usé · Llegó · Contar · Falta · Daño, y su historial.
export function ItemSheet({ id }) {
  const { S, act, closeSheet } = useMC();
  const i = (S.inv || []).find(x => x.id === id);
  const eq = i?.kind === "equipo";
  const [t, setT] = useState(eq ? "perdida" : "uso");
  const [n, setN] = useState(""), [nota, setNota] = useState(""), [foto, setFoto] = useState(null);
  const [min, setMin] = useState(i ? String((eq ? i.ideal : i.min) ?? "") : "");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!i) return <p className="sec-f">Este artículo ya no está.</p>;
  const hist = (S.invMovs || []).filter(m => m.item === id).slice(0, 12);
  const enCasa = S.reservas.find(r => r.state === "casa");
  const opciones = eq ? [["perdida", "Falta"], ["dano", "Dañado"], ["entrada", "Llegó"], ["conteo", "Contar"]] : [["uso", "Usé"], ["entrada", "Llegó"], ["conteo", "Contar"]];
  const v = num(n);
  const despues = isNaN(v) ? null : t === "conteo" ? v : t === "entrada" ? i.qty + v : i.qty - v;
  const guardar = async e => { e.preventDefault(); setErr("");
    if (isNaN(v) || v < 0 || (v === 0 && t !== "conteo")) return setErr("Escribe la cantidad.");
    if (despues < 0) return setErr(`Solo hay ${fmt(i.qty)} ${und(i.qty, i.unit)}.`);
    if (["perdida", "dano"].includes(t) && nota.trim().length < 3) return setErr("Cuenta qué pasó.");
    setBusy(true);
    const e2 = await act(a => a.registrarInventario({ item_id: id, tipo: t, cantidad: v, nota: nota.trim() }, foto), "Listo");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  const guardarMin = async () => { const m = min.trim() === "" ? "" : num(min); if (m !== "" && (isNaN(m) || m < 0)) return setErr("El número no es válido.");
    await act(a => a.editarItem({ id, [eq ? "ideal" : "minimo"]: m === "" ? "" : m }), "Guardado"); };
  return <form className="form" onSubmit={guardar}>
    <div className="gx-amt"><span className="gx-q">{i.name}</span>
      <span className="gx-big" style={{ fontSize: "2.8rem" }}>{fmt(i.qty)}<span className="pre" style={{ marginLeft: 8 }}>{eq && i.ideal ? `de ${fmt(i.ideal)}` : und(i.qty, i.unit)}</span></span>
      <span className="gx-eq">{AREAS_INV[i.area]}{i.place ? ` · ${i.place}` : ""}{i.cost ? ` · ${money(i.cost)} por ${i.unit} (costo promedio)` : ""}</span></div>

    <section className="sec"><Seg value={t} onChange={setT} label="Qué pasó" options={opciones} /></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="ivN">{t === "conteo" ? "Hay de verdad" : t === "entrada" ? "Llegaron" : t === "uso" ? "Se usaron" : t === "dano" ? "Dañados" : "Faltan"}</label>
        <input id="ivN" className="field-in money iv-num" inputMode="decimal" value={n} onChange={e => setN(e.target.value)} placeholder="0" /><span className="pre" style={{ marginLeft: 6 }}>{und(v, i.unit)}</span></div>
      {(["perdida", "dano"].includes(t) || t === "conteo") && <div className="row"><label className="k" htmlFor="ivNo">{t === "conteo" ? "Nota" : "Qué pasó"}</label>
        <input id="ivNo" className="field-in" value={nota} onChange={e => setNota(e.target.value)} placeholder={t === "conteo" ? "Opcional" : "Ej.: Mancha de vino que no salió"} maxLength={200} /></div>}
    </div>
      {despues != null && !isNaN(despues) && <p className="sec-f">Queda en {fmt(Math.max(0, despues))} {und(despues, i.unit)}.{["uso", "perdida", "dano"].includes(t) && enCasa ? ` Se anota en la estadía de ${S.guests[enCasa.g]?.name || ""}.` : ""}</p>}</section>
    {t === "dano" && <section className="sec"><label className={`gx-foto press ${foto ? "on" : ""}`}><input type="file" accept="image/*" className="sr" onChange={e => setFoto(e.target.files?.[0] || null)} />
      <Icon n="camera" c="s" /><span>{foto ? foto.name : "Foto del daño (opcional)"}</span></label></section>}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Guardar"}</button></div>

    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="ivMin">{eq ? "Deberían ser" : "Avisar cuando queden"}</label>
      <input id="ivMin" className="field-in money iv-num" inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} placeholder="—" /><span className="pre" style={{ marginLeft: 6 }}>{und(num(min), i.unit)}</span></div></div>
      {min !== String((eq ? i.ideal : i.min) ?? "") && <div className="btns"><button type="button" className="btn small plain press" onClick={guardarMin}>Guardar {eq ? "cuántos deberían ser" : "el mínimo"}</button></div>}</section>

    <Detalles i={i} />

    {hist.length > 0 && <section className="sec"><div className="sec-h">Últimos cambios</div><div className="group dh-list">{hist.map(m => { const d = new Date(m.at); const r = m.res && S.reservas.find(x => x.id === m.res);
      return <div key={m.id} className="row"><span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
        <span className="grow"><span className="t">{MOV[m.type]}</span><span className="st">{[S.team.find(p => p.id === m.by)?.name, m.note, r && `estadía de ${S.guests[r.g]?.name || ""}`].filter(Boolean).join(" · ")}</span></span>
        <span className="dh-r"><b>{m.qty > 0 ? "+" : m.qty < 0 ? "−" : ""}{fmt(Math.abs(m.qty))}</b><small>queda {fmt(m.before + m.qty)}</small></span></div>; })}</div></section>}
  </form>;
}

// Dónde está y cómo se compra (bulto de 20 kg, caja de 12…).
function Detalles({ i }) {
  const { act } = useMC();
  const [place, setPlace] = useState(i.place || ""), [bu, setBu] = useState(i.buyUnit || ""), [f, setF] = useState(i.factor != null ? String(i.factor) : "");
  const [err, setErr] = useState("");
  const cambio = place !== (i.place || "") || bu !== (i.buyUnit || "") || f !== (i.factor != null ? String(i.factor) : "");
  const guardar = async () => { setErr(""); const fn = num(f);
    if (bu.trim() && !(fn > 0)) return setErr(`Escribe cuántos ${und(2, i.unit)} trae cada ${bu.trim().toLowerCase()}.`);
    const e2 = await act(a => a.editarItem({ id: i.id, ubicacion: place.trim(), unidad_compra: bu.trim(), factor_compra: bu.trim() ? fn : "" }), "Guardado"); if (e2) setErr(e2); };
  return <section className="sec"><div className="sec-h">Detalles</div><div className="group">
    <div className="row"><label className="k" htmlFor="ivPl">Dónde está</label><input id="ivPl" className="field-in" list="ivPlaces" value={place} onChange={e => setPlace(e.target.value)} placeholder="Ej.: Despensa" maxLength={30} />
      <datalist id="ivPlaces">{lugaresDe(i.area).map(u => <option key={u} value={u} />)}</datalist></div>
    <div className="row"><label className="k" htmlFor="ivBu">Se compra por</label><input id="ivBu" className="field-in" value={bu} onChange={e => setBu(e.target.value)} placeholder="Ej.: Bulto, Caja" maxLength={30} /></div>
    {bu.trim() && <div className="row"><label className="k" htmlFor="ivF">Cada {bu.trim().toLowerCase()} trae</label><input id="ivF" className="field-in money iv-num" inputMode="decimal" value={f} onChange={e => setF(e.target.value)} placeholder="0" /><span className="pre" style={{ marginLeft: 6 }}>{und(2, i.unit)}</span></div>}
  </div>
    {bu.trim() && num(f) > 0 && <p className="sec-f">Al anotar la compra puedes poner «2 {bu.trim().toLowerCase()}s» y entran {fmt(2 * num(f))} {und(2, i.unit)}.</p>}
    <Err msg={err} />
    {cambio && <div className="btns"><button type="button" className="btn small plain press" onClick={guardar}>Guardar detalles</button></div>}</section>;
}

// El conteo del mes: todo el inventario del área en una pantalla, en orden de ubicación.
export function ConteoSheet({ area }) {
  const { S, act, closeSheet } = useMC();
  const items = enOrden((S.inv || []).filter(i => i.area === area));
  const [v, setV] = useState({}); const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const escritos = items.filter(i => String(v[i.id] ?? "").trim() !== "");
  const malos = escritos.filter(i => !(num(v[i.id]) >= 0));
  const difs = escritos.filter(i => num(v[i.id]) >= 0 && num(v[i.id]) !== i.qty);
  const guardar = async e => { e.preventDefault(); setErr("");
    if (!escritos.length) return setErr("Escribe lo que hay de al menos un artículo.");
    if (malos.length) return setErr(`Revisa la cantidad de ${malos[0].name}.`);
    setBusy(true);
    const e2 = await act(a => a.contarInventario(area, escritos.map(i => ({ item_id: i.id, cantidad: num(v[i.id]) }))), difs.length ? `Conteo guardado: ${difs.length} ${difs.length === 1 ? "diferencia" : "diferencias"}` : "Conteo guardado: todo cuadró");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  let lugar = null;
  return <form className="form" onSubmit={guardar}>
    <p className="sec-f" style={{ marginTop: 0 }}>Escribe lo que hay de verdad. Lo que dejes vacío no cambia. Al guardar, el panel ajusta las diferencias y deja el informe.</p>
    <div className="group iv-conteo">{items.map(i => { const head = i.place !== lugar ? (lugar = i.place, <div key={`h${i.id}`} className="iv-lugar">{i.place || "Sin ubicación"}</div>) : null;
      const x = String(v[i.id] ?? ""), n = num(x), d = x.trim() !== "" && n >= 0 ? n - i.qty : 0;
      return [head, <div key={i.id} className="row"><label className="grow" htmlFor={`ct${i.id}`}><span className="t">{i.name}</span><span className="st">El panel dice {fmt(i.qty)} {und(i.qty, i.unit)}{d ? ` · ${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}` : ""}</span></label>
        <input id={`ct${i.id}`} className={`field-in money iv-num ${d ? "iv-dif" : ""}`} inputMode="decimal" value={x} onChange={e => setV(o => ({ ...o, [i.id]: e.target.value }))} placeholder={fmt(i.qty)} /></div>]; })}</div>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : escritos.length ? `Guardar conteo · ${escritos.length} ${escritos.length === 1 ? "artículo" : "artículos"}${difs.length ? ` · ${difs.length} con diferencia` : ""}` : "Guardar conteo"}</button></div>
  </form>;
}
export function ConteoVerSheet({ id }) {
  const { S, role } = useMC();
  const c = (S.conteos || []).find(x => x.id === id);
  if (!c) return <p className="sec-f">Este conteo ya no está.</p>;
  const jefe = ["direccion", "admin"].includes(role);
  const movs = (S.invMovs || []).filter(m => m.conteo === id).map(m => ({ m, i: (S.inv || []).find(x => x.id === m.item) })).sort((a, b) => Math.abs(b.m.qty * (b.i?.cost || 0)) - Math.abs(a.m.qty * (a.i?.cost || 0)));
  const d = new Date(c.at);
  return <div className="form">
    <p className="sec-f" style={{ marginTop: 0 }}>{AREAS_INV[c.area]} · {d.getDate()} {MES[d.getMonth()].toLowerCase()} · {c.n} contados{S.team.find(p => p.id === c.by) ? ` por ${S.team.find(p => p.id === c.by).name}` : ""}</p>
    {movs.length ? <div className="group dh-list">{movs.map(({ m, i }) => <div key={m.id} className="row"><span className="grow"><span className="t">{i?.name || "Artículo"}</span><span className="st">Decía {fmt(m.before)} · había {fmt(m.before + m.qty)} {und(m.before + m.qty, i?.unit || "unidad")}</span></span>
      <span className={`dh-r ${m.qty < 0 ? "fl-neg" : ""}`}><b>{m.qty > 0 ? "+" : "−"}{fmt(Math.abs(m.qty))}</b>{jefe && i?.cost ? <small>{m.qty < 0 ? "− " : "+ "}{money(Math.abs(m.qty * i.cost)).replace("− ", "")}</small> : null}</span></div>)}</div>
      : <p className="sec-f">Todo cuadró: no hubo diferencias.</p>}
    {jefe && c.dif > 0 && <p className="sec-f"><b>Valor de las diferencias: {c.usd < 0 ? "−" : "+"}{money(Math.abs(c.usd))}</b>, con el costo por unidad de cada artículo. Lo que no tiene costo no suma.</p>}
  </div>;
}

// Desde Cocina › Despensa solo Cocina; desde Inventario, las demás áreas que llevas.
export function NuevoItemSheet({ area, areas: deAqui }) {
  const { S, role, act, closeSheet } = useMC();
  const areas = (deAqui || areasDe(role)).filter(x => areasDe(role).includes(x));
  const [a, setA] = useState(area || areas[0]), [tipo, setTipo] = useState("consumible");
  const [nombre, setNombre] = useState(""), [unidad, setUnidad] = useState("unidad"), [cant, setCant] = useState(""), [min, setMin] = useState(""), [place, setPlace] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const UNI = (UNIDADES[a] || UNIDADES.cocina).filter(u => tipo === "consumible" || ["unidad", "juego", "paquete", "caja"].includes(u));
  const cambiarArea = x => { setA(x); setPlace(""); if (!(UNIDADES[x] || []).includes(unidad)) setUnidad("unidad"); };
  const submit = async e => { e.preventDefault(); setErr("");
    if (nombre.trim().length < 2) return setErr("Escribe el nombre.");
    const c = cant.trim() === "" ? 0 : num(cant), m = min.trim() === "" ? null : num(min);
    if (isNaN(c) || c < 0 || (m != null && (isNaN(m) || m < 0))) return setErr("Revisa los números.");
    setBusy(true);
    const e2 = await act(x => x.crearItem({ area: a, nombre: nombre.trim(), tipo, unidad, cantidad: c, [tipo === "equipo" ? "ideal" : "minimo"]: m, ubicacion: place.trim() }), "Artículo agregado");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    {areas.length > 1 && <section className="sec"><div className="sec-h">Inventario</div><Chips value={a} onChange={cambiarArea} label="Inventario" options={areas.map(x => [x, AREAS_INV[x]])} /></section>}
    <section className="sec"><Seg value={tipo} onChange={t => { setTipo(t); if (t === "equipo" && !["unidad", "juego", "paquete", "caja"].includes(unidad)) setUnidad("unidad"); }} label="Tipo" options={[["consumible", "Se gasta"], ["equipo", "Se cuenta"]]} />
      <p className="sec-f">{tipo === "consumible" ? `Como ${(EJ[a] || EJ.cocina).g}: se usa y se vuelve a comprar.` : `Como ${(EJ[a] || EJ.cocina).c}: se cuentan y se reporta si faltan o se dañan.`}</p></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="niN">Nombre</label><input id="niN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder={tipo === "consumible" ? (EJ[a] || EJ.cocina).gp : (EJ[a] || EJ.cocina).cp} maxLength={60} /></div>
      <div className="row"><label className="k" htmlFor="niC">{tipo === "equipo" ? "Hay ahora" : "Cantidad ahora"}</label><input id="niC" className="field-in money" inputMode="decimal" value={cant} onChange={e => setCant(e.target.value)} placeholder="0" /></div>
      <div className="row"><label className="k" htmlFor="niM">{tipo === "equipo" ? "Deberían ser" : "Avisar cuando queden"}</label><input id="niM" className="field-in money" inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} placeholder="—" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Se cuenta en</div><Chips value={unidad} onChange={setUnidad} label="Unidad" options={UNI.map(u => [u, u])} /></section>
    <section className="sec"><div className="sec-h">Dónde está <span className="gx-req">opcional</span></div><Chips value={place} onChange={v => setPlace(place === v ? "" : v)} label="Dónde está" options={lugaresDe(a).map(u => [u, u])} /></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Agregar artículo"}</button></div>
  </form>;
}

// «¿Qué compraste?» dentro de Anotar gasto: filas de artículo + cantidad + costo (opcional).
export function QueCompraste({ rows, setRows, cur }) {
  const { S, role } = useMC();
  const areas = areasDe(role); const items = (S.inv || []).filter(i => areas.includes(i.area));
  if (!items.length) return null;
  const upd = (k, ch) => setRows(xs => xs.map(r => r.k === k ? { ...r, ...ch } : r));
  return <section className="sec"><div className="sec-h">¿Qué compraste? <span className="gx-req">opcional</span></div>
    {rows.map(r => { const i = items.find(x => x.id === r.item);
      return <div key={r.k} className="group iv-buy"><div className="row"><label className="k" htmlFor={`qc${r.k}`}>Artículo</label>
        <select id={`qc${r.k}`} className="field-in" value={r.item} onChange={e => upd(r.k, { item: e.target.value, factor: null })}>
          <option value="">Elige…</option>{areas.map(a => { const xs = items.filter(x => x.area === a); return xs.length ? <optgroup key={a} label={AREAS_INV[a]}>{xs.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup> : null; })}
        </select></div>
        <div className="row"><label className="k" htmlFor={`qn${r.k}`}>Cantidad</label><input id={`qn${r.k}`} className="field-in money iv-num" inputMode="decimal" value={r.qty} onChange={e => upd(r.k, { qty: e.target.value })} placeholder="0" /><span className="pre" style={{ marginLeft: 6 }}>{r.factor && i?.buyUnit ? und(num(r.qty), i.buyUnit.toLowerCase()) : i?.unit || ""}</span></div>
        {i?.buyUnit && i.factor > 0 && <div className="row iv-uc"><Seg value={r.factor ? "compra" : "uso"} onChange={x => upd(r.k, { factor: x === "compra" ? i.factor : null })} label="Unidad" options={[["uso", `Por ${i.unit}`], ["compra", `Por ${i.buyUnit.toLowerCase()} (${fmt(i.factor)} ${und(i.factor, i.unit)})`]]} /></div>}
        {r.factor && num(r.qty) > 0 && <p className="sec-f iv-uc-n">Entran {fmt(num(r.qty) * r.factor)} {und(num(r.qty) * r.factor, i?.unit)} al inventario.</p>}
        <div className="row"><label className="k" htmlFor={`qp${r.k}`}>Costó</label><span className="pre">{cur === "VES" ? "Bs." : "$"}</span><input id={`qp${r.k}`} className="field-in money iv-num" inputMode="decimal" value={r.cost} onChange={e => upd(r.k, { cost: e.target.value })} placeholder="—" /></div>
        <div className="row iv-quitar"><button type="button" onClick={() => setRows(xs => xs.filter(x => x.k !== r.k))}>Quitar este artículo</button></div></div>; })}
    {rows.length > 0 && <p className="sec-f">Lo que costó cada uno es opcional: sirve para saber cuánto vale cada cosa.</p>}
    <button type="button" className="btn small plain press" style={{ width: "auto", marginTop: 8 }} onClick={() => setRows(xs => [...xs, { k: Date.now(), item: "", qty: "", cost: "" }])}><Icon n="plus" w="b" />Agregar artículo</button>
  </section>;
}
// Si se compró por bulto o caja, entra convertido a la unidad del inventario (el costo es el total).
export const filasCompra = rows => rows.filter(r => r.item && num(r.qty) > 0).map(r => ({ item_id: r.item, cantidad: Math.round(num(r.qty) * (r.factor || 1) * 100) / 100, costo: isNaN(num(r.cost)) ? null : num(r.cost) }));
