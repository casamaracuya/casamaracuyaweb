// Menú de la estadía, parte 1 (spec docs/specs/menu-estadia.md · migración 0041).
// Recetario, plan día por día con avisos de alergia, aprobación de Dirección y PDF para el huésped.
import { useState } from "react";
import { useMC, Icon, Seg, Err, Empty } from "./ui.jsx";
import { addDays, fdate, parse, DIAL, MES, PLAN, TODAY } from "./util.js";
import { EstadiaPdf } from "./docs.jsx";

export const COMIDAS = { desayuno: "Desayuno", almuerzo: "Almuerzo", cena: "Cena", postre: "Postre" };
const ORDEN = Object.keys(COMIDAS);
export const ALERG = {
  mariscos: { name: "Mariscos", words: ["marisc", "camar", "langost", "pulpo", "calamar", "mejill", "almeja", "cangrej", "ostra", "chipichipi", "guacuco", "crustac"] },
  pescado: { name: "Pescado", words: ["pescad", "atun", "atún", "salmon", "salmón", "sardin", "merluza", "pargo", "mero", "corvina"] },
  lacteos: { name: "Lácteos", words: ["lact", "leche", "queso", "nata", "crema", "mantequilla", "yogur", "suero"] },
  gluten: { name: "Gluten", words: ["gluten", "celiac", "celíac", "trigo", "harina de trigo", "cebada", "centeno", "avena"] },
  huevo: { name: "Huevo", words: ["huevo", "clara", "yema", "ovo"] },
  frutos_secos: { name: "Maní y frutos secos", words: ["mani", "maní", "cacahu", "nuez", "nueces", "almendra", "avellana", "merey", "anacardo", "pistach", "frutos secos"] },
  cerdo: { name: "Cerdo", words: ["cerdo", "cochino", "puerco", "tocineta", "jamon", "jamón", "chuleta"] },
  picante: { name: "Picante", words: ["picant", "aji picante", "ají picante", "chile", "pimienta"] },
};
const ESTADO = { borrador: ["Borrador", ""], por_aprobar: ["Por aprobar", "gold"], aprobado: ["Aprobado", "good"], devuelto: ["Devuelto", "warn"] };
const sinTilde = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Quién come en esta estadía, con lo que no puede o no le gusta.
function comensales(S, r) {
  const g = S.guests[r.g] || {};
  const out = [{ name: (g.name || "Huésped").split(" ")[0], alerg: (g.allergies || []).join(", "), no: (g.dislikes || []).join(", ") }];
  (g.companions || []).forEach(c => out.push({ name: (c.name || "").split(" ")[0] || "Acompañante", alerg: c.allergies || "", no: "" }));
  return out;
}

// Choques de un plato con la gente de la estadía: [{ who, why }].
export function choques(S, r, receta) {
  if (!receta) return [];
  const texto = sinTilde([receta.name, receta.desc, ...(receta.ing || []).map(i => i.nombre)].join(" "));
  const res = [];
  comensales(S, r).forEach(p => {
    const a = sinTilde(p.alerg);
    if (a) {
      receta.alerg.forEach(k => { if (ALERG[k]?.words.some(w => a.includes(sinTilde(w)))) res.push({ who: p.name, why: `alergia a ${ALERG[k].name.toLowerCase()}`, grave: true }); });
      // Lo que escribieron tal cual («alergia al cilantro») también se busca en el plato.
      a.split(/\s*(?:,|;|\sy\s)\s*/).map(x => x.replace(/alergi(a|co|ca)( a| al| a la)?/g, "").trim()).filter(x => x.length >= 4)
        .forEach(x => { if (texto.includes(x) && !res.some(y => y.who === p.name && y.grave)) res.push({ who: p.name, why: `alergia a ${x}`, grave: true }); });
    }
    sinTilde(p.no).split(/[,;]+/).map(x => x.trim()).filter(x => x.length >= 3)
      .forEach(x => { if (texto.includes(x)) res.push({ who: p.name, why: `no le gusta ${x}`, grave: false }); });
  });
  return res;
}

