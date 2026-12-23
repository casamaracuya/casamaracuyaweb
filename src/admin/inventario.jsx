// Inventario por área (spec docs/specs/inventario.md · migración 0039).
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

export function Inventario() {
  const { S, role, openSheet } = useMC();
  const areas = areasDe(role);
  const [area, setArea] = useState(areas[0] || "cocina");
  const pre = `${T0.getFullYear()}-${pad(T0.getMonth() + 1)}`;
  if (!areas.length) return <Empty icon="inventario">Tu rol no lleva inventario.</Empty>;
  const items = (S.inv || []).filter(i => i.area === area);
  const ids = new Set(items.map(i => i.id));
  const movs = (S.invMovs || []).filter(m => ids.has(m.item));
  const bajos = porAcabarse(S, [area]);
  const consum = items.filter(i => i.kind === "consumible"), equipos = items.filter(i => i.kind === "equipo");
  const mesMov = movs.filter(m => new Date(m.at).toISOString().slice(0, 7) === pre);
  const danos = movs.filter(m => ["perdida", "dano"].includes(m.type)).slice(0, 8);
  const danosMes = mesMov.filter(m => ["perdida", "dano"].includes(m.type)).length;
  const gastado = mesMov.filter(m => m.type === "entrada" && m.cost).reduce((s, m) => s + m.qty * m.cost, 0);
  const it = id => items.find(i => i.id === id);
  const fila = i => { const bajo = i.kind === "consumible" && i.min != null && i.qty <= i.min;
    const ref = i.kind === "consumible" ? (i.min ? i.min * 2 : null) : i.ideal;
    return <button key={i.id} className="row press iv-row" onClick={() => openSheet("item", { id: i.id })}>
      <span className="grow"><span className="t">{i.name}</span>
        {ref ? <i className={`iv-bar ${bajo ? "bajo" : ""}`} style={{ "--w": `${Math.min(100, i.qty / ref * 100)}%` }} /> : null}</span>
      <span className="dh-r"><b>{i.kind === "equipo" && i.ideal ? `${fmt(i.qty)} de ${fmt(i.ideal)}` : `${fmt(i.qty)} ${und(i.qty, i.unit)}`}</b>
        {bajo ? <small className="due">Por acabarse · mínimo {fmt(i.min)}</small> : i.kind === "equipo" && i.ideal && i.qty < i.ideal ? <small className="due">Faltan {fmt(i.ideal - i.qty)}</small> : null}</span>
    </button>; };

  return <>
    <Head eyebrow={AREAS_INV[area]} title="Inventario">
      <div className="stats compact">
        <div className="stat"><b>{bajos.length}</b><span>{bajos.length === 1 ? "por acabarse" : "por acabarse"}</span></div>
        <div className="stat"><b>{danosMes}</b><span>faltantes o daños este mes</span></div>
        <div className="stat"><b>{money(gastado)}</b><span>comprado este mes</span></div>
      </div>
    </Head>
    {areas.length > 1 && <div style={{ marginTop: 18 }}><Chips value={area} onChange={setArea} label="Inventario" options={areas.map(a => [a, AREAS_INV[a]])} /></div>}

    {!items.length && <section className="sec"><div className="card gx-start"><h3>Empecemos</h3>
      <p>Agrega lo que lleva {AREAS_INV[area]}: lo que se gasta (con un mínimo para que avise) y lo que se cuenta, como toallas o vajilla.</p>
      <button className="btn small press" onClick={() => openSheet("nuevoItem", { area })}><Icon n="plus" w="b" />Nuevo artículo</button></div></section>}

    {bajos.length > 0 && <section className="sec"><div className="sec-h"><h2>Por acabarse</h2></div>
      <div className="group dh-list">{bajos.map(fila)}</div><p className="sec-f">Cuando llegue la compra, tócalo y marca «Llegó». Si se compra con Gastos, sube solo.</p></section>}
    {consum.length > 0 && <section className="sec"><div className="sec-h"><h2>Se gasta</h2></div><div className="group dh-list">{consum.filter(i => !bajos.includes(i)).map(fila)}</div></section>}
    {equipos.length > 0 && <section className="sec"><div className="sec-h"><h2>Se cuenta</h2></div><div className="group dh-list">{equipos.map(fila)}</div></section>}

    {danos.length > 0 && <section className="sec"><div className="sec-h"><h2>Faltantes y daños</h2></div>
      <div className="group dh-list">{danos.map(m => { const d = new Date(m.at); const r = m.res && S.reservas.find(x => x.id === m.res);
        return <button key={m.id} className="row press" onClick={() => openSheet("item", { id: m.item })}>
          <span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
          <span className="grow"><span className="t">{MOV[m.type]}: {fmt(-m.qty)} {it(m.item)?.name}</span><span className="st">{[m.note, r && `estadía de ${S.guests[r.g]?.name || ""}`].filter(Boolean).join(" · ")}</span></span>
        </button>; })}</div></section>}

    {items.length > 0 && <div className="btns"><button className="btn plain press" onClick={() => openSheet("nuevoItem", { area })}><Icon n="plus" w="b" />Nuevo artículo</button></div>}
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
      <span className="gx-eq">{AREAS_INV[i.area]}{i.cost ? ` · ${money(i.cost)} por ${i.unit} la última compra` : ""}</span></div>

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

    {hist.length > 0 && <section className="sec"><div className="sec-h">Últimos cambios</div><div className="group dh-list">{hist.map(m => { const d = new Date(m.at); const r = m.res && S.reservas.find(x => x.id === m.res);
      return <div key={m.id} className="row"><span className="dh-date">{d.getDate()} {MES[d.getMonth()].toLowerCase()}</span>
        <span className="grow"><span className="t">{MOV[m.type]}</span><span className="st">{[S.team.find(p => p.id === m.by)?.name, m.note, r && `estadía de ${S.guests[r.g]?.name || ""}`].filter(Boolean).join(" · ")}</span></span>
        <span className="dh-r"><b>{m.qty > 0 ? "+" : m.qty < 0 ? "−" : ""}{fmt(Math.abs(m.qty))}</b><small>queda {fmt(m.before + m.qty)}</small></span></div>; })}</div></section>}
  </form>;
}

