import { useEffect, useState } from "react";
import "./site.css";
import { usePrefs, PageHeader, PageFooter, EMAIL, WA_URL } from "./shared.jsx";
import { PATHS } from "./paths.js";
import { T } from "./i18n.js";
import { leerCotizacion } from "../lib/api.js";
import { NOTAS_CORTAS } from "../lib/cotizacion.js";

// La cotización completa (/cotizacion?c=<id>): a esta página lleva el QR de la cotización de una hoja.
// Muestra lo de esa cotización (fechas, personas, precio por noche, lo que incluye el plan) con fotos.
// El enlace usa el id interno de la cotización: no se puede adivinar con el código COT-.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN = { esencial: { n: "Esencial", k: "p1" }, plena: { n: "Plena", k: "p2" } };
const FOTOS = [["piscina-casa", "La piscina frente al mar"], ["sala-frente-al-mar", "La sala frente al mar"], ["hab-maracuya", "Habitación Maracuyá"], ["comedor-exterior", "El comedor bajo la pérgola"]];
const money = n => "$" + Number(n || 0).toLocaleString("es-VE", { maximumFractionDigits: 2 });
const fecha = s => new Date(s + "T00:00:00Z").toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const corta = s => new Date(s + "T00:00:00Z").toLocaleDateString("es-VE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default function Cotizacion() {
  const id = typeof location !== "undefined" ? new URLSearchParams(location.search).get("c") || "" : "";
  const p = usePrefs("es");
  const w = T.es;
  const [d, setD] = useState(null); const [status, setStatus] = useState("loading");
  useEffect(() => { document.title = "Tu cotización · Casa Maracuyá"; }, []);
  useEffect(() => {
    if (!UUID.test(id)) { setStatus("invalid"); return; }
    leerCotizacion(id).then(r => { if (!r) setStatus("invalid"); else { setD(r); setStatus("ok"); } }).catch(() => setStatus("invalid"));
  }, [id]);

  const planes = d ? Object.keys(d.totales || {}).filter(k => PLAN[k]) : [];
  const both = planes.length > 1;
  // Cómo se armó el precio en la cotización (tarifa base + adicionales); las cotizaciones viejas no lo traen.
  const arm = d?.armado && Object.keys(d.armado.desglose || {}).length ? d.armado : null;
  const wa = d ? `${WA_URL}?text=${encodeURIComponent(`¡Hola! Quiero reservar con la cotización ${d.codigo}${d.llegada ? ` (${corta(d.llegada)})` : ""}.`)}` : WA_URL;

  return (
    <>
      <PageHeader {...p} />
      <main className="cot-page linen">
        <div className="wrap">
          {status === "loading" && <p className="receipt-msg" role="status">Cargando tu cotización…</p>}
          {status === "invalid" && <div className="legal-ask"><div><h2>Esta cotización no está disponible</h2><p>Puede que el enlace esté incompleto. Escríbenos y te la enviamos de nuevo.</p></div>
            <div className="ctas"><a className="btn btn-primary" href={WA_URL} target="_blank" rel="noopener noreferrer">WhatsApp</a><a className="btn btn-ghost" href={`mailto:${EMAIL}`}>{EMAIL}</a></div></div>}
          {status === "ok" && d && <>
            <header className="cot-hero">
              <p className="eyebrow">Cotización {d.codigo} · válida hasta el {corta(d.vence)}</p>
              <h1>Tu estadía en <em>Casa Maracuyá</em></h1>
              <p className="lede">Preparada para <b>{d.nombre}</b>.</p>
              {d.vencida && <p className="cot-vencida">Esta cotización ya venció. Escríbenos y te la actualizamos con las fechas que tengamos libres.</p>}
            </header>

            <div className="cot-fotos">{FOTOS.map(([f, alt]) => <img key={f} src={`/fotos/${f}.webp`} alt={alt} loading="lazy" />)}</div>

            <section className="cot-card">
              <dl className="rc-stay">
                {d.llegada && <div><dt>Llegada</dt><dd>{fecha(d.llegada)}<small>desde las 3:00 PM</small></dd></div>}
                {d.salida && <div><dt>Salida</dt><dd>{fecha(d.salida)}<small>hasta las 11:00 AM</small></dd></div>}
                <div><dt>Noches</dt><dd>{d.noches}</dd></div>
                {d.personas > 0 && <div><dt>Huéspedes</dt><dd>{d.personas}{d.bebes > 0 && <small>+ {d.bebes} {d.bebes === 1 ? "bebé" : "bebés"} sin costo</small>}</dd></div>}
              </dl>
            </section>

            <section className="cot-card">
              <h2>Cómo se arma <em>el precio</em></h2>
              {arm && <>
                {arm.moneda && <p className="cot-moneda">{arm.moneda}</p>}
                <div className={`cot-arma ${both ? "dos" : ""}`}>{planes.map(k => <div key={k}>
                  <p className="eyebrow">Experiencia {PLAN[k].n}</p>
                  {(arm.desglose?.[k] || []).map(([txt, v, det], i) => <div key={i} className="cot-linea"><span>{txt}{det && <small>{det}</small>}</span><b>{money(v)}</b></div>)}
                  <div className="cot-linea tot"><span>Total Experiencia {PLAN[k].n}</span><b>{money(d.totales[k])}</b></div>
                </div>)}</div>
                <p className="eyebrow cot-nxn">Noche por noche</p>
              </>}
              <table className="cot-tabla">
                <thead><tr><th scope="col">Noche</th>{planes.map(k => <th key={k} scope="col">{PLAN[k].n}</th>)}</tr></thead>
                <tbody>{(d.detalle || []).map((n, i) => <tr key={i}><th scope="row">{n.noche}</th>{planes.map(k => <td key={k}>{n[k] != null ? money(n[k]) : "—"}</td>)}</tr>)}</tbody>
                <tfoot><tr><th scope="row">Total · {d.noches} {d.noches === 1 ? "noche" : "noches"}</th>{planes.map(k => <td key={k}>{money(d.totales[k])} <small>USD</small></td>)}</tr></tfoot>
              </table>
              {d.notas && <div className="cot-notas">{d.notas.split("\n").filter(Boolean).map((x, i) => <p key={i}>{x}</p>)}</div>}
            </section>

            <section className="cot-card">
              <h2>Qué <em>incluye</em></h2>
              <div className={`cot-inc ${both ? "dos" : ""}`}>{planes.map(k => { const pk = PLAN[k].k;
                return <div key={k}><p className="eyebrow">{w[`${pk}.title`]}</p><h3>{w[`${pk}.sub`]}</h3>
                  <ul>{["l1", "l2", "l3", "l4"].map(l => w[`${pk}.${l}`] && <li key={l}>{w[`${pk}.${l}`]}</li>)}</ul>
                  {w[`${pk}.out`] && <small>{w[`${pk}.out`]}</small>}</div>; })}</div>
              <p className="cot-sub">{both ? "En los dos" : "Además"}: {w["inc.d4"].charAt(0).toLowerCase() + w["inc.d4"].slice(1)}</p>
            </section>

            <section className="cot-card">
              <h2>Antes de <em>reservar</em></h2>
              <div className="cot-notas4">{NOTAS_CORTAS.map(([t, x]) => <div key={t}><p className="eyebrow">{t}</p><p>{x}</p></div>)}</div>
            </section>

            <div className="legal-ask">
              <div><h2>¿Reservamos?</h2><p>Escríbenos con tu código {d.codigo} y te enviamos los datos de pago.</p></div>
              <div className="ctas"><a className="btn btn-primary" href={wa} target="_blank" rel="noopener noreferrer">Reservar por WhatsApp</a>
                <a className="btn btn-ghost" href={PATHS.normas.es}>Normas de la casa</a></div>
            </div>
          </>}
        </div>
      </main>
      <PageFooter t={p.t} lang={p.lang} />
    </>
  );
}