// Días de la estadía con sus comidas, según las reglas que fija Dirección.
export function diasMenu(S, r) {
  const reg = S.menuRules?.[r.plan] || {};
  const out = [];
  for (let d = r.in; d <= r.out; d = addDays(d, 1)) {
    const dia = d === r.in ? "llegada" : d === r.out ? "salida" : "medio";
    const com = ORDEN.filter(c => (reg[dia] || []).includes(c));
    // Si alguien ya puso un plato en una comida que la regla no trae, se sigue viendo.
    ORDEN.forEach(c => { if (!com.includes(c) && S.menuPlan?.[r.id]?.[`${d}|${c}`]) com.push(c); });
    if (com.length) out.push({ fecha: d, dia, comidas: ORDEN.filter(c => com.includes(c)) });
  }
  return out;
}
// Una comida abierta para el huésped: «Arepas ×2 · Empanadas ×1», o las opciones mientras no elija.
const nombreDe = (S, id) => (S.recetas || []).find(y => y.id === id)?.name || "Plato";
export const cierra = f => { const d = new Date(addDays(f, -1) + "T22:00:00Z"); return d.getTime(); }; // 6 PM de Venezuela = 22:00 UTC
export function eleccion(S, x) {
  if (!x?.opts) return null;
  if (x.chosen) return { txt: x.chosen.map(e => `${nombreDe(S, e.receta_id)} ×${e.cuantos}`).join(" · "), estado: "elegido" };
  const vencio = Date.now() >= cierra(x.fecha || "");
  return { txt: x.opts.map(id => nombreDe(S, id)).join(" / "), estado: vencio ? "vencio" : "abierta" };
}
export const estadoMenu = (S, id) => S.menuSt?.[id]?.state || "borrador";
export const porAprobar = S => (S.reservas || []).filter(r => estadoMenu(S, r.id) === "por_aprobar" && !["cancelada", "finalizada", "rechazada", "vencida"].includes(r.state));
const diaLargo = s => { const d = parse(s); return `${DIAL[d.getDay()]} ${d.getDate()} ${MES[d.getMonth()]}`; };
const editaMenu = role => ["direccion", "cocina"].includes(role);

function Estado({ S, id }) {
  const [t, c] = ESTADO[estadoMenu(S, id)];
  return <span className={`tag ${c}`}>{t}</span>;
}

/* ---------- En Cocina → Fichas: la cuadrícula de cada estadía ---------- */
export function MenuPlan({ r }) {
  const { S, role, act, openSheet } = useMC();
  const [busy, setBusy] = useState(false);
  if (!S.recetas) return null; // la migración 0041 aún no está
  const edit = editaMenu(role);
  const plan = S.menuPlan?.[r.id] || {};
  const st = estadoMenu(S, r.id), nota = S.menuSt?.[r.id]?.note;
  const dias = diasMenu(S, r);
  const llenos = Object.values(plan).filter(x => x.receta).length;
  const total = dias.reduce((s, d) => s + d.comidas.length, 0);
  const enviar = async () => { setBusy(true); await act(a => a.enviarMenu(r.id), "Enviado a Dirección"); setBusy(false); };
  return <div className="me-plan">
    <div className="me-top"><Estado S={S} id={r.id} /><span className="me-cnt">{llenos} de {total} comidas</span>
      {edit && llenos > 0 && ["borrador", "devuelto"].includes(st) && <button type="button" className="btn small press" disabled={busy} onClick={enviar}>Enviar a Dirección</button>}
      {st === "aprobado" && <button type="button" className="btn small plain press" onClick={() => openSheet("menuEstadia", { res: r.id })}>Ver y PDF</button>}</div>
    {st === "devuelto" && nota && <div className="note" style={{ margin: 0 }}><Icon n="alert" c="s" w="f" /><span><b>Dirección:</b> {nota}</span></div>}
    {dias.length === 0 && <p className="sec-f" style={{ margin: 0 }}>Con este plan no hay comidas que planificar.</p>}
    {dias.map(d => <div key={d.fecha} className="me-day">
      <div className="me-dl">{fdate(d.fecha)}<small>{d.dia === "llegada" ? "llegan" : d.dia === "salida" ? "se van" : ""}</small></div>
      <div className="me-cells">{d.comidas.map(c => { const x = plan[`${d.fecha}|${c}`]; const rc = x?.receta && S.recetas.find(y => y.id === x.receta); const ch = choques(S, r, rc);
        const grave = ch.some(y => y.grave);
        return <button key={c} type="button" className={`me-cell press ${rc ? "on" : ""} ${x?.served ? "done" : grave ? "bad" : ch.length ? "warn" : ""}`} disabled={!edit}
          onClick={() => openSheet("plato", { res: r.id, fecha: d.fecha, comida: c })}
          aria-label={`${COMIDAS[c]} del ${fdate(d.fecha)}: ${rc ? rc.name : "sin elegir"}${ch.length ? ". Ojo: " + ch.map(y => `${y.who}, ${y.why}`).join("; ") : ""}`}>
          <small>{COMIDAS[c]}{x?.opts ? " · eligen" : ""}</small>{(() => { const el = x?.opts && eleccion(S, { ...x, fecha: d.fecha });
            return el ? <><span>{el.estado === "elegido" ? el.txt : el.estado === "vencio" ? rc?.name : el.txt}</span><em className={el.estado === "elegido" ? "ok" : "n"}>{el.estado === "elegido" ? "Lo eligió el huésped" : el.estado === "vencio" ? "No eligieron: va la primera" : `Pueden elegir hasta el ${fdate(addDays(d.fecha, -1))}, 6 PM`}</em></>
              : <span>{rc ? rc.name : edit ? "Elegir" : "—"}</span>; })()}
          {ch.length > 0 && <em>{ch.map(y => `${y.who}, ${y.why}`).join(" · ")}</em>}
          {x?.note && <em className="n">{x.note}</em>}
          {x?.served && <em className="ok"><Icon n="check" c="xs" w="b" />Servido</em>}
        </button>; })}</div>
    </div>)}
  </div>;
}

