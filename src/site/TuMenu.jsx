import { useState } from "react";

// «Tu menú» en Mi reserva (spec docs/specs/menu-estadia.md, parte 3).
// Llega solo con el menú aprobado. En las comidas abiertas el huésped reparte a su gente
// entre las opciones hasta las 6 PM del día anterior (hora de Venezuela).
// Los nombres de los platos vienen del recetario, en español.

const TX = {
  es: {
    title: "Tu", em: "menú", lead: n => `Lo prepara la cocina para ustedes ${n}. Donde dice «Elige», escoge antes del plazo.`,
    comidas: { desayuno: "Desayuno", almuerzo: "Almuerzo", cena: "Cena", postre: "Postre" },
    elige: "Elige", hasta: "hasta el", a6: "a las 6 PM", menos: "Una persona menos para", mas: "Una persona más para",
    de: "de", personas: "personas", guardar: "Guardar mi elección", guardando: "Guardando…", guardado: "¡Listo! Guardamos tu elección.",
    reparte: n => `Reparte a las ${n} personas entre las opciones.`, elegidoPor: "Elegido por ustedes", cocina: "Lo elige la cocina",
    lleva: "lleva", sinConexion: "No pudimos guardar. Revisa tu internet y vuelve a probar.",
    al: { mariscos: "mariscos", pescado: "pescado", lacteos: "lácteos", gluten: "gluten", huevo: "huevo", frutos_secos: "maní o frutos secos", cerdo: "cerdo", picante: "picante" },
    cambiar: "Puedes cambiarla hasta el plazo."
  },
  en: {
    title: "Your", em: "menu", lead: n => `Our kitchen prepares it for your group of ${n}. Where it says “Choose”, pick before the deadline.`,
    comidas: { desayuno: "Breakfast", almuerzo: "Lunch", cena: "Dinner", postre: "Dessert" },
    elige: "Choose", hasta: "by", a6: "at 6 PM", menos: "One fewer for", mas: "One more for",
    de: "of", personas: "guests", guardar: "Save my choice", guardando: "Saving…", guardado: "Done! We saved your choice.",
    reparte: n => `Split all ${n} guests among the options.`, elegidoPor: "Chosen by you", cocina: "Our kitchen will choose",
    lleva: "contains", sinConexion: "We couldn't save. Check your internet and try again.",
    al: { mariscos: "shellfish", pescado: "fish", lacteos: "dairy", gluten: "gluten", huevo: "egg", frutos_secos: "peanuts or nuts", cerdo: "pork", picante: "spicy" },
    cambiar: "You can change it until the deadline."
  }
};

export default function TuMenu({ lang, menu, personas, elegir }) {
  const t = TX[lang] || TX.es;
  const locale = lang === "en" ? "en-US" : "es-VE";
  if (!Array.isArray(menu) || !menu.length) return null;
  const dia = s => { const x = new Date(s + "T00:00:00Z").toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }); return x.charAt(0).toUpperCase() + x.slice(1); };
  const plazo = iso => new Date(iso).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "America/Caracas" });
  const dias = [...new Set(menu.map(m => m.fecha))];
  const lleva = a => a?.length ? <span className="tm-al">{t.lleva} {a.map(k => t.al[k] || k).join(", ")}</span> : null;
  return (
    <article className="mr-card tm">
      <h3 className="tm-title">{t.title} <em>{t.em}</em></h3>
      <p>{t.lead(personas)}</p>
      {dias.map(f => <section key={f} className="tm-day">
        <h4>{dia(f)}</h4>
        {menu.filter(m => m.fecha === f).map(m => m.abierta
          ? <Abierta key={m.comida} t={t} m={m} personas={personas} plazo={plazo(m.cierra)} lleva={lleva} elegir={elegir} />
          : <div key={m.comida} className="tm-it"><span className="tm-c">{t.comidas[m.comida]}</span><div>
              {Array.isArray(m.elegido) && m.elegido.length
                ? <><div className="tm-p">{m.elegido.map(e => `${(m.opciones || []).find(o => o.id === e.receta_id)?.nombre || ""} ×${e.cuantos}`).join(" · ")}</div><div className="tm-ok">{t.elegidoPor}</div></>
                : <><div className="tm-p">{m.plato?.nombre}</div>{m.plato?.descripcion && <div className="tm-d">{m.plato.descripcion}</div>}{lleva(m.plato?.alergenos)}{m.opciones && <div className="tm-d">{t.cocina}</div>}</>}
            </div></div>)}
      </section>)}
    </article>
  );
}

function Abierta({ t, m, personas, plazo, lleva, elegir }) {
  const ini = () => Object.fromEntries(m.opciones.map(o => [o.id, (m.elegido || []).find(e => e.receta_id === o.id)?.cuantos || 0]));
  const [q, setQ] = useState(ini);
  const [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const total = Object.values(q).reduce((s, n) => s + n, 0);
  const mover = (id, d) => { setMsg(""); setErr(""); setQ(v => ({ ...v, [id]: Math.max(0, Math.min(personas, v[id] + d)) })); };
  const guardar = async () => {
    if (total !== personas) { setErr(t.reparte(personas)); return; }
    setBusy(true); setErr("");
    try {
      const r = await elegir(m.fecha, m.comida, m.opciones.map(o => ({ receta_id: o.id, cuantos: q[o.id] })));
      if (r?.ok) setMsg(t.guardado); else setErr(r?.error || t.sinConexion);
    } catch { setErr(t.sinConexion); }
    setBusy(false);
  };
  return (
    <div className="tm-open">
      <div className="tm-oh"><b>{t.comidas[m.comida]} · {t.elige}</b><small>{t.hasta} {plazo}, {t.a6}</small></div>
      {m.opciones.map(o => <div key={o.id} className="tm-op">
        <div><div className="tm-p">{o.nombre}</div>{o.descripcion && <div className="tm-d">{o.descripcion}</div>}{lleva(o.alergenos)}</div>
        <div className="tm-ct">
          <button type="button" onClick={() => mover(o.id, -1)} disabled={!q[o.id]} aria-label={`${t.menos} ${o.nombre}`}>−</button>
          <span aria-live="polite">{q[o.id]}</span>
          <button type="button" onClick={() => mover(o.id, 1)} disabled={total >= personas} aria-label={`${t.mas} ${o.nombre}`}>+</button>
        </div>
      </div>)}
      <p className={`tm-tot ${total === personas ? "ok" : ""}`}>{total} {t.de} {personas} {t.personas}</p>
      <p className="tm-msg" role="status">{err ? <span className="tm-err">{err}</span> : msg ? <span className="tm-ok">{msg} {t.cambiar}</span> : null}</p>
      <button type="button" className="btn btn-primary" onClick={guardar} disabled={busy}>{busy ? t.guardando : t.guardar}</button>
    </div>
  );
}
