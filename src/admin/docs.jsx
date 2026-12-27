import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import "./docs.css";
import { useMC, Icon, Seg } from "./ui.jsx";
import { TODAY, fdate, MES, MESL, DIA, DIAL, PLAN, ROLES, parse, addDays, diff, season, rateKind, rateKey, rateKeyIn, can, cupo, ocupadas, frange, normCot, cotCorto, BASE_GUESTS, MIN_ALTA } from "./util.js";
import { useNavigate } from "react-router-dom";
import { presupuestoDe } from "./presupuesto.jsx";
import { T as WEB } from "../site/i18n.js";
import { NORMAS } from "../site/normas-data.js";
import { WHATSAPP, EMAIL } from "../lib/contacto.js";
// +58 424 221 5166
const WA_TXT = `+${WHATSAPP.slice(0, 2)} ${WHATSAPP.slice(2, 5)} ${WHATSAPP.slice(5, 8)} ${WHATSAPP.slice(8)}`;
import { METODOS } from "./util.js";
import RangoFechas from "../lib/RangoFechas.jsx";
import { CotizarBs } from "./bs.jsx";
import { NOTAS_CORTAS, NORMAS_URL, cotizacionUrl, qrDataUri } from "../lib/cotizacion.js";

// Hojas imprimibles del panel: el menú de Cocina y el presupuesto de Dirección.
// Siguen las plantillas aprobadas (A4, marco doble, sol en el horizonte).
// «Descargar PDF» usa la impresión del navegador, igual que el comprobante.

/* =================== Base: fuentes, vista previa e impresión =================== */
const FONTS = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..600&family=Outfit:wght@300;400;500;600&display=swap";
function useDocFonts() {
  useEffect(() => {
    if (document.getElementById("doc-fonts")) return;
    const l = document.createElement("link"); l.id = "doc-fonts"; l.rel = "stylesheet"; l.href = FONTS; document.head.appendChild(l);
  }, []);
}

// Una hoja a escala del ancho disponible.
function A4({ children }) {
  const box = useRef(); const [k, setK] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current; const f = () => setK(el.clientWidth / 794); f();
    const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, []);
  return <div className="a4-prev" ref={box} style={{ height: 1123 * k }}><div className="a4-in" style={{ transform: `scale(${k})` }} aria-hidden="true">{children}</div></div>;
}

/* ---------- Hojas: el contenido se reparte en tantas hojas como haga falta ----------
   Un documento es una «hoja base» (shell: marco, encabezado y pie) más una lista de bloques.
   Cada bloque: { key, el, gap (espacio arriba), keep (no quedarse solo al final de una hoja),
   cont (encabezado que se repite si el bloque abre una hoja, ej. los títulos de la tabla) }.
   Los bloques se miden fuera de la vista con las fuentes reales y se reparten. */