/* ---------- Elegir el plato de una comida ---------- */
export function PlatoSheet({ res, fecha, comida }) {
  const { S, act, closeSheet, openSheet } = useMC();
  const r = S.reservas.find(x => x.id === res);
  const actual = S.menuPlan?.[res]?.[`${fecha}|${comida}`];
  const [sel, setSel] = useState(actual?.receta || ""), [nota, setNota] = useState(actual?.note || "");
  const [abrir, setAbrir] = useState(!!actual?.opts), [ops, setOps] = useState(actual?.opts || []);
  const tocar = id => abrir ? setOps(v => v.includes(id) ? v.filter(y => y !== id) : v.length >= 4 ? v : [...v, id]) : setSel(id);
  const [q, setQ] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!r) return <p className="sec-f">Esta reserva ya no está.</p>;
  const rcAct = actual?.receta && (S.recetas || []).find(y => y.id === actual.receta);
  if (actual?.served) return <div className="form">
    <p className="sec-f" style={{ marginTop: 0 }}>{COMIDAS[comida]} del {diaLargo(fecha)} · {r.people} personas</p>
    <div className="group"><div className="row"><span className="grow"><span className="t">{rcAct?.name || "Plato"}</span><span className="st">Servido. Lo usado ya salió del inventario de cocina y no se puede cambiar.</span></span><Icon n="check" c="s" w="b" /></div></div>
    {actual.note && <p className="sec-f">{actual.note}</p>}
  </div>;
  const lista = (S.recetas || []).filter(x => x.active && x.meal === comida && (!q || x.name.toLowerCase().includes(q.toLowerCase())))
    .map(x => ({ x, ch: choques(S, r, x) })).sort((a, b) => (a.ch.length > 0) - (b.ch.length > 0) || a.x.name.localeCompare(b.x.name));
  const gente = comensales(S, r).filter(p => p.alerg || p.no);
  const guardar = async (rid = sel, conOps = false) => { setErr(""); setBusy(true);
    const e = await act(a => a.ponerPlato(conOps ? { reserva_id: res, fecha, comida, opciones: ops, nota: nota.trim() } : { reserva_id: res, fecha, comida, receta_id: rid || "", nota: rid ? nota.trim() : "" }),
      conOps ? "Opciones guardadas" : rid ? "Plato guardado" : "Plato quitado");
    setBusy(false); if (e) setErr(e); else closeSheet(); };
  return <form className="form" onSubmit={e => { e.preventDefault();
    if (abrir) { if (ops.length < 2) return setErr("Marca entre 2 y 4 platos para que elijan."); return guardar(null, true); }
    if (!sel) return setErr("Elige un plato."); guardar(); }}>
    <p className="sec-f" style={{ marginTop: 0 }}>{COMIDAS[comida]} del {diaLargo(fecha)} · {r.people} personas</p>
    {gente.length > 0 && <div className="note" style={{ margin: 0 }}><Icon n="alert" c="s" w="f" /><span>{gente.map(p => [p.name, p.alerg && `alergia a ${p.alerg}`, p.no && `no le gusta ${p.no}`].filter(Boolean).join(", ")).join(". ")}</span></div>}
    {rcAct && (abrir ? !!actual?.opts : sel === actual.receta) && fecha <= TODAY && <Servir r={r} fecha={fecha} comida={comida} rc={rcAct} chosen={actual?.chosen} />}
    {actual?.opts && <p className="sec-f" style={{ margin: 0 }}>{(() => { const el = eleccion(S, { ...actual, fecha }); return el.estado === "elegido" ? `El huésped eligió: ${el.txt}.` : el.estado === "vencio" ? "No eligieron a tiempo: va la primera opción. Puedes cambiarla." : "Esperando que el huésped elija en «Mi reserva»."; })()}</p>}
    <section className="sec"><button type="button" className="row press me-sw" role="switch" aria-checked={abrir} onClick={() => { setAbrir(v => !v); setErr(""); if (!abrir && !ops.length && sel) setOps([sel]); }}>
      <span className="grow"><span className="t">Que el huésped elija</span><span className="st">{abrir ? "Marca de 2 a 4 platos. La primera que marques es la que va si no eligen." : "Lo escoge en «Mi reserva» cuando Dirección apruebe el menú"}</span></span>
      <span className={`me-tg ${abrir ? "on" : ""}`} aria-hidden="true" /></button></section>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="plQ">Buscar</label><input id="plQ" className="field-in" value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre del plato" /></div></div></section>
    <section className="sec"><div className="group me-pick" role={abrir ? "group" : "radiogroup"} aria-label={abrir ? "Opciones para elegir" : "Plato"}>
      {lista.length === 0 && <div className="row"><span className="st">No hay platos de {COMIDAS[comida].toLowerCase()} en el recetario.</span></div>}
      {lista.map(({ x, ch }) => <button key={x.id} type="button" role={abrir ? "checkbox" : "radio"} aria-checked={abrir ? ops.includes(x.id) : sel === x.id} className={`row press ${ch.some(y => y.grave) ? "bad" : ""}`} onClick={() => tocar(x.id)}>
        <span className="grow"><span className="t">{x.name}</span><span className="st">{[x.desc, x.alerg.map(k => ALERG[k]?.name).join(", ")].filter(Boolean).join(" · ")}</span>
          {ch.length > 0 && <span className="me-ch">Ojo: {ch.map(y => `${y.who}, ${y.why}`).join(" · ")}</span>}</span>
        {abrir ? ops.includes(x.id) && <span className="me-n">{ops.indexOf(x.id) + 1}</span> : sel === x.id && <Icon n="check" c="s" w="b" />}</button>)}
    </div>
      <p className="sec-f"><button type="button" className="link-btn" onClick={() => openSheet("receta", { meal: comida })}>Agregar un plato nuevo al recetario</button></p></section>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="plN">Nota</label><input id="plN" className="field-in" value={nota} maxLength={120} onChange={e => setNota(e.target.value)} placeholder="Ej.: sin cebolla para Ana" /></div></div></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : "Guardar"}</button>
      {actual?.receta && <button className="btn plain press" type="button" disabled={busy} onClick={() => guardar("")}>Quitar plato</button>}</div>
  </form>;
}