export function NuevoItemSheet({ area }) {
  const { S, role, act, closeSheet } = useMC();
  const areas = areasDe(role);
  const [a, setA] = useState(area || areas[0]), [tipo, setTipo] = useState("consumible");
  const [nombre, setNombre] = useState(""), [unidad, setUnidad] = useState("unidad"), [cant, setCant] = useState(""), [min, setMin] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const UNI = ["unidad", "kg", "g", "litro", "paquete", "caja", "botella", "rollo", "juego"];
  const submit = async e => { e.preventDefault(); setErr("");
    if (nombre.trim().length < 2) return setErr("Escribe el nombre.");
    const c = cant.trim() === "" ? 0 : num(cant), m = min.trim() === "" ? null : num(min);
    if (isNaN(c) || c < 0 || (m != null && (isNaN(m) || m < 0))) return setErr("Revisa los números.");
    setBusy(true);
    const e2 = await act(x => x.crearItem({ area: a, nombre: nombre.trim(), tipo, unidad, cantidad: c, [tipo === "equipo" ? "ideal" : "minimo"]: m }), "Artículo agregado");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    {areas.length > 1 && <section className="sec"><div className="sec-h">Inventario</div><Chips value={a} onChange={setA} label="Inventario" options={areas.map(x => [x, AREAS_INV[x]])} /></section>}
    <section className="sec"><Seg value={tipo} onChange={setTipo} label="Tipo" options={[["consumible", "Se gasta"], ["equipo", "Se cuenta"]]} />
      <p className="sec-f">{tipo === "consumible" ? "Como harina, cloro o jabón: se usa y se vuelve a comprar." : "Como toallas, vajilla o kayaks: se cuentan y se reporta si faltan o se dañan."}</p></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="niN">Nombre</label><input id="niN" className="field-in" value={nombre} onChange={e => setNombre(e.target.value)} placeholder={tipo === "consumible" ? "Ej.: Harina PAN" : "Ej.: Toallas blancas"} maxLength={60} /></div>
      <div className="row"><label className="k" htmlFor="niC">{tipo === "equipo" ? "Hay ahora" : "Cantidad ahora"}</label><input id="niC" className="field-in money" inputMode="decimal" value={cant} onChange={e => setCant(e.target.value)} placeholder="0" /></div>
      <div className="row"><label className="k" htmlFor="niM">{tipo === "equipo" ? "Deberían ser" : "Avisar cuando queden"}</label><input id="niM" className="field-in money" inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} placeholder="—" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Se cuenta en</div><Chips value={unidad} onChange={setUnidad} label="Unidad" options={UNI.map(u => [u, u])} /></section>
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
        <select id={`qc${r.k}`} className="field-in" value={r.item} onChange={e => upd(r.k, { item: e.target.value })}>
          <option value="">Elige…</option>{areas.map(a => { const xs = items.filter(x => x.area === a); return xs.length ? <optgroup key={a} label={AREAS_INV[a]}>{xs.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup> : null; })}
        </select></div>
        <div className="row"><label className="k" htmlFor={`qn${r.k}`}>Cantidad</label><input id={`qn${r.k}`} className="field-in money iv-num" inputMode="decimal" value={r.qty} onChange={e => upd(r.k, { qty: e.target.value })} placeholder="0" /><span className="pre" style={{ marginLeft: 6 }}>{i?.unit || ""}</span></div>
        <div className="row"><label className="k" htmlFor={`qp${r.k}`}>Costó</label><span className="pre">{cur === "VES" ? "Bs." : "$"}</span><input id={`qp${r.k}`} className="field-in money iv-num" inputMode="decimal" value={r.cost} onChange={e => upd(r.k, { cost: e.target.value })} placeholder="—" /></div>
        <div className="row iv-quitar"><button type="button" onClick={() => setRows(xs => xs.filter(x => x.k !== r.k))}>Quitar este artículo</button></div></div>; })}
    {rows.length > 0 && <p className="sec-f">Lo que costó cada uno es opcional: sirve para saber cuánto vale cada cosa.</p>}
    <button type="button" className="btn small plain press" style={{ width: "auto", marginTop: 8 }} onClick={() => setRows(xs => [...xs, { k: Date.now(), item: "", qty: "", cost: "" }])}><Icon n="plus" w="b" />Agregar artículo</button>
  </section>;
}
export const filasCompra = rows => rows.filter(r => r.item && num(r.qty) > 0).map(r => ({ item_id: r.item, cantidad: num(r.qty), costo: isNaN(num(r.cost)) ? null : num(r.cost) }));