function paginate(spec, m) {
  const B = spec.blocks, pages = [[]]; let used = 0, over = false;
  // Un pequeño colchón: el iPhone dibuja las letras apenas más anchas y el texto podía quedar bajo el pie.
  const cap = () => m.caps[pages.length === 1 ? 0 : 1] - 14;
  const cost = (i, top) => (top && pages.length > 1 ? 0 : B[i].gap || 0) + m.hs[i];
  B.forEach((b, i) => {
    const top = pages.at(-1).length === 0;
    let need = cost(i, top);
    for (let j = i; B[j]?.keep && B[j + 1]; j++) need += cost(j + 1, false);
    if (!top && used + need > cap()) { pages.push([]); used = b.cont ? m.cs[b.cont] || 0 : 0; }
    used += cost(i, pages.at(-1).length === 0); pages.at(-1).push(i);
    if (used > cap() + 1) over = true;
  });
  return { pages, over };
}
export function usePaged(spec) {
  const ref = useRef(); const last = useRef(""); const [m, setM] = useState(null);
  // Mide después de cada dibujo, pero solo actualiza si alguna medida cambió. Pedir la
  // actualización con las mismas medidas hacía que React volviera a dibujar sin parar.
  const measure = () => {
    const root = ref.current; if (!root) return;
    const caps = [...root.querySelectorAll(".dz-ms [data-fit]")].map(x => x.clientHeight);
    const hs = [...root.querySelectorAll(".dz-mb > [data-b]")].map(x => x.offsetHeight);
    const cs = Object.fromEntries([...root.querySelectorAll(".dz-mb > [data-c]")].map(x => [x.dataset.c, x.offsetHeight]));
    const sig = JSON.stringify([caps, hs, cs]);
    if (sig === last.current) return;
    last.current = sig; setM({ sig, caps, hs, cs });
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const f = document.fonts; if (!f) return;
    f.ready.then(measure); f.addEventListener?.("loadingdone", measure);
    return () => f.removeEventListener?.("loadingdone", measure);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const B = spec.blocks, C = spec.conts || {};
  const { pages, over } = m && m.hs.length === B.length ? paginate(spec, m) : { pages: [B.map((_, i) => i)], over: false };
  const sheets = pages.map((idx, p) => spec.shell(p, pages.length, <>
    {p > 0 && B[idx[0]]?.cont && C[B[idx[0]].cont]}
    {idx.map((i, j) => <div key={B[i].key} className="dz-b" style={{ paddingTop: p > 0 && j === 0 ? 0 : B[i].gap || 0 }}>{B[i].el}</div>)}
  </>));
  const measureEl = <div className="dz-measure" ref={ref} aria-hidden="true">
    <div className="dz-ms">{spec.shell(0, 1, null)}{spec.shell(1, 2, null)}</div>
    <div className={`dz dz-mb ${spec.cls || ""}`}>{B.map(b => <div key={b.key} data-b="" className="dz-b">{b.el}</div>)}
      {Object.entries(C).map(([k, el]) => <div key={`c-${k}`} data-c={k} className="dz-b">{el}</div>)}</div>
  </div>;
  return { sheets, measureEl, over };
}
// Vista previa (todas las hojas) + copia para imprimir + avisos.
export function Sheets({ P, holder, overMsg }) {
  return <>
    {P.measureEl}
    <div className="a4-stack">{P.sheets.map((s, i) => <A4 key={i}>{s}</A4>)}</div>
    {P.sheets.length > 1 && <p className="sec-f">Son {P.sheets.length} hojas. Cada una lleva su marco y el número de hoja.</p>}
    {P.over && <div className="err">{overMsg}</div>}
    <PrintCopy holder={holder}>{P.sheets}</PrintCopy>
  </>;
}

// Copia sin escala, fuera de la app: es la única que sale al imprimir.
function PrintCopy({ holder, children }) {
  const [el] = useState(() => document.createElement("div"));
  useEffect(() => { el.className = "doc-print"; document.body.appendChild(el); holder.current = el; return () => el.remove(); }, [el, holder]);
  return createPortal(children, el);
}
// Arma el PDF en el propio navegador: cada hoja se convierte en imagen a tamaño A4 exacto.
// Antes se usaba Imprimir, pero en el iPhone Safari agrega márgenes, la dirección y la fecha,
// y a veces guardaba la pantalla del panel en vez de la hoja.
// En el teléfono abre Compartir (Archivos, WhatsApp…); en la computadora lo descarga.
// Las letras de las hojas, ya dentro del CSS (data:), para que salgan en las imágenes.
// html-to-image no puede leer la hoja de Google Fonts por sí mismo (es de otro dominio).
let fontCSS = null;
async function docFontCSS() {
  if (fontCSS) return fontCSS;
  const css = await (await fetch(FONTS)).text();
  const faces = (css.match(/\/\*[^*]*\*\/\s*@font-face\s*{[^}]*}/g) || []).filter(f => /\/\*\s*latin(-ext)?\s*\*\//.test(f));
  const toData = async url => { const b = await (await fetch(url)).blob(); return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); };
  const out = await Promise.all(faces.map(async f => { const m = f.match(/url\(([^)]+)\)/); return m ? f.replace(m[1], await toData(m[1].replace(/["']/g, ""))) : f; }));
  return (fontCSS = out.join("\n"));
}
async function printDoc(el, title, toast) {
  const W = 794, H = 1123;
  toast?.("Preparando el PDF…");
  const [{ toCanvas }, { jsPDF }, fontEmbedCSS] = await Promise.all([import("html-to-image"), import("jspdf"), docFontCSS()]);
  try { await document.fonts?.ready; } catch { /* sin API de fuentes */ }
  el.classList.add("exporting");
  // Los logos en SVG hacen fallar la conversión: mientras se arma el PDF van como PNG nítido.
  const svgs = [...el.querySelectorAll('img[src$=".svg"], img[src^="data:image/svg"]')].map(img => ({ img, src: img.getAttribute("src") }));
  const png = async (src, w, h) => { const im = new Image(); im.src = src; await im.decode();
    const k = 4, c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); return c.toDataURL("image/png"); };
  for (const s of svgs) { const r = s.img.getBoundingClientRect(); if (r.width && r.height) s.img.src = await png(s.src, r.width, r.height); }
  try {
    const sheets = [...el.children].filter(x => x.classList.contains("dz"));
    const pdf = new jsPDF({ unit: "px", format: [W, H], hotfixes: ["px_scaling"], compress: true });
    for (let i = 0; i < sheets.length; i++) {
      const c = await toCanvas(sheets[i], { width: W, height: H, pixelRatio: 2, backgroundColor: "#F8FBF0", fontEmbedCSS });
      if (i) pdf.addPage([W, H]);
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, W, H);
      // La hoja va como imagen: los enlaces se agregan encima para que se puedan tocar en el PDF.
      const s0 = sheets[i].getBoundingClientRect(), k = W / s0.width;
      sheets[i].querySelectorAll("a[href^='http']").forEach(a => { const r = a.getBoundingClientRect();
        pdf.link((r.left - s0.left) * k, (r.top - s0.top) * k, r.width * k, r.height * k, { url: a.href }); });
    }
    const name = `${title.replace(/[\\/:*?"<>|]+/g, "").trim()}.pdf`;
    const file = new File([pdf.output("blob")], name, { type: "application/pdf" });
    if (/iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e?.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } finally { svgs.forEach(s => { s.img.src = s.src; }); el.classList.remove("exporting"); }
}

const Star = ({ c }) => <svg className={`dz-star ${c}`} viewBox="0 0 12 12"><path fill="currentColor" d="M6 0C6.6 4.2 7.8 5.4 12 6 7.8 6.6 6.6 7.8 6 12 5.4 7.8 4.2 6.6 0 6 4.2 5.4 5.4 4.2 6 0Z" /></svg>;
const Frame = () => <div className="dz-frame">{["tl", "tr", "bl", "br"].map(c => <Star key={c} c={c} />)}</div>;
const GOLD = "#C4A56C", GREEN = "#778B63", SUN = "#F7E7A0";
const wave = (x, y, n, w = 12) => `M${x} ${y}` + Array.from({ length: n }, (_, i) => i === 0 ? ` q${w / 2} -4.5 ${w} 0` : ` t${w} 0`).join("");
const amp = s => String(s || "").split("&").flatMap((p, i) => i ? [<span key={i} className="dz-amp">&amp;</span>, p] : [p]);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtN = n => Number(n || 0).toLocaleString("es-VE", { maximumFractionDigits: 2 });
const longDate = s => { const d = parse(s); return `${d.getDate()} de ${MESL[d.getMonth()]} de ${d.getFullYear()}`; };
const toNum = v => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/\./g, "").replace(",", ".")); return isNaN(n) ? null : n; };

/* =================== Presupuesto =================== */
function Horizon() {
  return <svg className="dz-horizon" viewBox="0 0 794 56" fill="none" aria-hidden="true">
    <line x1="45" x2="749" y1="40" y2="40" stroke={GOLD} strokeWidth="1" />
    <path d="M376 40A21 21 0 0 1 418 40Z" fill={SUN} />
    <path d="M364 40A33 33 0 0 1 430 40" stroke={GOLD} strokeWidth="1.2" strokeDasharray="0.1 5" strokeLinecap="round" />
    <path d={wave(314, 50, 4)} stroke={GREEN} strokeWidth="1.1" /><path d={wave(432, 50, 4)} stroke={GREEN} strokeWidth="1.1" />
  </svg>;
}
const hoja = (p, total) => total > 1 ? ` · Hoja ${p + 1} de ${total}` : "";
// Cotización corta (la de todos los días): una hoja con el precio, las 4 notas que pidió Dirección
// y un QR a la cotización completa en la web. La detallada (4 hojas) sigue disponible.
// Pago: el 70 % para reservar va debajo del total de cada paquete, en sus mismas columnas, y luego la nota
// de cómo se paga el resto (7 días antes de la llegada).
const ABONO = 0.7, DIAS_SALDO = 7;
// Cotización en bolívares (cuando el cliente paga en Bs.): cada monto en Bs. a la tasa BCV del euro del día,
// con el precio en dólares pequeño al lado. Vale solo el día de emisión.
const fmtBs = n => Math.round(n).toLocaleString("es-VE");
const Monto = ({ v, bs, big }) => bs ? <>{big ? <b>{fmtBs(v * bs.tasa)}</b> : `Bs. ${fmtBs(v * bs.tasa)}`}<small className="dz-usd">$ {fmtN(v)}</small></> : big ? <b>{fmtN(v)}</b> : `$ ${fmtN(v)}`;
function Reserva70({ b, cols, bs }) {
  return <div className="dz-tr dz-70" style={cols}><span className="dz-eyebrow">Para reservar · 70 %</span>
    {b.paquetes.map(p => { const ab = Math.round((b.totals[p] || 0) * ABONO);
      return <span key={p} className="n"><b>{bs ? `Bs. ${fmtBs(ab * bs.tasa)}` : `$ ${fmtN(ab)}`}</b>{bs && <small className="dz-usd">$ {fmtN(ab)}</small>}</span>; })}</div>;
}
function NotaPago({ b, bs }) {
  const lim = b.llegada ? new Date(addDays(b.llegada, -DIAS_SALDO) + "T12:00:00").toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" }) : null;
  return <div className="dz-nota-pago">
        <div className="pasos"><div><span className="num">1</span><p><b>Asegura tus fechas con el 70 %.</b> Las fechas se apartan con tu abono y te llega el comprobante.</p></div>
      <div><span className="num">2</span><p><b>El 30 % restante{lim ? <>, hasta el {lim}</> : ", hasta una semana antes de llegar"}.</b> Te lo recordamos por WhatsApp.</p></div></div>
    <p>Si te resulta más cómodo, también puedes pagar el total desde el principio.{bs && <span className="dz-bs-nota"> Montos en Bs. a la tasa BCV del euro del {fdate(bs.fecha)} (Bs. {bs.tasa.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}), válidos solo ese día.</span>}</p>
  </div>;
}
export function budgetSpec(b, corta = false, bs = null) {
  const both = b.paquetes.length > 1; const p0 = b.paquetes[0];
  const cols = { gridTemplateColumns: `minmax(0,1fr) repeat(${b.paquetes.length},${bs ? 178 : 150}px)` };
  const thead = <div className="dz-tr h" style={cols}><span className="dz-eyebrow">Noche</span>
    {both ? b.paquetes.map(p => <span key={p} className="n"><span className="dz-eyebrow">Paquete</span><span className="pk">{p === "plena" ? <em>Plena</em> : "Esencial"}</span></span>)
      : <span className="n dz-eyebrow">Tarifa</span>}</div>;
  const last = b.rows.length - 1;
  const blocks = [
    ...(corta ? [] : [{ key: "foto", gap: 36, el: <div className="dz-photo"><img src="/fotos/piscina-casa.webp" alt="Casa Maracuyá frente al mar" /></div> }]),
    { key: "who", gap: corta ? 38 : 20, el: <section className="dz-who">
      <div><div className="dz-eyebrow">Preparado para</div><div className="name">{b.nombre || "—"}</div></div>
      <div className="dz-boxes">{b.boxes.map(x => <div key={x.k}><div className="dz-eyebrow">{x.k}</div><b>{x.v}</b>{x.s && <small>{x.s}</small>}</div>)}</div>
    </section> },
    { key: "sec", gap: corta ? 16 : 22, keep: true, el: <div className="dz-sec"><h2>{both ? <>Paquetes <em>disponibles</em></> : <>Experiencia <em>{PLAN[p0].short}</em></>}</h2><span className="rule" /><span className="aside">{b.aside}</span></div> },
    { key: "th", gap: 16, keep: true, el: thead },
    ...b.rows.map((r, i) => ({ key: `r${i}`, cont: "th", keep: i === last, el: <div className={`dz-tr ${i === last ? "last" : ""}`} style={cols}><span>{r.label}</span>
      {b.paquetes.map(p => r.vals[p] == null ? <span key={p} className="n sin-precio">—</span> : <span key={p} className="n"><Monto v={r.vals[p]} bs={bs} /></span>)}</div> })),
    { key: "tot", el: <div className="dz-total"><span className="dz-eyebrow">Total · {b.noches} {b.noches === 1 ? "noche" : "noches"}</span>
      <div className="nums">{b.paquetes.map(p => <span key={p} className={bs ? "bs" : ""}>{bs ? <><small className="cur">Bs.</small><b>{fmtBs(b.totals[p] * bs.tasa)}</b><small className="dz-usd">$ {fmtN(b.totals[p])}</small></> : <><b>{fmtN(b.totals[p])}</b><small>USD</small></>}</span>)}</div></div> },
    { key: "r70", gap: 0, keep: true, el: <Reserva70 b={b} cols={cols} bs={bs} /> },
    { key: "ph2", gap: corta ? 14 : 22, keep: true, el: <div className="dz-sec"><h2>Tu reserva en <em>dos pasos</em></h2><span className="rule" /></div> },
    { key: "pago", gap: 10, el: <NotaPago b={b} bs={bs} /> },
    ...(corta ? [
      { key: "kh", gap: 14, keep: true, el: <div className="dz-sec"><h2>Antes de <em>reservar</em></h2><span className="rule" /></div> },
      { key: "kn", gap: 10, el: <div className="dz-antes">
        <div className="lista">{NOTAS_CORTAS.filter(([t]) => t !== "Disponibilidad").map(([t, x]) => <div key={t}><div className="dz-eyebrow">{t}</div><p>{x}</p></div>)}</div>
        <div className="dz-qrcard">
          {b.id ? <a href={cotizacionUrl(b.id)} target="_blank" rel="noreferrer"><img src={qrDataUri(cotizacionUrl(b.id))} alt="Código QR a tu cotización completa" /></a>
            : <span className="dz-qr-falta">El QR sale al descargar</span>}
          <div className="dz-eyebrow">Tu cotización completa</div>
          {b.id ? <a className="url" href={cotizacionUrl(b.id)} target="_blank" rel="noreferrer">casa-maracuya.com</a> : <span className="url">casa-maracuya.com</span>}
          <p>Noche a noche, qué incluye y fotos de la casa.</p>
          <p className="ct"><a href={NORMAS_URL} target="_blank" rel="noreferrer">Normas de la casa</a><br /><span className="em">{EMAIL}</span></p>
        </div></div> },

      ...(b.notas.length ? [{ key: "kx", gap: 14, el: <div>{b.notas.map((n, i) => <p key={i} className="dz-note" style={{ marginTop: i ? 4 : 0 }}>{n}</p>)}</div> }] : []),
    ] : [
    // Cómo reservar
    { key: "rh", gap: 22, keep: true, el: <div className="dz-sec"><h2>Cómo <em>reservar</em></h2><span className="rule" /></div> },
    ...[`Confírmanos tus fechas por WhatsApp: te las apartamos por 24 horas mientras haces el pago.`,
      `Te enviamos los datos de pago por WhatsApp. Abona el 70 % por ${METODOS.map(m => ({ "Efectivo USD": "en efectivo en dólares", "Efectivo Bs": "en efectivo en bolívares", "Pago móvil": "pago móvil" })[m] || m).join(", ").replace(/, ([^,]*)$/, " o $1")}${b.codigo ? `, indicando el código ${b.codigo},` : ""} y envíanos el comprobante.`,
      "Te llega por correo tu código de reserva y el acceso a «Mi reserva», donde llenas la ficha de registro y firmas las normas desde el celular."]
      .map((t, i, a) => ({ key: `s${i}`, gap: i ? 5 : 10, keep: i < a.length - 1, el: <div>
        <div className="dz-step"><span className="num">{i + 1}</span><span>{t}</span></div>
        {i === a.length - 1 && <p className="dz-contact" style={{ marginTop: 8 }}>WhatsApp <b>{WA_TXT}</b> · <b>{EMAIL}</b> · casa-maracuya.com</p>}</div> })),
    // Política de cancelación: con el mismo estilo de las demás secciones del documento.
    { key: "ph", gap: 22, keep: true, el: <div className="dz-sec"><h2>Política de <em>cancelación</em></h2><span className="rule" /></div> },
    ...["La reserva se confirma con el abono del 70 % (o el 100 %) y debe hacerse con al menos 24 horas de anticipación. El resto se paga hasta 7 días antes de la llegada.",
      "Las tarifas no son reembolsables.",
      "Se permiten cambios de fecha avisando con un mínimo de 15 días antes de la llegada, sujetos a disponibilidad."]
      .map((t, i, a) => ({ key: `p${i}`, gap: i ? 6 : 10, keep: i < a.length - 1, el: <p className="dz-note">{t}</p> })),
    // Cómo se arma el precio
    ...(b.paquetes.some(p => (b.desglose?.[p] || []).length) ? [{ key: "ch", gap: 22, keep: true, el: <div className="dz-sec"><h2>Cómo se arma <em>el precio</em></h2><span className="rule" /></div> },
      { key: "cm", gap: 8, keep: true, el: <p className="dz-calc-sub">{b.moneda}</p> },
      ...b.paquetes.map((p, k) => ({ key: `c${p}`, gap: k ? 14 : 10, keep: k < b.paquetes.length - 1, el: <div>
        {both && <div className="dz-eyebrow" style={{ marginBottom: 6 }}>Experiencia {PLAN[p].short}</div>}
        {(b.desglose[p] || []).map(([t, v, d], i) => <div key={i} className="dz-calc"><span>{t}{d && <small> · {d}</small>}</span><span className="n">$ {fmtN(v)}</span></div>)}
        <div className="dz-calc tot"><span>Total{both ? ` Experiencia ${PLAN[p].short}` : ""}</span><span className="n">$ {fmtN(b.totals[p])}</span></div></div> }))] : []),
    // Qué incluye (el mismo texto de la página web)
    { key: "ih", gap: 22, keep: true, el: <div className="dz-sec"><h2>Qué <em>incluye</em></h2><span className="rule" /></div> },
    { key: "inc", gap: 8, el: <div className="dz-inc" style={{ gridTemplateColumns: `repeat(${b.paquetes.length},minmax(0,1fr))` }}>{b.paquetes.map(p => { const w = WEB.es, k = p === "plena" ? "p2" : "p1";
      return <div key={p}><div className="dz-eyebrow">{w[`${k}.title`]}</div><b>{w[`${k}.sub`]}</b>
        <ul>{["l1","l2","l3","l4"].map(l => w[`${k}.${l}`] && <li key={l}>{w[`${k}.${l}`]}</li>)}</ul><small>{w[`${k}.out`]}</small></div>; })}
      <p className="dz-calc-sub" style={{ gridColumn: "1 / -1" }}>{both ? "En los dos" : "Además"}: {WEB.es["inc.d4"].charAt(0).toLowerCase() + WEB.es["inc.d4"].slice(1)}</p></div> },
    ...(b.notas.length ? [{ key: "nh", gap: 30, keep: true, el: <div className="dz-sec"><h2>Notas</h2><span className="rule" /></div> },
      ...b.notas.map((n, i) => ({ key: `n${i}`, gap: i ? 6 : 10, el: <p className="dz-note">{n}</p> }))] : []),
    // Normas de la casa completas: las mismas de la página /normas y las que el cliente firma en «Mi reserva».
    { key: "qh", gap: 22, keep: true, el: <div className="dz-sec"><h2>Normas <em>de la casa</em></h2><span className="rule" /></div> },
    { key: "qw", gap: 8, keep: true, el: <p className="dz-calc-sub">Son las mismas que lees y firmas en «Mi reserva». También puedes leerlas en grande en casa-maracuya.com/normas.</p> },
    // Cada parte en un solo bloque a dos columnas: el texto completo, sin cortar ninguna norma, en menos hojas.
    ...NORMAS.es.parts.map((pt, k, all) => { const n0 = all.slice(0, k).reduce((n, x) => n + x.rules.length, 0);
      return { key: `qp${k}`, gap: k ? 14 : 8, el: <div><div className="dz-eyebrow" style={{ marginBottom: 8 }}>{pt.n} · {pt.h}</div>
        <div className="dz-rules2">{pt.rules.map(([h, ls], i) => <div key={h} className="dz-rule"><span className="num">{String(n0 + i + 1).padStart(2, "0")}</span>
          <div><b className="t">{h}</b>{ls.map((l, x) => <p key={x} dangerouslySetInnerHTML={{ __html: l }} />)}</div></div>)}</div></div> }; })
    ])
  ];
  const shell = (p, total, children) => <div className={`dz${corta ? " corta" : ""}${bs ? " en-bs" : ""}`} key={p}>
    <Frame />
    {p === 0 ? <><Horizon /><header className="dz-bhead">
      <img src="/logo/logo-dorado.svg" alt="Maracuyá · Relaxing Getaway" />
      <div className="r"><div className="dz-eyebrow">Cotización de estadía</div><h1>Presu<em>puesto</em></h1><div className="issued">Emitido el {longDate(b.emitido)}</div>{b.codigo && <div className="issued code">Código <b>{b.codigo}</b> · válida hasta el {longDate(b.vence)}</div>}</div>
    </header></> : <header className="dz-chead"><img src="/logo/logo-dorado.svg" alt="Maracuyá" /><div className="r"><div className="dz-eyebrow">Presupuesto · continuación</div><b>{b.nombre}</b></div></header>}
    <div className="dz-fill" data-fit>{children}</div>
    <footer className="dz-foot"><div className="line"><span className="dz-seal"><img src="/logo/simbolo.svg" alt="" /></span></div><p>Casa Maracuyá · Adícora, Falcón · WhatsApp {WA_TXT}{hoja(p, total)}</p></footer>
  </div>;
  return { shell, blocks, conts: { th: thead }, cls: `${corta ? "corta" : ""}${bs ? " en-bs" : ""}` };
}

// Tarifa sugerida para una noche (vista Tarifas): el precio base weekend o midweek del plan,
// más la persona adicional por cada huésped después del 6.º. Sin precio base, no sugiere nada.
const rateFor = (S, night, plan, personas = 0) => {
  const k = rateKeyIn(S.rates, plan, night), base = toNum(S.rates[k]); if (base == null) return null;
  return base + Math.max(0, personas - BASE_GUESTS) * (toNum(S.rates[`${k}-extra`]) || 0);
};
// Total con las tarifas de hoy para unas fechas (cambiar fechas, 0034). null si falta alguna tarifa.
export const precioTarifas = (S, inD, outD, plan, personas) => {
  let t = 0; for (let d = inD; d < outD; d = addDays(d, 1)) { const v = rateFor(S, d, plan, personas); if (v == null) return null; t += v; } return t;
};
const PAQ = { esencial: ["esencial"], plena: ["plena"], ambos: ["esencial", "plena"] };

export function buildBudget(f, S) {
  const fechas = f.modo === "fechas" && f.in && f.out && f.out > f.in;
  const n = fechas ? diff(f.in, f.out) : f.noches;
  const keys = Array.from({ length: Math.max(0, Math.min(n, 30)) }, (_, i) => fechas ? addDays(f.in, i) : String(i + 1));
  const paquetes = PAQ[f.paq];
  const sug = (p, k) => fechas ? rateFor(S, k, p, f.personas) : null;
  const val = (p, k) => { const o = f.precios[`${p}|${k}`]; return o !== undefined ? toNum(o) : sug(p, k); };
  const rows = keys.map(k => { const d = fechas && parse(k); return { key: k,
    label: fechas ? `${cap(DIAL[d.getDay()])} ${d.getDate()} de ${MESL[d.getMonth()]}` : `Noche ${k}`,
    sub: fechas ? (season(k) === "alta" ? "Temporada alta" : rateKind(k) === "finde" ? "Weekend" : "Midweek") : "",
    vals: Object.fromEntries(paquetes.map(p => [p, val(p, k)])), sug: Object.fromEntries(paquetes.map(p => [p, sug(p, k)])) }; });
  const totals = Object.fromEntries(paquetes.map(p => [p, rows.reduce((s, r) => s + (r.vals[p] || 0), 0)]));
  const A = fechas && parse(f.in), B = fechas && parse(f.out);
  const noches = `${n} ${n === 1 ? "noche" : "noches"}`;
  const boxes = fechas
    ? [{ k: "Llegada", v: `${cap(DIA[A.getDay()])} ${A.getDate()} ${MES[A.getMonth()]}`, s: "Check-in 3:00 pm" }, { k: "Salida", v: `${cap(DIA[B.getDay()])} ${B.getDate()} ${MES[B.getMonth()]}`, s: "Check-out 11:00 am" }]
    : [{ k: "Estadía", v: noches }, { k: "Check-in", v: "3:00 pm" }, { k: "Check-out", v: "11:00 am" }];
  const bebes = f.bebes || 0, conBebes = bebes ? ` + ${bebes} ${bebes === 1 ? "bebé" : "bebés"}` : "";
  if (f.personas > 0) boxes.push({ k: "Huéspedes", v: `${f.personas} ${f.personas === 1 ? "persona" : "personas"}${conBebes}`, s: bebes ? "Bebés sin costo" : "" });
  const grupo = f.personas > 0 ? ` para el grupo completo de ${f.personas} ${f.personas === 1 ? "persona" : "personas"}${conBebes}` : "";
  // El precio en dólares y para quién va como subtítulo de «Cómo se arma el precio»; las notas quedan para lo especial.
  const moneda = paquetes.length > 1 ? `Tarifas por noche${grupo || " de cada paquete"}, en dólares estadounidenses.` : `Tarifa por noche de la Experiencia ${PLAN[paquetes[0]].short}${grupo}, en dólares estadounidenses.`;
  const auto = [
    ...(fechas ? [] : [`Estadía de ${noches} con check-in a las 3:00 pm y check-out a las 11:00 am.`]),
    ...(fechas && keys.some(k => season(k) === "alta") ? [`Temporada alta: estadía mínima de ${MIN_ALTA} noches.`] : []),
  ];
  const notas = f.notas == null ? auto : f.notas.split("\n").map(s => s.trim()).filter(Boolean);
  // Cómo se arma el precio de cada paquete. Si las noches salen de Tarifas, se explica con la tarifa base
  // (casa hasta 6) y las personas adicionales; si alguien cambió algún precio a mano, se agrupan las noches por precio.
  const nn = k => `${k} ${k === 1 ? "noche" : "noches"}`;
  const desglose = Object.fromEntries(paquetes.map(p => {
    if (fechas && rows.every(r => r.vals[p] != null && r.vals[p] === r.sug[p])) {
      const g = {}; rows.forEach(r => { (g[rateKind(r.key)] = g[rateKind(r.key)] || []).push(r); });
      const lines = [];
      ["alta", "finde", "semana"].filter(kd => g[kd]).forEach(kd => { const k = rateKeyIn(S.rates, p, g[kd][0].key), c = g[kd].length;
        const base = toNum(S.rates[k]), ex = toNum(S.rates[`${k}-extra`]) || 0;
        const m = f.personas > BASE_GUESTS && ex ? f.personas - BASE_GUESTS : 0, noche = base + m * ex;
        lines.push([`${nn(c)} ${{ alta: "temporada alta", finde: "fin de semana", semana: "entre semana" }[kd]} × $ ${fmtN(noche)}`, noche * c, m ? `casa $ ${fmtN(base)} + ${m} ${m === 1 ? "adicional" : "adicionales"} × $ ${fmtN(ex)}` : `casa hasta ${BASE_GUESTS} personas`]); });
      return [p, lines];
    }
    const g = new Map(); rows.forEach(r => { const v = r.vals[p]; if (v != null) g.set(v, (g.get(v) || 0) + 1); });
    return [p, [...g].map(([v, c]) => [`${nn(c)} × $ ${fmtN(v)}`, v * c])];
  }));
  return { nombre: f.nombre.trim(), emitido: TODAY, boxes, paquetes, rows, totals, noches: n, notas, auto, desglose, moneda,
    personas: f.personas, llegada: fechas ? f.in : null,
    aside: fechas ? `${noches} · ${A.getFullYear()}` : noches, fechas, falta: rows.some(r => paquetes.some(p => r.vals[p] == null)) };
}

// Al cerrar el presupuesto se borra lo escrito. Solo se guarda si se sale a revisar Tarifas,
// para volver y seguir donde iba.
let draft = null, seguir = false;
const blank = () => ({ nombre: "", modo: "fechas", in: addDays(TODAY, 14), out: addDays(TODAY, 18), noches: 4, personas: 0, bebes: 0, paq: "ambos", precios: {}, notas: null, base: null });

export function BudgetSheet({ res }) {
  useDocFonts();
  const { S, toast, act, canPay, role, closeSheet } = useMC();
  const nav = useNavigate();
  const verTarifas = (ROLES[role]?.tabs || []).concat(ROLES[role]?.more || []).includes("tarifas");
  const [abrir, setAbrir] = useState("");
  const [verBs, setVerBs] = useState(false);
  // Abre una cotización guardada para modificarla: al descargar sale otra con código nuevo («basada en…»).
  const abrirCot = v => { const c = cotCorto(v); setAbrir(c); if (c.length < 4) return;
    const q = (S.quotes || []).find(x => x.code === normCot(c)); if (!q) return toast(`No encuentro la cotización ${normCot(c)}`);
    const planes = Object.keys(q.totals || {}); const fechas = !!q.in;
    const keys = Array.from({ length: q.nights }, (_, i) => fechas ? addDays(q.in, i) : String(i + 1));
    const precios = {}; (q.detail || []).forEach((d, i) => { const k = d.key || keys[i]; if (k) planes.forEach(p => { if (d[p] != null) precios[`${p}|${k}`] = String(d[p]); }); });
    setF({ ...blank(), nombre: q.name, modo: fechas ? "fechas" : "noches", ...(fechas ? { in: q.in, out: q.out } : {}), noches: q.nights, personas: q.people || 0, bebes: q.babies || 0,
      paq: planes.length > 1 ? "ambos" : planes[0] || "ambos", precios, notas: q.notes ?? null, base: q.code });
    setAbrir(""); toast(`${q.code} abierta. Cambia lo que necesites: al descargar sale con código nuevo`); };
  const [saved, setSaved] = useState(null);   // { key, codigo, vence }: la cotización guardada de lo que se ve
  const [f, setF] = useState(() => {
    const r = res && S.reservas.find(x => x.id === res);
    if (r) return { ...blank(), nombre: S.guests[r.g]?.name || "", in: r.in, out: r.out, personas: r.people, bebes: r.babies || 0, paq: r.plan };
    return draft || blank();
  });
  useEffect(() => { draft = f; }, [f]);
  useEffect(() => () => { if (!seguir) draft = null; seguir = false; }, []);
  const holder = useRef();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const b0 = buildBudget(f, S);
  // Avisos antes de mandar precio: fechas ocupadas, llegada pasada y mínimo de noches en temporada alta.
  const aviso = [];
  if (b0.fechas) {
    if (f.in < TODAY) aviso.push("La llegada ya pasó: revisa las fechas.");
    else { const c = cupo(S, f.in, f.out, res || null);
      if (!c.free) aviso.push(`Esas fechas ya están ocupadas.${c.alt.length ? ` Lo más cerca libre, con las mismas noches: ${c.alt.map(a => frange(a.in, a.out)).join(", ")}.` : ""}`); }
    if (f.in === TODAY) aviso.push("La reserva debe hacerse con al menos 24 horas de anticipación: la llegada no puede ser hoy.");
    if (b0.rows.some(r => season(r.key) === "alta") && b0.noches < MIN_ALTA) aviso.push(`En temporada alta el mínimo es de ${MIN_ALTA} noches.`);
  }
  // Si cambia algo de lo que se cobra, la cotización anterior ya no vale: al descargar sale un código nuevo.
  const key = JSON.stringify({ n: b0.nombre, i: b0.fechas ? f.in : "", o: b0.fechas ? f.out : "", ns: b0.noches, p: f.personas, t: b0.totals });
  const b = saved && saved.key === key ? { ...b0, id: saved.id, codigo: saved.codigo, vence: saved.vence } : b0;
  const [formato, setFormato] = useState("corta");
  const [moneda, setMoneda] = useState("usd");
  const bsCot = moneda === "bs" && S.tasa ? { tasa: S.tasa.eur, fecha: S.tasa.fecha } : null;
  const P = usePaged(budgetSpec(b, formato === "corta", bsCot));
  const setPrice = (p, k, v) => setF(x => ({ ...x, precios: { ...x.precios, [`${p}|${k}`]: v.replace(/[^\d.,]/g, "") } }));
  const setAll = (p, v) => setF(x => { const pr = { ...x.precios }; b.rows.forEach(r => { pr[`${p}|${r.key}`] = v.replace(/[^\d.,]/g, ""); }); return { ...x, precios: pr }; });
  const download = async () => {
    if (!b.nombre) return toast("Escribe para quién es el presupuesto");
    if (!b.noches) return toast("Revisa las fechas: la salida va después de la llegada");
    if (!f.personas) return toast("Pon cuántos huéspedes son: el precio y la cotización dependen de eso");
    if (canPay && !b.codigo) {
      if (b.falta) return toast("Pon el precio de todas las noches: la cotización guarda lo que se va a cobrar");
      let q = null;
      const er = await act(async a => { q = await a.guardarCotizacion({ nombre: b.nombre, llegada: b.fechas ? f.in : null, salida: b.fechas ? f.out : null, noches: b.noches,
        personas: f.personas || null, bebes: f.bebes || 0, notas: f.notas, basada_en: f.base, totales: b.totals,
        detalle: b.rows.map(r => ({ key: r.key, noche: r.label, ...r.vals })), reserva_id: res || null,
        armado: { moneda: b.moneda, desglose: b.desglose } }); }, null);
      if (er || !q) return;
      flushSync(() => setSaved({ key, id: q.id, codigo: q.codigo, vence: q.vence }));
      toast(`Cotización ${q.codigo} guardada · vale 7 días`);
    }
    printDoc(holder.current, `Presupuesto Casa Maracuyá - ${b.nombre}`, toast).catch(e => { console.error("PDF", e); toast("No se pudo armar el PDF. Inténtalo de nuevo."); });
  };
  const both = b.paquetes.length > 1;
  const stepper = (k, min, max, label, fmt = v => v) => <div className="stepper" role="group" aria-label={label}>
    <button type="button" onClick={() => set(k, Math.max(min, f[k] - 1))} aria-label={`${label}: uno menos`}>−</button><output>{fmt(f[k])}</output>
    <button type="button" onClick={() => set(k, Math.min(max, f[k] + 1))} aria-label={`${label}: uno más`}>+</button></div>;

  return <div className="form"><div className="doc-split"><div className="doc-form">
    <p className="sec-f" style={{ padding: "4px 4px 0" }}>Llena los datos y descarga el PDF para enviarlo por WhatsApp o correo.</p>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="bdOpen">Abrir cotización</label><span className="pre">COT-</span><input id="bdOpen" className="field-in cot-in" placeholder="48K2" value={abrir} onChange={e => abrirCot(e.target.value)} autoCapitalize="characters" spellCheck={false} autoComplete="off" /></div>
    </div>{f.base ? <p className="sec-f">Basada en <b>{f.base}</b>. Esa no cambia: el cliente ya tiene su PDF. Al descargar sale una cotización nueva.</p>
      : <p className="sec-f">Para modificar una que ya mandaste, escribe su código. Si no, llena los datos abajo.</p>}</section>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="bdName">Preparado para</label><input id="bdName" className="field-in" placeholder="Nombre del cliente" value={f.nombre} onChange={e => set("nombre", e.target.value)} autoComplete="off" /></div>
    </div></section>
    <section className="sec"><div className="sec-h">Estadía</div>
      <Seg value={f.modo} onChange={v => set("modo", v)} label="Cómo se indica la estadía" options={[["fechas", "Con fechas"], ["noches", "Solo noches"]]} />
      <div className="group" style={{ marginTop: 10 }}>
        {f.modo === "fechas" ? <>
          <div className="row rf-row"><RangoFechas id="bdFechas" inD={f.in} outD={f.out} busy={ocupadas(S, res || null)} min={addDays(TODAY, 1)} onChange={(i, o) => setF(x => ({ ...x, in: i, out: o }))} /></div>
        </> : <div className="row"><span className="k">Noches</span>{stepper("noches", 1, 30, "Noches")}</div>}
        <div className="row"><span className="k">Huéspedes<small style={{ display: "block", color: "var(--ink3)", fontWeight: 600, fontSize: 12 }}>{f.personas ? (f.personas > BASE_GUESTS ? `${f.personas - BASE_GUESTS} adicional${f.personas - BASE_GUESTS === 1 ? "" : "es"} · sin contar bebés` : "Sin contar bebés menores de 3 años") : "Obligatorio: de esto sale el precio"}</small></span>{stepper("personas", 0, 12, "Huéspedes", v => v || "—")}</div>
        <div className="row"><span className="k">Bebés<small style={{ display: "block", color: "var(--ink3)", fontWeight: 600, fontSize: 12 }}>Menores de 3 años · no pagan</small></span>{stepper("bebes", 0, 2, "Bebés menores de 3 años")}</div>
      </div>
      {f.modo === "fechas" && f.out <= f.in && <div className="err">La salida tiene que ser después de la llegada.</div>}
      {aviso.map(t => <div key={t} className="note"><Icon n="alert" c="s" w="f" /><span>{t}</span></div>)}
    </section>
    <section className="sec"><div className="sec-h">Paquete</div>
      <Seg value={f.paq} onChange={v => set("paq", v)} label="Paquete" options={[["esencial", "Esencial"], ["plena", "Plena"], ["ambos", "Los dos"]]} />
      <p className="sec-f">«Los dos» arma la tabla comparativa de Esencial y Plena.</p>
    </section>
    <section className="sec"><div className="sec-h">Tarifa por noche (USD)</div>
      <div className="ed-sec">
        <div className={`bud-row h ${both ? "both" : ""}`}><span>Todas las noches</span>{b.paquetes.map(p => <span key={p}>{PLAN[p].short}</span>)}</div>
        <div className={`bud-row ${both ? "both" : ""}`}><span className="d">Mismo precio<small>Lo copia en cada noche</small></span>{b.paquetes.map(p =>
          <input key={p} className="ed-in" inputMode="decimal" placeholder="$" aria-label={`Mismo precio para todas las noches, ${PLAN[p].short}`} onChange={e => setAll(p, e.target.value)} />)}</div>
        <div className="ed-sub">Por noche</div>
        <div className="bud-nights">{b.rows.map(r => <div key={r.key} className={`bud-row ${both ? "both" : ""}`}><span className="d">{r.label}{r.sub && <small>{r.sub}</small>}</span>
          {b.paquetes.map(p => { const o = f.precios[`${p}|${r.key}`]; return <input key={p} className="ed-in" inputMode="decimal" aria-label={`${r.label}, ${PLAN[p].short}`}
            placeholder={r.sug[p] != null ? fmtN(r.sug[p]) : "$"} value={o !== undefined ? o : r.sug[p] != null ? String(r.sug[p]) : ""} onChange={e => setPrice(p, r.key, e.target.value)} />; })}</div>)}</div>
        <div className={`bud-row ${both ? "both" : ""}`} style={{ borderTop: "1.5px solid var(--line2)" }}><span className="d">Total</span>{b.paquetes.map(p => <span key={p} style={{ textAlign: "right", fontWeight: 800, paddingRight: 10 }}>${fmtN(b.totals[p])}</span>)}</div>
      </div>
      <p className="sec-f">{b.fechas ? "Salen solas de Más › Tarifas: precio de semana o de fin de semana según la noche (en temporada alta, todas a fin de semana), más cada persona adicional desde la 7.ª. Puedes cambiar cualquiera." : "Escribe el precio de cada noche o usa «Mismo precio»."}</p>
      {verTarifas ? <button type="button" className="btn small plain press" style={{ marginTop: 8 }} onClick={() => { seguir = true; closeSheet(); nav("/admin/tarifas"); toast("Lo que llevabas del presupuesto queda guardado: ábrelo otra vez al volver"); }}><Icon n="tarifas" c="s" />Ver o cambiar las tarifas</button>
        : <p className="sec-f">Las tarifas las cambia la Directora en Más › Tarifas.</p>}
    </section>
    <section className="sec"><div className="sec-h">Notas {f.notas != null && <button type="button" onClick={() => set("notas", null)}>Restaurar</button>}</div>
      <div className="group"><div className="row"><label htmlFor="bdNotes" className="sr">Notas</label>
        <textarea id="bdNotes" className="field-full" rows={4} value={f.notas ?? b.auto.join("\n")} onChange={e => set("notas", e.target.value)} /></div></div>
      <p className="sec-f">Una nota por línea. Se escriben solas con los datos de arriba hasta que las cambies.</p>
    </section>
    <div className="btns">
      <button type="button" className="btn press" onClick={download}><Icon n="receipt" w="f" />Descargar PDF</button>
      <button type="button" className="btn plain press" onClick={() => setVerBs(v => !v)} aria-expanded={verBs}>{verBs ? "Ocultar bolívares" : "Ver en bolívares"}</button>
      <button type="button" className="btn plain press" onClick={() => { setF(blank()); toast("Presupuesto en blanco"); }}>Empezar uno nuevo</button>
    </div>
    {verBs && <CotizarBs montos={b.paquetes.flatMap(p => { const t = b.totals[p] || 0, ab = Math.round(t * 0.7), nm = b.paquetes.length > 1 ? ` ${PLAN[p].short}` : "";
      return t > 0 ? [[`Total${nm}`, t], [`70 %${nm}`, ab], [`Resto${nm}`, t - ab]] : []; })} />}
    </div>
    <div className="doc-prev">
    <section className="sec"><div className="sec-h">Así queda</div>
      <Seg value={formato} onChange={setFormato} label="Formato de la cotización" options={[["corta", "Corta · una hoja"], ["detallada", "Detallada"]]} />
      {S.tasa && <div style={{ marginTop: 10 }}><Seg value={moneda} onChange={setMoneda} label="Moneda del PDF" options={[["usd", "En dólares"], ["bs", "En bolívares"]]} /></div>}
      {moneda === "bs" && S.tasa && <p className="sec-f">A la tasa BCV del euro del {fdate(S.tasa.fecha)} (Bs. {S.tasa.eur.toLocaleString("es-VE", { maximumFractionDigits: 2 })}). Los montos en Bs. valen solo hoy; el precio en dólares va pequeño al lado.</p>}
      <p className="sec-f" style={{ marginBottom: 10 }}>{formato === "corta" ? "El precio, lo que hay que saber antes de reservar y un enlace con QR a las normas completas." : "Todo en el documento: cómo se arma el precio, qué incluye y las normas completas."}</p>
      <Sheets P={P} holder={holder} overMsg="Una nota es más larga que una hoja: divídela en varias líneas." />
      {b.falta && <div className="note"><Icon n="alert" c="s" w="f" /><span>Hay noches sin precio: salen con una raya.</span></div>}
      {b.codigo && <div className="note"><Icon n="check" c="s" w="b" /><span>Cotización <b>{b.codigo}</b> guardada. Vale hasta el {longDate(b.vence)}. Al cobrar, escribe este código y el panel trae lo que se cobra.</span></div>}
      {canPay && !b.codigo && <p className="sec-f">Al descargar, la cotización se guarda con un código que va impreso en el PDF y vale 7 días.</p>}
    </section>
    </div>
  </div></div>;
}

/* =================== Menú =================== */
export const MENU_DESAYUNOS = {
  eyebrow: "Especialidades culinarias", titulo: "Menú de", enfasis: "desayunos", pie: "Ingredientes frescos y locales · Adícora, Falcón",
  secciones: [
    { tipo: "elige", titulo: "Arepas tradicionales", nota: "hechas al momento", etiqueta: "Elige tu masa",
      items: [{ n: "Harina P.A.N.", d: "Suave, dorada y de contextura clásica." }, { n: "Maíz pilado", d: "Artesanal: crujiente por fuera, suave por dentro." }, { n: "Galleta de arepa", d: "Delgada y extra crujiente, a la plancha o a la brasa." }],
      cajaEtiqueta: "Rellenos y acompañantes",
      caja: [{ n: "Carne mechada", d: "Sofrito criollo tradicional" }, { n: "Caraotas negras", d: "Guisadas al estilo casero" }, { n: "Mechada de cordero", d: "A fuego lento con hierbas" }, { n: "Queso de cabra", d: "Artesanal, fresco y sabroso" },
        { n: "Pollo sazonado", d: "Jugoso, con especias del huerto" }, { n: "Huevos al gusto", d: "Pericos, revueltos o fritos" }, { n: "Pisillo de la tía", d: "Receta familiar guisada" }] },
    { tipo: "platos", titulo: "Empanadas artesanales", nota: "crujientes y doradas",
      items: [{ n: "Queso de cabra", d: "Queso artesanal de la región." }, { n: "Pollo sazonado", d: "Pechuga desmenuzada y aromatizada." }, { n: "Carne jugosa", d: "Guisada en sofrito de ají dulce y cebollín." }, { n: "Pescado de la costa", d: "Pesca fresca guisada al estilo playero." }] },
    { tipo: "destacado", titulo: "Saludable & proteica", nota: "", plato: "Omelette blanco de la costa", desc: "Para quienes cuidan su ingesta calórica y buscan un alto valor nutricional.",
      datos: [{ v: "5", d: "claras de huevo" }, { v: "Salteado", d: "tomate, cebolla y pimentón" }, { v: "Queso de cabra", d: "artesanal de la región" }],
      extra: "Acompáñalo con aguacate fresco o galleta de arepa crujiente.",
      tabla: { etiqueta: "Valor nutricional", c1: "Kcal", c2: "Proteína", filas: [{ n: "Solo omelette", a: "185", b: "25 g" }, { n: "Con aguacate y galleta", a: "350", b: "27 g", marca: true }] } }
  ]
};
const NUEVA = {
  elige: () => ({ tipo: "elige", titulo: "Nueva sección", nota: "", etiqueta: "Elige", items: [{ n: "", d: "" }], cajaEtiqueta: "Acompañantes", caja: [{ n: "", d: "" }] }),
  platos: () => ({ tipo: "platos", titulo: "Nueva sección", nota: "", items: [{ n: "", d: "" }, { n: "", d: "" }] }),
  destacado: () => ({ tipo: "destacado", titulo: "Nueva sección", nota: "", plato: "", desc: "", datos: [], extra: "", tabla: { etiqueta: "Valor nutricional", c1: "Kcal", c2: "Proteína", filas: [] } })
};
const TIPOS = { elige: "Para elegir, con recuadro", platos: "Platos en dos columnas", destacado: "Plato destacado" };
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];

function Scene() {
  const s = { stroke: GOLD, strokeWidth: 1.4, strokeLinecap: "round", fill: "none" };
  const fr = (x, y, list) => list.map((d, i) => <path key={i} d={`M${x} ${y} ${d}`} {...s} />);
  return <svg viewBox="0 0 794 300" aria-hidden="true">
    <path d="M327 258A70 70 0 0 1 467 258Z" fill={SUN} />
    {["M305 258A92 92 0 0 1 321.6 205.2", "M472.4 205.2A92 92 0 0 1 489 258", "M283 258A114 114 0 0 1 309.7 184.7", "M484.3 184.7A114 114 0 0 1 511 258"].map(d =>
      <path key={d} d={d} stroke={GOLD} strokeWidth="1.3" strokeDasharray="0.1 5.5" strokeLinecap="round" fill="none" />)}
    <path d="M205 258C203 230 198 210 190 192" {...s} />
    {fr(190, 192, ["C175 182 160 184 152 198", "C178 176 164 172 150 177", "C186 176 186 164 193 153", "C200 178 214 174 227 180", "C204 186 216 190 223 205"])}
    <path d="M240 258C240 244 237 232 232 222" {...s} />
    {fr(232, 222, ["C222 214 212 216 207 227", "C224 210 214 208 205 212", "C240 212 250 210 259 215", "C242 218 251 222 254 233", "C230 212 232 205 237 198"])}
    <path d="M572 258L580 168M602 258L594 168M573.6 240H600.4M575.4 220H598.6M577.2 200H596.8M578.8 182H595.2M574 168H600M580 168V150H594V168M577 150L587 140L597 150M587 140V132" {...s} strokeWidth="1.3" />
    <path d="M579 156L530 142M595 156L650 140" stroke={GOLD} strokeWidth="1.2" strokeDasharray="0.1 5" strokeLinecap="round" />
    <line x1="28" x2="766" y1="258" y2="258" stroke={GOLD} strokeWidth="1" />
    {[wave(148, 272, 5), wave(330, 278, 9), wave(556, 272, 5)].map(d => <path key={d} d={d} stroke={GREEN} strokeWidth="1.3" fill="none" />)}
  </svg>;
}
const unit = v => { const m = String(v || "").match(/^([\d.,]+)\s*([^\d\s].*)$/); return m ? <>{m[1]}<small> {m[2]}</small></> : v; };
const Dish = ({ it, lead }) => <div><div className={`dz-dish ${lead ? "dz-lead" : ""}`}>{it.n}</div>{it.d && <div className="dz-desc">{it.d}</div>}</div>;

// Bloques de una sección del menú: el título (que no se queda solo) y su contenido.
// Los platos en dos columnas van por filas, para poder pasar de hoja entre una fila y otra.
function menuSecBlocks(s, i) {
  const n = ROMAN[i] || i + 1; const k = `s${i}`;
  const items = (s.items || []).filter(x => x.n || x.d);
  const head = { key: `${k}h`, gap: i ? 24 : 0, keep: true, el: <div className="dz-sec"><h2><span className="num">{n}.</span>{amp(s.titulo)}</h2><span className="rule" />{s.nota && <span className="aside">{s.nota}</span>}</div> };
  if (s.tipo === "elige") {
    const caja = (s.caja || []).filter(x => x.n || x.d);
    // Si la lista y el recuadro quedan muy desparejos en altura, lado a lado deja un hueco
    // grande debajo del más corto. Entonces van los platos en dos columnas y el recuadro
    // a lo ancho debajo. La altura se estima en líneas de texto.
    const lines = (t, per) => Math.ceil((t || "").length / per);
    const left = items.reduce((h, it) => h + 1.5 + lines(it.d, 52), 1);
    let right = 1.2; for (let j = 0; j < caja.length; j += 2) right += 1.3 + Math.max(...caja.slice(j, j + 2).map(x => lines(x.d, 26))) * .9;
    if (caja.length && Math.max(left, right) > Math.min(left, right) * 1.4 + 2) {
      const rows = []; for (let j = 0; j < items.length; j += 2) rows.push(items.slice(j, j + 2));
      return [head,
        ...(s.etiqueta ? [{ key: `${k}e`, gap: 16, keep: true, el: <div className="dz-eyebrow">{s.etiqueta}</div> }] : []),
        ...rows.map((r, j) => ({ key: `${k}r${j}`, gap: j || s.etiqueta ? 12 : 16, el: <div className="dz-two">{r.map((it, x) => <Dish key={x} it={it} />)}</div> })),
        { key: `${k}c`, gap: 18, el: <div className="dz-box wide">{s.cajaEtiqueta && <div className="dz-eyebrow">{s.cajaEtiqueta}</div>}<div className="grid">{caja.map((it, j) => <div key={j}><b>{it.n}</b>{it.d && <span>{it.d}</span>}</div>)}</div></div> }];
    }
    return [head, { key: `${k}b`, gap: 16, el: <div className="dz-choose" style={caja.length ? undefined : { gridTemplateColumns: "1fr" }}>
      <div>{s.etiqueta && <div className="dz-eyebrow">{s.etiqueta}</div>}<div className="opts">{items.map((it, j) => <Dish key={j} it={it} />)}</div></div>
      {caja.length > 0 && <div className="dz-box">{s.cajaEtiqueta && <div className="dz-eyebrow">{s.cajaEtiqueta}</div>}<div className="grid">{caja.map((it, j) => <div key={j}><b>{it.n}</b>{it.d && <span>{it.d}</span>}</div>)}</div></div>}
    </div> }];
  }
  if (s.tipo === "destacado") {
    const t = s.tabla || {}; const filas = (t.filas || []).filter(f => f.n || f.a || f.b); const datos = (s.datos || []).filter(x => x.v || x.d);
    return [head, { key: `${k}b`, gap: 14, el: <div className={`dz-feat ${filas.length ? "" : "solo"}`}>
      <div>
        {s.plato && <div className="dz-dish dz-lead" style={{ fontSize: 17 }}>{s.plato}</div>}
        {s.desc && <p className="dz-desc" style={{ marginTop: 10, fontSize: 12 }}>{s.desc}</p>}
        {datos.length > 0 && <div className="dz-facts" style={{ gridTemplateColumns: `repeat(${Math.min(datos.length, 3)},1fr)` }}>{datos.map((x, i) => <div key={i}><b className={/^\d/.test(x.v) ? "big" : ""}>{x.v}</b><span>{x.d}</span></div>)}</div>}
        {s.extra && <p className="dz-extra">{s.extra}</p>}
      </div>
      {filas.length > 0 && <div className="dz-nut"><span className="dz-eyebrow">{t.etiqueta}</span><table><thead><tr><th /><th>{t.c1}</th><th>{t.c2}</th></tr></thead>
        <tbody>{filas.map((f, j) => <tr key={j}><td>{f.n}</td><td className="v">{f.marca ? <mark>{unit(f.a)}</mark> : unit(f.a)}</td><td className="v">{unit(f.b)}</td></tr>)}</tbody></table></div>}
    </div> }];
  }
  const rows = []; for (let j = 0; j < items.length; j += 2) rows.push(items.slice(j, j + 2));
  return [head, ...rows.map((r, j) => ({ key: `${k}r${j}`, gap: j ? 14 : 16, el: <div className="dz-two">{r.map((it, x) => <Dish key={x} it={it} lead />)}</div> }))];
}
export function menuSpec(m) {
  const blocks = (m.secciones || []).flatMap(menuSecBlocks);
  const shell = (p, total, children) => <div className="dz" key={p}>
    <Frame />
    {p === 0 ? <header className="dz-mhead"><Scene /><div className="tt"><div className="dz-eyebrow">{m.eyebrow}</div><h1>{m.titulo} <em>{m.enfasis}</em></h1></div></header>
      : <header className="dz-mcont"><div className="dz-eyebrow">{m.eyebrow}</div><h1>{m.titulo} <em>{m.enfasis}</em></h1></header>}
    <div className="dz-fill" data-fit>{children}</div>
    <footer className="dz-foot dz-mfoot"><div className="line" /><p>{m.pie}{hoja(p, total)}</p></footer>
  </div>;
  return { shell, blocks };
}

/* ---------- Editor del menú (Cocina › Menú) ---------- */
function Items({ list = [], onChange, ph = ["Nombre", "Descripción"], label }) {
  const upd = (i, k, v) => onChange(list.map((x, j) => j === i ? { ...x, [k]: v } : x));
  return <div className="ed-grid">
    {list.map((it, i) => <div key={i} className="ed-item">
      <input className="ed-in" placeholder={ph[0]} aria-label={`${label} ${i + 1}: ${ph[0].toLowerCase()}`} value={it.n} onChange={e => upd(i, "n", e.target.value)} />
      <input className="ed-in" placeholder={ph[1]} aria-label={`${label} ${i + 1}: ${ph[1].toLowerCase()}`} value={it.d} onChange={e => upd(i, "d", e.target.value)} />
      <button type="button" className="ed-ib press" aria-label={`Quitar ${it.n || `${label} ${i + 1}`}`} onClick={() => onChange(list.filter((_, j) => j !== i))}><Icon n="close" /></button>
    </div>)}
    <div><button type="button" className="ed-add" onClick={() => onChange([...list, { n: "", d: "" }])}><Icon n="plus" />Agregar</button></div>
  </div>;
}
function SecEditor({ s, i, total, set, move, del }) {
  const f = (k, ph, area) => { const Tag = area ? "textarea" : "input"; return <Tag className="ed-in" rows={area ? 2 : undefined} placeholder={ph} aria-label={ph} value={s[k] || ""} onChange={e => set({ [k]: e.target.value })} />; };
  const t = s.tabla || { filas: [] };
  const setT = patch => set({ tabla: { ...t, ...patch } });
  const updF = (j, patch) => setT({ filas: t.filas.map((x, k) => k === j ? { ...x, ...patch } : x) });
  return <div className="ed-sec">
    <div className="ed-h"><span className="grow">{ROMAN[i]}. {TIPOS[s.tipo]}</span>
      <button type="button" className="ed-ib press" disabled={i === 0} onClick={() => move(-1)} aria-label="Subir la sección"><Icon n="chevL" c="up" /></button>
      <button type="button" className="ed-ib press" disabled={i === total - 1} onClick={() => move(1)} aria-label="Bajar la sección"><Icon n="chev" c="down" /></button>
      <button type="button" className="ed-ib press" onClick={del} aria-label="Quitar la sección"><Icon n="close" /></button></div>
    <div className="ed-2">{f("titulo", "Título de la sección")}{f("nota", "Nota a la derecha (opcional)")}</div>
    {s.tipo === "elige" && <>
      <div className="ed-sub">Columna izquierda</div>{f("etiqueta", "Etiqueta, ej. Elige tu masa")}
      <div style={{ marginTop: 8 }}><Items label="Opción" list={s.items} onChange={v => set({ items: v })} /></div>
      <div className="ed-sub">Recuadro</div>{f("cajaEtiqueta", "Etiqueta del recuadro")}
      <div style={{ marginTop: 8 }}><Items label="Relleno" list={s.caja} onChange={v => set({ caja: v })} /></div>
    </>}
    {s.tipo === "platos" && <><div className="ed-sub">Platos</div><Items label="Plato" list={s.items} onChange={v => set({ items: v })} /></>}
    {s.tipo === "destacado" && <>
      <div className="ed-sub">Plato</div>
      <div className="ed-grid">{f("plato", "Nombre del plato")}{f("desc", "Descripción", true)}</div>
      <div className="ed-sub">Datos destacados (hasta 3)</div>
      <Items label="Dato" ph={["Ej. 5", "Ej. claras de huevo"]} list={(s.datos || []).map(x => ({ n: x.v, d: x.d }))} onChange={v => set({ datos: v.slice(0, 3).map(x => ({ v: x.n, d: x.d })) })} />
      <div className="ed-sub">Frase final</div>{f("extra", "Ej. Acompáñalo con aguacate fresco…")}
      <div className="ed-sub">Tabla (opcional)</div>
      <div className="ed-3"><input className="ed-in" aria-label="Título de la tabla" placeholder="Título de la tabla" value={t.etiqueta || ""} onChange={e => setT({ etiqueta: e.target.value })} />
        <input className="ed-in" aria-label="Columna 1" placeholder="Columna 1" value={t.c1 || ""} onChange={e => setT({ c1: e.target.value })} />
        <input className="ed-in" aria-label="Columna 2" placeholder="Columna 2" value={t.c2 || ""} onChange={e => setT({ c2: e.target.value })} /></div>
      <div className="ed-grid" style={{ marginTop: 8 }}>{(t.filas || []).map((r, j) => <div key={j} className="ed-item nut">
        <input className="ed-in" placeholder="Fila" aria-label={`Fila ${j + 1}`} value={r.n} onChange={e => updF(j, { n: e.target.value })} />
        <input className="ed-in" placeholder={t.c1} aria-label={`Fila ${j + 1}: ${t.c1}`} value={r.a} onChange={e => updF(j, { a: e.target.value })} />
        <input className="ed-in" placeholder={t.c2} aria-label={`Fila ${j + 1}: ${t.c2}`} value={r.b} onChange={e => updF(j, { b: e.target.value })} />
        <label className="ed-mark"><input type="checkbox" checked={!!r.marca} onChange={e => updF(j, { marca: e.target.checked })} />Resaltar</label>
        <button type="button" className="ed-ib press" aria-label={`Quitar la fila ${j + 1}`} onClick={() => setT({ filas: t.filas.filter((_, k) => k !== j) })}><Icon n="close" /></button>
      </div>)}<div><button type="button" className="ed-add" onClick={() => setT({ filas: [...(t.filas || []), { n: "", a: "", b: "" }] })}><Icon n="plus" />Agregar fila</button></div></div>
    </>}
  </div>;
}

const LOCAL = "mc-carta";
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL)); } catch { return null; } };
const writeLocal = v => { try { localStorage.setItem(LOCAL, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
const clone = o => JSON.parse(JSON.stringify(o));

export function MenuStudio() {
  useDocFonts();
  const { S, role, act, toast } = useMC();
  const edit = can(role, "compras");
  const online = Array.isArray(S.cartas);
  const list = online ? S.cartas : [];
  const first = () => list[0] ? { id: list[0].id, name: list[0].name, data: list[0].data } : (readLocal() || { id: null, name: "Desayunos", data: clone(MENU_DESAYUNOS) });
  const [c, setC] = useState(first);
  const [sure, setSure] = useState(false);
  const holder = useRef(); const timer = useRef(); const chain = useRef(Promise.resolve()); const idRef = useRef(c.id);
  const m = c.data;
  const P = usePaged(menuSpec(m));

  // Guarda solo, un momento después de dejar de escribir. Los guardados van en fila para no duplicar.
  const save = next => {
    if (!edit) return;
    if (!online) { writeLocal(next); return; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      chain.current = chain.current.then(() => act(async a => {
        const id = await a.guardarCarta({ id: idRef.current, name: next.name, data: next.data });
        if (!idRef.current) { idRef.current = id; setC(x => ({ ...x, id })); }
      }, null, { quiet: true }));
    }, 800);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = fn => setC(x => { const next = fn(x); save(next); return next; });
  const setM = patch => change(x => ({ ...x, data: { ...x.data, ...patch } }));
  const secs = m.secciones || [];
  const setSec = (i, patch) => setM({ secciones: secs.map((s, j) => j === i ? { ...s, ...patch } : s) });
  const move = (i, d) => { const a = secs.slice(); [a[i], a[i + d]] = [a[i + d], a[i]]; setM({ secciones: a }); };
  const open = x => { clearTimeout(timer.current); idRef.current = x.id; setC({ id: x.id, name: x.name, data: clone(x.data) }); setSure(false); };
  const create = (name, data) => { clearTimeout(timer.current); idRef.current = null; const next = { id: null, name, data }; setC(next); save(next); toast("Menú nuevo. Se guarda solo"); };
  const remove = () => {
    if (!sure) { setSure(true); setTimeout(() => setSure(false), 3500); return; }
    const id = c.id; const rest = list.filter(x => x.id !== id);
    if (id) act(a => a.borrarCarta(id), "Menú borrado");
    rest[0] ? open(rest[0]) : (idRef.current = null, setC({ id: null, name: "Desayunos", data: clone(MENU_DESAYUNOS) }));
  };
  const download = () => printDoc(holder.current, `Maracuyá — ${[m.titulo, m.enfasis].filter(Boolean).join(" ")}`.trim(), toast).catch(e => { console.error("PDF", e); toast("No se pudo armar el PDF. Inténtalo de nuevo."); });

  return <div className="studio">
    <div>
      {!online && <div className="note" style={{ marginTop: 0 }}><Icon n="alert" c="s" w="f" /><span>Los menús todavía no se guardan para todo el equipo: falta correr la migración <b>0013</b> en Supabase. Mientras tanto se guardan en este dispositivo.</span></div>}
      {online && <section className="sec" style={{ marginTop: online ? 0 : 14 }}><div className="sec-h">Menús guardados</div>
        <div className="ed-pick">{list.map(x => <button key={x.id} type="button" className="chip press" aria-pressed={x.id === c.id} onClick={() => open(x)}>{x.name}</button>)}
          {!c.id && <button type="button" className="chip press" aria-pressed="true">{c.name} · sin guardar</button>}
          {edit && <button type="button" className="chip press" onClick={() => create(`${c.name} (copia)`, clone(m))}><Icon n="copy" c="xs" />Duplicar</button>}
          {edit && <button type="button" className="chip press" onClick={() => create("Menú nuevo", { ...clone(MENU_DESAYUNOS), enfasis: "", secciones: [NUEVA.platos()] })}><Icon n="plus" c="xs" />Nuevo</button>}</div>
        <p className="sec-f">Cada menú se guarda solo. Para rotarlos, abre el que toque y descárgalo.</p></section>}
      <fieldset disabled={!edit} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <section className="sec"><div className="sec-h">Encabezado</div><div className="ed-sec">
          <div className="ed-grid">
            {online && <input className="ed-in" aria-label="Nombre del menú (solo para el equipo)" placeholder="Nombre para el equipo, ej. Desayunos · semana 2" value={c.name} onChange={e => change(x => ({ ...x, name: e.target.value }))} />}
            <input className="ed-in" aria-label="Línea superior" placeholder="Línea superior, ej. Especialidades culinarias" value={m.eyebrow || ""} onChange={e => setM({ eyebrow: e.target.value })} />
            <div className="ed-2"><input className="ed-in" aria-label="Título" placeholder="Título, ej. Menú de" value={m.titulo || ""} onChange={e => setM({ titulo: e.target.value })} />
              <input className="ed-in" aria-label="Título en cursiva verde" placeholder="En cursiva, ej. desayunos" value={m.enfasis || ""} onChange={e => setM({ enfasis: e.target.value })} /></div>
            <input className="ed-in" aria-label="Pie de página" placeholder="Pie de página" value={m.pie || ""} onChange={e => setM({ pie: e.target.value })} />
          </div></div></section>
        <section className="sec"><div className="sec-h">Secciones</div>
          {secs.map((s, i) => <SecEditor key={i} s={s} i={i} total={secs.length} set={p => setSec(i, p)} move={d => move(i, d)} del={() => setM({ secciones: secs.filter((_, j) => j !== i) })} />)}
          {edit && <div className="ed-pick">{Object.entries(TIPOS).map(([k, l]) => <button key={k} type="button" className="chip press" onClick={() => setM({ secciones: [...secs, NUEVA[k]()] })}><Icon n="plus" c="xs" />{l}</button>)}</div>}
          <p className="sec-f">Escribe «&» en un título y sale en cursiva, como en «Saludable & proteica».</p>
        </section>
        {edit && <section className="sec"><div className="group">
          <button type="button" className="row press" onClick={() => { if (confirm("¿Volver al menú de desayunos original? Se pierde lo que cambiaste en este menú.")) change(x => ({ ...x, data: clone(MENU_DESAYUNOS) })); }}><span className="grow"><span className="t">Volver a la plantilla de desayunos</span></span></button>
          {online && <button type="button" className="row press" onClick={remove}><span className="grow"><span className="t" style={{ color: "var(--danger)" }}>{sure ? "Toca otra vez para borrar este menú" : "Borrar este menú"}</span></span></button>}
        </div></section>}
      </fieldset>
    </div>
    <div className="prev-col">
      <div className="sec-h" style={{ marginTop: 6 }}>Así queda</div>
      <Sheets P={P} holder={holder} overMsg="Una sección es más larga que una hoja: divídela en dos secciones." />
      <div className="btns"><button type="button" className="btn press" onClick={download}><Icon n="receipt" w="f" />Descargar PDF</button></div>
      <p className="sec-f">En el teléfono: Descargar › Compartir › Guardar en Archivos o enviarlo por WhatsApp.</p>
    </div>
  </div>;
}

/* =================== Reporte del mes (para Dirección) =================== */
// Una o dos hojas con lo que pasó en el mes: ingresos, gastos, ganancia, ocupación, estadías,
// lo que falta por cobrar, nómina, dinero del equipo y daños del inventario.
const pad2 = n => String(n).padStart(2, "0");
export function buildReport(S, y, mo) {
  const pre = `${y}-${pad2(mo + 1)}`;
  const mesDe = (k) => { const d = new Date(y, mo + k, 1); return { y: d.getFullYear(), mo: d.getMonth(), pre: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` }; };
  const nightsIn = (yy, mm) => { const days = new Date(yy, mm + 1, 0).getDate(); let n = 0;
    for (let d = 1; d <= days; d++) { const s = `${yy}-${pad2(mm + 1)}-${pad2(d)}`; if (S.reservas.some(r => ["confirmada", "casa", "finalizada"].includes(r.state) && r.in <= s && s < r.out)) n++; }
    return { days, n }; };
  const cash = p => (S.payments || []).filter(x => x.date.startsWith(p)).reduce((s, x) => s + x.amount, 0);
  const gastosDe = p => (S.movs || []).filter(m => m.type === "gasto" && m.date.startsWith(p));
  const fin = c => { const ing = cash(c.pre), gas = gastosDe(c.pre).reduce((s, m) => s + m.usd, 0); return { ...c, ing, gas, gan: ing - gas }; };
  const meses = [-5, -4, -3, -2, -1, 0].map(k => fin(mesDe(k)));
  const A = meses[5], P = meses[4];
  const { days, n } = nightsIn(y, mo);
  const g = gastosDe(pre); const porCat = {}; g.forEach(m => { const k = S.cats?.[m.cat]?.parent || m.cat; porCat[k] = (porCat[k] || 0) + m.usd; });
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: S.cats?.[k]?.name || k || "Sin categoría", v, pct: A.gas ? Math.round(v / A.gas * 100) : 0, b: presupuestoDe(S, k, pre) }));
  const fin0 = `${y}-${pad2(mo + 1)}-${pad2(days)}`, ini = `${pre}-01`;
  const estadias = S.reservas.filter(r => ["confirmada", "casa", "finalizada"].includes(r.state) && r.in <= fin0 && r.out > ini).sort((a, b) => a.in < b.in ? -1 : 1)
    .map(r => ({ name: S.guests[r.g]?.name || "—", fechas: frange(r.in, r.out), people: r.people, total: r.total || 0, debe: Math.max(0, (r.total || 0) - (r.paid || 0)), plan: PLAN[r.plan]?.short || "" }));
  const porCobrar = S.reservas.filter(r => ["confirmada", "casa"].includes(r.state)).reduce((s, r) => s + Math.max(0, (r.total || 0) - (r.paid || 0)), 0);
  const aportes = (S.movs || []).filter(m => m.type === "inyeccion" && m.date.startsWith(pre)).reduce((s, m) => s + m.usd, 0);
  const nominaMes = (S.nom?.pays || []).filter(x => x.to.startsWith(pre)).reduce((s, x) => s + x.net, 0);
  const prestamos = (S.nom?.loans || []).reduce((s, l) => s + l.left, 0);
  const danos = (S.invMovs || []).filter(m => ["perdida", "dano"].includes(m.type) && new Date(m.at).toISOString().startsWith(pre))
    .map(m => { const it = (S.inv || []).find(i => i.id === m.item); return { what: `${m.type === "dano" ? "Dañado" : "Falta"}: ${fmtN(Math.abs(m.qty))} ${it?.name || ""}`, note: m.note }; });
  return { y, mo, mes: `${cap(MESL[mo])} ${y}`, meses, A, P, nights: n, days, occ: Math.round(n / days * 100), cats, estadias, porCobrar, aportes, nominaMes, prestamos, danos, emitido: TODAY };
}
const usd = v => `${v < 0 ? "− " : ""}$ ${fmtN(Math.round(Math.abs(v)))}`;
export function reportSpec(R) {
  const sec = (k, a, b, gap = 24) => ({ key: k, gap, keep: true, el: <div className="dz-sec"><h2>{a} <em>{b}</em></h2><span className="rule" /></div> });
  const c6 = { gridTemplateColumns: "minmax(0,1fr) 120px 120px 120px" };
  const blocks = [
    { key: "res", gap: 56, el: <section className="dz-who rp-who">
      <div><div className="dz-eyebrow">Ganancia del mes</div><div className={`rp-big ${R.A.gan < 0 ? "neg" : ""}`}>{usd(R.A.gan)}</div>
        <small className="rp-sub">{cap(MESL[R.P.mo])} cerró en {usd(R.P.gan)}</small></div>
      <div className="dz-boxes">
        <div><div className="dz-eyebrow">Ingresos</div><b>{usd(R.A.ing)}</b><small>pagos de reservas</small></div>
        <div><div className="dz-eyebrow">Gastos</div><b>{usd(R.A.gas)}</b><small>{R.cats.length ? `${R.cats.length} categorías` : "sin gastos anotados"}</small></div>
        <div><div className="dz-eyebrow">Ocupación</div><b>{R.occ} %</b><small>{R.nights} de {R.days} noches</small></div>
      </div></section> },
    ...(R.A.gas === 0 ? [{ key: "aviso", gap: 10, el: <p className="dz-note">Este mes no tiene gastos anotados en el panel: la ganancia real será menor.</p> }] : []),
    sec("h6", "Últimos", "seis meses"),
    { key: "t6h", gap: 12, keep: true, el: <div className="dz-tr h" style={c6}><span className="dz-eyebrow">Mes</span><span className="n dz-eyebrow">Ingresos</span><span className="n dz-eyebrow">Gastos</span><span className="n dz-eyebrow">Ganancia</span></div> },
    ...R.meses.map((m, i) => ({ key: `m${i}`, keep: i < 5, el: <div className={`dz-tr ${i === 5 ? "last rp-on" : ""}`} style={c6}><span>{cap(MESL[m.mo])} {m.y}</span>
      <span className="n">{usd(m.ing)}</span><span className="n">{usd(m.gas)}</span><span className={`n ${m.gan < 0 ? "rp-neg" : ""}`}><b>{usd(m.gan)}</b></span></div> })),
    ...(R.cats.length ? [sec("hc", "En qué se fue", "el dinero"),
      ...R.cats.map((c, i) => ({ key: `c${i}`, gap: i ? 0 : 12, el: <div className={`dz-calc rp-cat ${c.b && c.v > c.b ? "over" : ""}`}><span>{c.name}<i style={{ "--w": `${c.pct}%` }} /></span><span className="n">{usd(c.v)} <small>· {c.b ? (c.v > c.b ? `se pasó ${usd(c.v - c.b)} de ${usd(c.b)}` : `${Math.round(c.v / c.b * 100)} % de ${usd(c.b)}`) : `${c.pct} %`}</small></span></div> })),
      { key: "ct", el: <div className="dz-calc tot"><span>Total de gastos</span><span className="n">{usd(R.A.gas)}</span></div> }] : []),
    sec("he", "Estadías", "del mes"),
    ...(R.estadias.length ? R.estadias.map((e, i) => ({ key: `e${i}`, gap: i ? 0 : 12, keep: i < R.estadias.length - 1 && i < 1, el: <div className={`dz-tr ${i === R.estadias.length - 1 ? "last" : ""}`} style={{ gridTemplateColumns: "minmax(0,1fr) 150px 110px 110px" }}>
      <span><b>{e.name}</b> <small className="rp-muted">· {e.people} pers. · {e.plan}</small></span><span>{e.fechas}</span><span className="n">{usd(e.total)}</span><span className={`n ${e.debe ? "rp-debe" : "rp-muted"}`}>{e.debe ? `Falta ${usd(e.debe)}` : "Pagada"}</span></div> }))
      : [{ key: "e0", gap: 12, el: <p className="dz-note">No hubo estadías este mes.</p> }]),
    sec("hd", "Dinero", "y equipo"),
    { key: "din", gap: 12, el: <div className="rp-grid">
      <div><div className="dz-eyebrow">Por cobrar</div><b>{usd(R.porCobrar)}</b><small>saldos de reservas confirmadas</small></div>
      <div><div className="dz-eyebrow">Nómina pagada</div><b>{usd(R.nominaMes)}</b><small>sueldos de este mes</small></div>
      <div><div className="dz-eyebrow">Préstamos</div><b>{usd(R.prestamos)}</b><small>lo que el equipo le debe a la casa</small></div>
      <div><div className="dz-eyebrow">Aportes de Dirección</div><b>{usd(R.aportes)}</b><small>no suman a la ganancia</small></div>
    </div> },
    ...(R.danos.length ? [sec("hi", "Inventario:", "faltantes y daños"),
      ...R.danos.slice(0, 10).map((d, i) => ({ key: `d${i}`, gap: i ? 2 : 12, el: <p className="dz-note"><b>{d.what}</b>{d.note ? ` · ${d.note}` : ""}</p> }))] : []),
  ];
  const shell = (p, total, children) => <div className="dz rp" key={p}>
    <Frame />
    {p === 0 ? <><Horizon /><header className="dz-bhead">
      <img src="/logo/logo-dorado.svg" alt="Maracuyá · Relaxing Getaway" />
      <div className="r"><div className="dz-eyebrow">Reporte del mes · uso interno</div><h1>{cap(MESL[R.mo]).slice(0, -3)}<em>{MESL[R.mo].slice(-3)}</em> {R.y}</h1><div className="issued">Emitido el {longDate(R.emitido)} · montos en dólares</div></div>
    </header></> : <header className="dz-chead"><img src="/logo/logo-dorado.svg" alt="Maracuyá" /><div className="r"><div className="dz-eyebrow">Reporte del mes · continuación</div><b>{R.mes}</b></div></header>}
    <div className="dz-fill" data-fit>{children}</div>
    <footer className="dz-foot"><div className="line"><span className="dz-seal"><img src="/logo/simbolo.svg" alt="" /></span></div><p>Casa Maracuyá · Reporte de {R.mes} · Confidencial{hoja(p, total)}</p></footer>
  </div>;
  return { shell, blocks, cls: "rp" };
}
export function ReporteSheet() {
  useDocFonts();
  const { S, toast } = useMC();
  const [k, setK] = useState(0);
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k);
  const R = buildReport(S, d.getFullYear(), d.getMonth());
  const P = usePaged(reportSpec(R));
  const holder = useRef();
  const download = () => printDoc(holder.current, `Reporte Casa Maracuyá - ${R.mes}`, toast).catch(e => { console.error("PDF", e); toast("No se pudo armar el PDF. Inténtalo de nuevo."); });
  // Se carga solo al tocarlo: el armado del Excel no pesa en el resto del panel.
  const excel = () => import("./finanzas-excel.js").then(m => m.descargarExcelMes(S, d.getFullYear(), d.getMonth()))
    .catch(e => { console.error("Excel", e); toast("No se pudo armar el Excel. Inténtalo de nuevo."); });
  return <div className="form">
    <div className="dh-mes-nav rp-nav"><button type="button" className="press" onClick={() => setK(k - 1)} aria-label="Mes anterior"><Icon n="chevL" c="s" /></button>
      <span>{R.mes}</span><button type="button" className="press" onClick={() => setK(k + 1)} disabled={k >= 0} aria-label="Mes siguiente"><Icon n="chev" c="s" /></button></div>
    <Sheets P={P} holder={holder} overMsg="Algo no cupo en la hoja." />
    <div className="btns"><button type="button" className="btn press" onClick={download}><Icon n="receipt" w="f" />Descargar PDF</button>
      <button type="button" className="btn plain press" onClick={excel}><Icon n="receipt" w="f" />Descargar en Excel</button></div>
    <p className="sec-f">El PDF es el balance para leer; el Excel trae además cada movimiento y cada pago del mes para filtrarlos o revisarlos. En el teléfono se abre Compartir. Es de uso interno: lleva ganancias y nómina.</p>
  </div>;
}

/* =================== Recibo de pago de nómina =================== */
// Una hoja por pago: período, sueldo, descuentos, ajuste y neto, con lo que queda debiendo y la firma.
export function reciboSpec(r) {
  const fila = (t, v, cls = "") => <div className={`dz-calc ${cls}`}><span>{t}</span><span className="n">{v}</span></div>;
  const blocks = [
    { key: "who", gap: 56, el: <section className="dz-who">
      <div><div className="dz-eyebrow">Pagado a</div><div className="name">{r.nombre}</div>{r.cargo && <small className="rp-sub">{r.cargo}</small>}</div>
      <div className="dz-boxes">
        <div><div className="dz-eyebrow">Período</div><b>{r.periodo}</b><small>{r.frecuencia}</small></div>
        <div><div className="dz-eyebrow">Pagado el</div><b>{r.fecha}</b><small>{r.cuenta}</small></div>
      </div></section> },
    { key: "dh", gap: 30, keep: true, el: <div className="dz-sec"><h2>Detalle <em>del pago</em></h2><span className="rule" /></div> },
    { key: "det", gap: 14, el: <div className="rc-det">
      {fila("Sueldo del período", `$ ${fmtN(r.sueldo)}`)}
      {r.descuentos.map((d, i) => <div key={i}>{fila(<>{d.tipo === "adelanto" ? "Descuento de adelanto" : "Cuota de préstamo"}{d.queda != null && <small> · queda debiendo $ {fmtN(d.queda)}</small>}</>, `− $ ${fmtN(d.monto)}`)}</div>)}
      {r.ajuste ? fila(<>{r.ajuste > 0 ? "Bono" : "Descuento"}{r.motivo && <small> · {r.motivo}</small>}</>, `${r.ajuste > 0 ? "+" : "−"} $ ${fmtN(Math.abs(r.ajuste))}`) : null}
      {fila("Neto pagado", `$ ${fmtN(r.neto)}`, "tot")}
      {r.bs && <p className="dz-calc-sub" style={{ marginTop: 8 }}>Pagado en bolívares: Bs. {fmtBs(r.bs.monto)} a Bs. {r.bs.tasa.toLocaleString("es-VE", { maximumFractionDigits: 2 })} por dólar (tasa BCV del día).</p>}
    </div> },
    { key: "firma", gap: 70, el: <div className="rc-firmas"><div><span className="rule" /><small>Recibí conforme · {r.nombre}</small></div><div><span className="rule" /><small>Por Casa Maracuyá</small></div></div> },
  ];
  const shell = (p, total, children) => <div className="dz rp" key={p}>
    <Frame /><Horizon />
    <header className="dz-bhead">
      <img src="/logo/logo-dorado.svg" alt="Maracuyá · Relaxing Getaway" />
      <div className="r"><div className="dz-eyebrow">Recibo de pago · nómina</div><h1>Re<em>cibo</em></h1><div className="issued">Emitido el {longDate(TODAY)}</div></div>
    </header>
    <div className="dz-fill" data-fit>{children}</div>
    <footer className="dz-foot"><div className="line"><span className="dz-seal"><img src="/logo/simbolo.svg" alt="" /></span></div><p>Casa Maracuyá · Adícora, Falcón · Recibo de nómina{hoja(p, total)}</p></footer>
  </div>;
  return { shell, blocks, cls: "rp" };
}
export function ReciboSheet({ id }) {
  useDocFonts();
  const { S, toast } = useMC();
  const holder = useRef();
  const x = (S.nom?.pays || []).find(p => p.id === id);
  const per = x && (S.nom?.people || []).find(p => p.id === x.person);
  const mov = x && (S.movs || []).find(m => m.id === x.mov);
  const caja = mov && (S.cajas || []).find(c => c.id === mov.from);
  const r = x ? {
    nombre: per?.name || "—", cargo: per?.job || "",
    periodo: `${parse(x.from).getDate()} ${MES[parse(x.from).getMonth()].toLowerCase()} – ${parse(x.to).getDate()} ${MES[parse(x.to).getMonth()].toLowerCase()} ${parse(x.to).getFullYear()}`,
    frecuencia: { quincenal: "Quincenal", mensual: "Mensual", semanal: "Semanal" }[per?.freq] || "",
    fecha: mov ? fdate(mov.date) : fdate(new Date(x.at).toISOString().slice(0, 10)),
    cuenta: caja ? (caja.kind === "casa" ? caja.name : "Caja") : "",
    sueldo: x.salary, ajuste: x.adj, motivo: x.why, neto: x.net,
    descuentos: (x.cuts || []).filter(d => +d.monto > 0).map(d => {
      // Lo que quedó debiendo justo después de este pago: saldo de hoy + lo descontado en pagos posteriores.
      const l = (S.nom?.loans || []).find(l => l.id === d.prestamo_id);
      const luego = (S.nom?.pays || []).filter(o => o.person === x.person && o.at > x.at).flatMap(o => o.cuts || []).filter(c => c.prestamo_id === d.prestamo_id).reduce((s, c) => s + +c.monto, 0);
      return { tipo: d.tipo, monto: +d.monto, queda: l ? l.left + luego : null };
    }),
    bs: caja?.cur === "VES" && mov ? { monto: mov.amount, tasa: mov.rate || mov.amount / x.net } : null,
  } : null;
  const P = usePaged(r ? reciboSpec(r) : { shell: () => null, blocks: [] });
  if (!r) return <p className="sec-f">Este pago ya no está.</p>;
  const download = () => printDoc(holder.current, `Recibo ${r.nombre} - ${r.periodo}`, toast).catch(e => { console.error("PDF", e); toast("No se pudo armar el PDF. Inténtalo de nuevo."); });
  return <div className="form">
    <Sheets P={P} holder={holder} overMsg="Algo no cupo en la hoja." />
    <div className="btns"><button type="button" className="btn press" onClick={download}><Icon n="receipt" w="f" />Descargar recibo</button></div>
    <p className="sec-f">En el teléfono se abre Compartir para mandárselo por WhatsApp.</p>
  </div>;
}

/* =================== Menú de la estadía (para el huésped) =================== */
// d: { nombre, plan, personas, llegada, salida, dias: [{ fecha, items: [{ comida, plato, desc }] }] }. Sin precios.
export function estadiaSpec(d) {
  const blocks = [
    { key: "who", gap: 56, el: <section className="dz-who">
      <div><div className="dz-eyebrow">Preparado para</div><div className="name">{amp(d.nombre)}</div><small className="rp-sub">{d.plan}</small></div>
      <div className="dz-boxes">
        <div><div className="dz-eyebrow">Estadía</div><b>{frange(d.llegada, d.salida)}</b><small>{parse(d.salida).getFullYear()}</small></div>
        <div><div className="dz-eyebrow">Personas</div><b>{d.personas}</b><small>a la mesa</small></div>
      </div></section> },
    { key: "intro", gap: 26, el: <p className="es-intro">Cocinamos cada día con ingredientes frescos de la costa. Si algo cambia en sus gustos o alergias, avísennos y lo ajustamos.</p> },
    // Cada plato es su propio bloque: un día largo puede seguir en la hoja siguiente, y el título del día nunca queda solo.
    ...d.dias.flatMap((x, i) => {
      const f = parse(x.fecha);
      return [{ key: x.fecha, gap: i ? 18 : 26, keep: true, el: <div className="es-dh"><span className="es-dn">{cap(DIAL[f.getDay()])} <em>{f.getDate()} de {MESL[f.getMonth()]}</em></span><span className="rule" /></div> },
        ...x.items.map((it, j) => ({ key: `${x.fecha}-${it.comida}`, gap: 0, el: <div className={`es-it ${j === x.items.length - 1 ? "last" : ""}`}><span className="es-c">{it.comida}</span><div><div className="es-p">{it.plato}</div>{it.desc && <div className="es-d">{it.desc}</div>}</div></div> }))];
    }),
  ];
  const shell = (p, total, children) => <div className="dz rp" key={p}>
    <Frame /><Horizon />
    <header className="dz-bhead">
      <img src="/logo/logo-dorado.svg" alt="Maracuyá · Relaxing Getaway" />
      <div className="r"><div className="dz-eyebrow">Su estadía en la casa</div><h1>Me<em>nú</em></h1><div className="issued">{frange(d.llegada, d.salida)}</div></div>
    </header>
    <div className="dz-fill" data-fit style={p > 0 ? { marginTop: 44 } : undefined}>{children}</div>
    <footer className="dz-foot"><div className="line"><span className="dz-seal"><img src="/logo/simbolo.svg" alt="" /></span></div><p>Casa Maracuyá · Adícora, Falcón · Ingredientes frescos y locales{hoja(p, total)}</p></footer>
  </div>;
  return { shell, blocks, cls: "rp" };
}
export function EstadiaPdf({ d }) {
  useDocFonts();
  const { toast } = useMC();
  const holder = useRef();
  const P = usePaged(estadiaSpec(d));
  const download = () => printDoc(holder.current, `Menu ${d.nombre} - ${frange(d.llegada, d.salida)}`, toast).catch(e => { console.error("PDF", e); toast("No se pudo armar el PDF. Inténtalo de nuevo."); });
  return <>
    <Sheets P={P} holder={holder} overMsg="El menú no cupo en dos hojas." />
    <div className="btns"><button type="button" className="btn press" onClick={download}><Icon n="receipt" w="f" />Menú en PDF</button></div>
    <p className="sec-f">En el teléfono se abre Compartir para mandárselo al huésped por WhatsApp.</p>
  </>;
}