// «Servido»: propone lo que lleva el plato para esta cantidad de personas; cocina corrige lo que se usó de verdad.
function Servir({ r, fecha, comida, rc, chosen }) {
  const { S, act, closeSheet } = useMC();
  // Lo que lleva cada plato servido, por la gente que lo comió (lo elegido por el huésped, o todos con el plato).
  const platos = chosen ? chosen.map(e => ({ rc: (S.recetas || []).find(y => y.id === e.receta_id), n: e.cuantos })).filter(p => p.rc) : [{ rc, n: Math.max(r.people, 1) }];
  const sum = {}; platos.forEach(p => (p.rc.ing || []).forEach(i => { if (i.item_id && (S.inv || []).some(y => y.id === i.item_id)) sum[i.item_id] = (sum[i.item_id] || 0) + (+i.cantidad || 0) * p.n / 4; }));
  const ligados = Object.keys(sum).map(item_id => ({ item_id }));
  const [q, setQ] = useState(() => Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, String(Math.round(v * 100) / 100).replace(".", ",")])));
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const servir = async () => { setErr("");
    const usos = ligados.map(i => ({ item_id: i.item_id, cantidad: num(q[i.item_id]) }));
    if (usos.some(u => Number.isNaN(u.cantidad) || u.cantidad < 0)) return setErr("Revisa las cantidades.");
    setBusy(true); const e = await act(a => a.servirPlato({ reserva_id: r.id, fecha, comida, usos: usos.filter(u => u.cantidad > 0) }), "Servido: el inventario quedó al día");
    setBusy(false); if (e) setErr(e); else closeSheet(); };
  return <section className="sec me-serve"><div className="sec-h">¿Ya se sirvió {chosen ? COMIDAS[comida].toLowerCase() : rc.name}?</div>
    {ligados.length > 0 ? <div className="group">{ligados.map(i => { const it = S.inv.find(y => y.id === i.item_id);
      return <div key={i.item_id} className="row"><label className="k" htmlFor={`sv${i.item_id}`}>{it.name}<small className="st"> · hay {String(it.qty).replace(".", ",")} {it.unit}</small></label>
        <span className="me-sq"><input id={`sv${i.item_id}`} className="field-in money" inputMode="decimal" value={q[i.item_id]} onChange={e => setQ(v => ({ ...v, [i.item_id]: e.target.value }))} /><span className="me-unit">{it.unit}</span></span></div>; })}</div>
      : <p className="sec-f">Este plato no tiene ingredientes unidos al inventario, así que no baja nada.</p>}
    <Err msg={err} />
    <div className="btns"><button type="button" className="btn plain press" disabled={busy} onClick={servir}><Icon n="check" w="b" />{busy ? "Guardando…" : "Marcar servido"}</button></div>
    {ligados.length > 0 && <p className="sec-f">Sale del inventario de cocina, ligado a esta estadía. Corrige si se usó más o menos.</p>}
  </section>;
}

/* ---------- Recetario (Cocina → Recetario) ---------- */
export function Recetario() {
  const { S, role, openSheet } = useMC();
  const [meal, setMeal] = useState("desayuno"), [q, setQ] = useState("");
  if (!S.recetas) return <Empty icon="cocina">El recetario aparece cuando se aplique la actualización de la base de datos.</Empty>;
  const edit = editaMenu(role);
  const lista = S.recetas.filter(x => x.active && x.meal === meal && (!q || x.name.toLowerCase().includes(q.toLowerCase())));
  return <>
    <section className="sec"><Seg value={meal} onChange={setMeal} label="Comida" options={ORDEN.map(c => [c, COMIDAS[c]])} /></section>
    <section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="rcQ">Buscar</label><input id="rcQ" className="field-in" value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre del plato" /></div></div></section>
    <section className="sec"><div className="sec-h"><h2>{COMIDAS[meal]}</h2>{edit && <button type="button" className="btn small press" onClick={() => openSheet("receta", { meal })}><Icon n="plus" w="b" />Plato</button>}</div>
      <div className="group">{lista.length ? lista.map(x => <button key={x.id} type="button" className="row press" disabled={!edit} onClick={() => openSheet("receta", { id: x.id })}>
        <span className="grow"><span className="t">{x.name}</span><span className="st">{[x.desc, x.alerg.length ? x.alerg.map(k => ALERG[k]?.name).join(", ") : "", x.ing.length ? `${x.ing.length} ingredientes` : "sin ingredientes"].filter(Boolean).join(" · ")}</span></span>
        {edit && <Icon n="chev" c="s" />}</button>) : <div className="row"><span className="st">Todavía no hay platos aquí.</span></div>}</div></section>
    <Reglas />
  </>;
}

// Qué comidas lleva cada día. Las ve todo cocina; las cambia Dirección.
function Reglas() {
  const { S, role, act } = useMC();
  const dir = role === "direccion";
  const DIAS = [["llegada", "Día de llegada"], ["medio", "Días completos"], ["salida", "Día de salida"]];
  const toggle = (plan, dia, c) => { const cur = S.menuRules?.[plan]?.[dia] || []; const next = cur.includes(c) ? cur.filter(x => x !== c) : [...cur, c];
    act(a => a.guardarReglaMenu(plan, dia, ORDEN.filter(x => next.includes(x))), null); };
  return <section className="sec"><div className="sec-h"><h2>Comidas de cada día</h2></div>
    {["esencial", "plena"].map(plan => <div key={plan} className="group me-reg"><div className="row"><span className="t">{PLAN[plan].name}</span></div>
      {DIAS.map(([d, l]) => <div key={d} className="row"><span className="k">{l}</span><span className="me-regc">{ORDEN.map(c => { const on = (S.menuRules?.[plan]?.[d] || []).includes(c);
        return dir ? <button key={c} type="button" className="chip press" aria-pressed={on} onClick={() => toggle(plan, d, c)}>{COMIDAS[c]}</button> : on ? <span key={c} className="tag">{COMIDAS[c]}</span> : null; })}
        {!dir && !(S.menuRules?.[plan]?.[d] || []).length && <span className="st">Ninguna</span>}</span></div>)}
    </div>)}
    <p className="sec-f">{dir ? "Toca una comida para ponerla o quitarla. Aplica a todas las estadías." : "Esto lo decide Dirección."}</p></section>;
}

const num = v => { const s = String(v ?? "").trim(); if (!s) return null; const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s); return isNaN(n) ? NaN : n; };
const UNI = ["g", "kg", "ml", "litro", "unidad", "taza", "cucharada", "al gusto"];

export function RecetaSheet({ id, meal }) {
  const { S, act, closeSheet } = useMC();
  const x = id && (S.recetas || []).find(y => y.id === id);
  const [f, setF] = useState(() => ({ nombre: x?.name || "", desc: x?.desc || "", comida: x?.meal || meal || "desayuno", alerg: x?.alerg || [],
    ing: (x?.ing || []).map((i, k) => ({ k, item: i.item_id || "", nombre: i.nombre, cantidad: i.cantidad == null ? "" : String(i.cantidad).replace(".", ","), unidad: i.unidad || "g" })) }));
  const inv = (S.inv || []).filter(i => i.area === "cocina");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = ch => setF(v => ({ ...v, ...ch }));
  const upd = (k, ch) => set({ ing: f.ing.map(i => i.k === k ? { ...i, ...ch } : i) });
  const submit = async e => { e.preventDefault(); setErr("");
    if (f.nombre.trim().length < 2) return setErr("Escribe el nombre del plato.");
    const ing = f.ing.filter(i => i.item || i.nombre.trim() || String(i.cantidad).trim());
    if (ing.some(i => !i.item && i.nombre.trim().length < 2)) return setErr("Cada ingrediente necesita nombre.");
    if (ing.some(i => Number.isNaN(num(i.cantidad)) || num(i.cantidad) < 0)) return setErr("Revisa las cantidades.");
    setBusy(true);
    const e2 = await act(a => a.guardarReceta({ id: x?.id, nombre: f.nombre.trim(), descripcion: f.desc.trim(), comida: f.comida, alergenos: f.alerg,
      ingredientes: ing.map(i => i.item ? { item_id: i.item, cantidad: num(i.cantidad) } : { nombre: i.nombre.trim(), cantidad: num(i.cantidad), unidad: i.unidad }) }), x ? "Plato guardado" : "Plato agregado");
    setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  const desactivar = async () => { setBusy(true); const e2 = await act(a => a.guardarReceta({ id: x.id, activa: false }), "Plato quitado del recetario"); setBusy(false); if (e2) setErr(e2); else closeSheet(); };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><Seg value={f.comida} onChange={v => set({ comida: v })} label="Comida" options={ORDEN.map(c => [c, COMIDAS[c]])} /></section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="rcN">Nombre</label><input id="rcN" className="field-in" value={f.nombre} maxLength={60} onChange={e => set({ nombre: e.target.value })} placeholder="Ej.: Pabellón criollo" /></div>
      <div className="row"><label className="k" htmlFor="rcD">Descripción</label><input id="rcD" className="field-in" value={f.desc} maxLength={160} onChange={e => set({ desc: e.target.value })} placeholder="Sale en el PDF del huésped" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Lleva</div>
      <div className="chips" role="group" aria-label="Alérgenos">{Object.entries(ALERG).map(([k, a]) => { const on = f.alerg.includes(k);
        return <button key={k} type="button" className="chip press" aria-pressed={on} onClick={() => set({ alerg: on ? f.alerg.filter(y => y !== k) : [...f.alerg, k] })}>{a.name}</button>; })}</div>
      <p className="sec-f">Con esto el panel avisa si alguien de la estadía es alérgico.</p></section>
    <section className="sec"><div className="sec-h">Ingredientes para 4 personas <span className="gx-req">opcional</span></div>
      {f.ing.map(i => { const it = i.item && inv.find(y => y.id === i.item);
        return <div key={i.k} className="group me-ing"><div className={`row ${it ? "lk" : "nl"} ${inv.length ? "" : "ni"}`}>
        {inv.length > 0 && <select className="field-in s" aria-label="Del inventario de cocina" value={i.item} onChange={e => { const y = inv.find(z => z.id === e.target.value); upd(i.k, y ? { item: y.id, nombre: y.name, unidad: y.unit } : { item: "" }); }}>
          <option value="">Otro (no está en el inventario)</option>{inv.map(y => <option key={y.id} value={y.id}>{y.name}</option>)}</select>}
        {!it && <input className="field-in n" aria-label="Ingrediente" value={i.nombre} maxLength={50} onChange={e => upd(i.k, { nombre: e.target.value })} placeholder="Ingrediente" />}
        <input className="field-in money q" aria-label="Cantidad" inputMode="decimal" value={i.cantidad} onChange={e => upd(i.k, { cantidad: e.target.value })} placeholder="0" />
        {it ? <span className="me-unit u">{it.unit}</span> : <select className="field-in u" aria-label="Unidad" value={i.unidad} onChange={e => upd(i.k, { unidad: e.target.value })}>{UNI.map(u => <option key={u}>{u}</option>)}</select>}
        <button type="button" className="btn small plain press x" aria-label={`Quitar ${i.nombre || "ingrediente"}`} onClick={() => set({ ing: f.ing.filter(y => y.k !== i.k) })}><Icon n="close" c="s" /></button>
      </div></div>; })}
      <button type="button" className="btn small plain press" onClick={() => set({ ing: [...f.ing, { k: Date.now(), item: "", nombre: "", cantidad: "", unidad: "g" }] })}><Icon n="plus" w="b" />Ingrediente</button>
      <p className="sec-f">Con el menú aprobado, lo que falta va solo a Compras. Lo que está en el inventario de cocina se resta de lo que hay y, al servir, se descuenta.{inv.length ? "" : " Para unirlos, primero agrega los artículos en Inventario → Cocina."}</p></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : x ? "Guardar" : "Agregar plato"}</button>
      {x && <button className="btn plain press" type="button" disabled={busy} onClick={desactivar}>Quitar del recetario</button>}</div>
  </form>;
}

/* ---------- Ver el menú: Dirección aprueba o devuelve; todos descargan el PDF si está aprobado ---------- */
export function MenuEstadiaSheet({ res }) {
  const { S, role, act } = useMC();
  const [nota, setNota] = useState(""), [dev, setDev] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const r = S.reservas.find(x => x.id === res);
  if (!r) return <p className="sec-f">Esta reserva ya no está.</p>;
  if (!S.recetas) return <p className="sec-f">El menú de la estadía aparece cuando se aplique la actualización de la base de datos.</p>;
  const g = S.guests[r.g] || {};
  const st = estadoMenu(S, r.id);
  const plan = S.menuPlan?.[r.id] || {};
  const dias = diasMenu(S, r).map(d => ({ ...d, items: d.comidas.map(c => { const x = plan[`${d.fecha}|${c}`]; const rc = x?.receta && S.recetas.find(y => y.id === x.receta);
    const el = x?.opts && eleccion(S, { ...x, fecha: d.fecha });
    return { comida: c, rc, x, el, note: x?.note || "", ch: choques(S, r, rc) }; }) }));
  const alertas = dias.flatMap(d => d.items.filter(i => i.ch.some(y => y.grave)).map(i => `${fdate(d.fecha)}, ${COMIDAS[i.comida].toLowerCase()}: ${i.ch.filter(y => y.grave).map(y => `${y.who} (${y.why})`).join(", ")}`));
  const aprobar = async () => { setErr(""); setBusy(true); const e = await act(a => a.aprobarMenu(r.id), "Menú aprobado"); setBusy(false); if (e) setErr(e); };
  const devolver = async () => { setErr(""); if (nota.trim().length < 3) return setErr("Escribe qué hay que cambiar."); setBusy(true);
    const e = await act(a => a.devolverMenu(r.id, nota.trim()), "Menú devuelto a Cocina"); setBusy(false); if (e) setErr(e); else { setDev(false); setNota(""); } };
  const pdf = { nombre: g.name || "Huésped", plan: PLAN[r.plan]?.name || "", personas: r.people, llegada: r.in, salida: r.out,
    dias: dias.map(d => ({ fecha: d.fecha, items: d.items.filter(i => i.rc).map(i => i.el?.estado === "elegido" ? { comida: COMIDAS[i.comida], plato: i.el.txt, desc: "Elegido por ustedes" }
      : i.el?.estado === "abierta" ? { comida: COMIDAS[i.comida], plato: `A elegir: ${i.x.opts.map(id => nombreDe(S, id)).join(", ").replace(/, ([^,]*)$/, " o $1")}`, desc: "Elígelo en «Mi reserva»" }
      : { comida: COMIDAS[i.comida], plato: i.rc.name, desc: i.rc.desc }) })).filter(d => d.items.length) };
  return <div className="form">
    <div className="me-top"><Estado S={S} id={r.id} /><span className="me-cnt">{g.name} · {r.people} personas · {PLAN[r.plan]?.short}</span></div>
    {st === "devuelto" && S.menuSt?.[r.id]?.note && <div className="note" style={{ margin: 0 }}><Icon n="alert" c="s" w="f" /><span><b>Devuelto:</b> {S.menuSt[r.id].note}</span></div>}
    {alertas.length > 0 && <div className="note" style={{ margin: 0, background: "var(--danger-bg)", color: "var(--danger)" }}><Icon n="alert" c="s" w="f" /><span><b>Ojo con las alergias.</b> {alertas.join(". ")}</span></div>}
    {dias.map(d => <section key={d.fecha} className="sec"><div className="sec-h">{diaLargo(d.fecha)}</div><div className="group">
      {d.items.map(i => <div key={i.comida} className="row"><span className="k">{COMIDAS[i.comida]}</span><span className="grow" style={{ textAlign: "right" }}>
        <span className="t">{i.el?.estado === "elegido" ? i.el.txt : i.rc ? i.rc.name : "Sin elegir"}</span>{(i.note || i.ch.length > 0 || i.el) && <span className="st">{[i.el && (i.el.estado === "elegido" ? "lo eligió el huésped" : i.el.estado === "vencio" ? "no eligieron: va la primera" : `eligen entre ${i.el.txt}`), i.note, ...i.ch.map(y => `${y.who}, ${y.why}`)].filter(Boolean).join(" · ")}</span>}</span></div>)}
    </div></section>)}
    {S.menus[r.id] && <section className="sec"><div className="sec-h">Notas del menú</div><p className="sec-f" style={{ whiteSpace: "pre-wrap" }}>{S.menus[r.id]}</p></section>}
    <Err msg={err} />
    {role === "direccion" && st === "por_aprobar" && !dev && <div className="btns"><button type="button" className="btn press" disabled={busy} onClick={aprobar}><Icon n="check" w="b" />Aprobar</button>
      <button type="button" className="btn plain press" disabled={busy} onClick={() => setDev(true)}>Devolver con nota</button></div>}
    {dev && <><section className="sec"><div className="group"><div className="row"><label className="k" htmlFor="meD">Qué cambiar</label><input id="meD" className="field-in" value={nota} maxLength={200} onChange={e => setNota(e.target.value)} placeholder="Ej.: el sábado cambia el ceviche" autoFocus /></div></div></section>
      <div className="btns"><button type="button" className="btn press" disabled={busy} onClick={devolver}>Devolver a Cocina</button><button type="button" className="btn plain press" onClick={() => setDev(false)}>Cancelar</button></div></>}
    {st === "aprobado" && pdf.dias.length > 0 && <EstadiaPdf d={pdf} />}
    {st !== "aprobado" && <p className="sec-f">El PDF para el huésped sale cuando Dirección apruebe el menú.</p>}
  </div>;
}
