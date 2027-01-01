// Cobros (migración 0017): código de reserva, pago con comprobante, cotización con código,
// cobros en espera de aprobación e historial de cada cliente.
import { useState, useEffect, useRef } from "react";
import { useMC, Icon, Seg, Chips, Switch, Err, KV, copy } from "./ui.jsx";
import { TODAY, PLAN, METODOS, METODO_MONEDA, SOLICITUD, cupo, ocupadas, addDays, diff, day, fdate, frange, money, ago, nights, anchoMonto, normCot, cotCorto } from "./util.js";
import { findGuest, leerFotoComprobante } from "../lib/api.js";
import { useBorrador } from "./borrador.jsx";
import { debeExtras, pagadoExtras, money as moneyX } from "./extras.jsx";
import RangoFechas from "../lib/RangoFechas.jsx";
import Telefono from "../lib/Telefono.jsx";

// Código de reserva CM-XXXXXX: la llave del huésped para todo lo demás (0017).
export function LocCard({ r, first, wa }) {
  const { toast } = useMC();
  const msg = r.lang === "en"
    ? `Hi ${first}! Your stay at Casa Maracuyá is confirmed ✨\nYour booking code is *${r.loc}*. Keep it: you will need it for everything during your stay.`
    : `¡Hola ${first}! Tu reserva en Casa Maracuyá está confirmada ✨\nTu código de reserva es *${r.loc}*. Guárdalo: lo vas a necesitar para todo durante tu estadía.`;
  return <div className="loc-card">
    <span className="loc-k">Código de reserva</span>
    <span className="loc-v" aria-label={`Código de reserva ${r.loc.split("").join(" ")}`}>{r.loc}</span>
    <div className="loc-b">
      <button className="btn small plain press" onClick={() => copy(r.loc, toast)}><Icon n="copy" w="f" />Copiar</button>
      <a className="btn small plain press" href={`${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><Icon n="chat" w="f" />Enviar por WhatsApp</a>
    </div>
  </div>;
}


// Un pago con su prueba: método, referencia o quién tiene el efectivo, y el comprobante.
export function PayRow({ p }) {
  const { act, toast } = useMC();
  const open = async () => { const w = window.open("", "_blank"); let url = null; await act(async a => { url = await a.verComprobante(p.proof); }, null, { quiet: true });
    if (url && w) w.location = url; else { w?.close(); toast("No se pudo abrir el comprobante"); } };
  const det = [p.method, p.currency === "Bs" && p.orig ? `Bs. ${p.orig.toLocaleString("es-VE")} a ${p.rate}` : "", p.ref ? `Ref. ${p.ref}` : "", p.cashWith ? `lo tiene ${p.cashWith}` : "", fdate(p.date)].filter(Boolean).join(" · ");
  return <div className="row"><span className={`ico ${p.check?.startsWith("No coincide") || p.check?.startsWith("Revisar") ? "ico-warn" : ""}`}><Icon n={p.refund ? "swap" : p.check?.startsWith("No coincide") || p.check?.startsWith("Revisar") ? "alert" : "check"} c="s" w="b" /></span><span className="grow"><span className="t">{p.kind} · {money(p.amount)}</span><span className="st">{det}</span>{p.check && p.check !== "Coincide con el comprobante" && <span className="st pay-check">{p.check}</span>}</span>
    {p.proof && <button type="button" className="btn small plain press" onClick={open}>Ver comprobante</button>}</div>;
}

// Campos del pago (método, monto, Bs. con tasa, referencia o efectivo, comprobante). Los usan
// «Registrar pago» y «Reserva pagada». tot: total de la estadía; before: lo ya pagado.
// La cotización: el código trae lo que se cobra. ctx: { plan, in, out, quoteId } de la reserva.
function useQuote(ctx, totIn, after) {
  const { S, role } = useMC();
  const jefe = ["direccion", "admin"].includes(role);   // 0056: Dirección y Administración no piden aprobación
  const linked = ctx.quoteId && (S.quotes || []).find(q => q.id === ctx.quoteId);
  const [code, setCode] = useState(linked ? linked.code : "");
  const [ok, setOk] = useState(!!linked);
  const [reason, setReason] = useState("");
  const q = code.trim() ? (S.quotes || []).find(x => x.code === normCot(code)) : null;
  const qTotal = q ? q.totals[ctx.plan] : null;
  const tot = ok && qTotal ? qTotal : totIn;
  const diffs = [];
  if (!code.trim()) diffs.push("No tiene cotización");
  else if (!q) diffs.push(cotCorto(code).length < 4 ? "Al código le faltan caracteres: son 4, después de COT-" : `No encuentro la cotización ${normCot(code)}`);
  else {
    if (q.until < TODAY && q.id !== ctx.quoteId) diffs.push(`La cotización venció el ${fdate(q.until)}`);
    if (q.in && (q.in !== ctx.in || q.out !== ctx.out)) diffs.push(`La cotización es del ${frange(q.in, q.out)}`);
    // 0025: una cotización para 6 no sirve para cobrarle a un grupo de 8 (las viejas sin personas no se comparan).
    if (q.people && ctx.people && q.people !== ctx.people) diffs.push(`La cotización es para ${q.people} personas y la reserva para ${ctx.people}`);
    if (qTotal == null) diffs.push(`La cotización no incluye el plan ${PLAN[ctx.plan]?.short || ctx.plan}`);
    else { if (tot > 0 && tot !== qTotal) diffs.push(`El total cotizado es ${money(qTotal)}`); if (after > qTotal) diffs.push(`Con este pago se cobraría ${money(after)}, más que los ${money(qTotal)} cotizados`); }
  }
  // El aviso sale cuando ya hay algo que comparar (código, total o monto), no con el formulario vacío.
  const show = diffs.length > 0 && (!!code.trim() || totIn > 0 || after > 0);
  const view = <section className="sec"><div className="sec-h">Cotización</div>
    <div className="group"><div className="row"><label className="k" htmlFor="payCot">Código</label><span className="pre">COT-</span><input id="payCot" className="field-in cot-in" value={cotCorto(code)} onChange={e => { setCode(cotCorto(e.target.value)); setOk(false); }} placeholder="48K2" maxLength={12} autoCapitalize="characters" spellCheck={false} autoComplete="off" autoCapitalize="characters" style={{ textTransform: "uppercase" }} /></div></div>
    {q && qTotal != null && <div className={`quote ${ok ? "ok" : ""}`}>
      <div className="q-h"><b>{q.code}</b><span>{q.name} · {q.in ? frange(q.in, q.out) : `${q.nights} noches`}{q.people ? ` · ${q.people} personas` : ""} · vence {fdate(q.until)}</span></div>
      <div className="q-t"><span>Se cobra · {PLAN[ctx.plan]?.short}</span><b>{money(qTotal)}</b></div>
      {ok ? <span className="q-ok"><Icon n="check" c="s" w="b" />Confirmado: el total es el de la cotización</span>
        : <button type="button" className="btn small press" onClick={() => setOk(true)}><Icon n="check" w="b" />Confirmar lo que se cobra</button>}
    </div>}
    {show && <div className="aprob-card">
      <div className="ap-head"><span className="ap-ico"><Icon n="alert" c="s" w="f" /></span>
        <div><b>{jefe ? "No coincide con la cotización" : "Este cobro necesita aprobación"}</b><span>{jefe ? "Como eres Dirección, se registra directo con el motivo que escribas." : `No coincide con la cotización${q ? ` ${q.code}` : ""}.`}</span></div></div>
      {q && qTotal != null && after > qTotal && <div className="ap-cmp">
        <div><span>Cotizado</span><b>{money(qTotal)}</b></div>
        <div><span>Con este pago</span><b>{money(after)}</b></div>
        <div className="dif"><span>Diferencia</span><b>+{money(after - qTotal)}</b></div></div>}
      {diffs.filter(d => !(q && qTotal != null && after > qTotal && d.startsWith("Con este pago"))).length > 0 &&
        <ul className="ap-list">{diffs.filter(d => !(q && qTotal != null && after > qTotal && d.startsWith("Con este pago"))).map(d => <li key={d}>{d}</li>)}</ul>}
      <label htmlFor="payWhy" className="ap-l">¿Por qué es distinto?</label>
      <textarea id="payWhy" className="field-full" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej.: se sumaron 2 personas y el cliente ya pagó la diferencia" />
      <p className="ap-foot"><Icon n={jefe ? "check" : "clock"} c="s" />{jefe ? "Se registra al guardar y el motivo queda anotado en el pago." : "El pago queda en espera hasta que Administración lo apruebe."}</p></div>}
  </section>;
  return { view, q, tot, diffs, show, reason, jefe, rawCode: code, setCode, setReason, code: q ? q.code : normCot(code), locked: ok && qTotal != null };
}

// 0035: uno o varios pagos a la vez (por ejemplo 4 transferencias), cada uno con su método, monto,
// referencia y comprobante. La reserva se confirma con el primer abono; lo normal es el 70 %.
const ABONO_NORMAL = 70, DIAS_SALDO = 7;
const num = v => { const n = Number(String(v).replace(/\./g, "").replace(",", ".")); return isNaN(n) ? NaN : n; };
const numUsd = v => Number(String(v).replace(",", "."));
function usePay(tot, before, opens, llegada) {
  const { me, S, role } = useMC();
  const jefe = ["direccion", "admin"].includes(role);
  const tasaHoy = S.tasa?.eur ? String(S.tasa.eur).replace(".", ",") : "";
  const nuevo = () => ({ k: Math.random().toString(36).slice(2), amt: "", method: METODOS[0], rate: tasaHoy, ref: "", sinRef: false, notaRef: "", cashWith: me?.name || "", file: null, preview: "" });
  const [items, setItems] = useState(() => [nuevo()]);
  useEffect(() => { if (tasaHoy) setItems(xs => xs.map(x => x.rate ? x : { ...x, rate: tasaHoy })); }, [tasaHoy]); // eslint-disable-line react-hooks/exhaustive-deps
  const upd = (k, patch) => setItems(xs => xs.map(x => x.k === k ? { ...x, ...patch } : x));
  const calc = it => { const moneda = METODO_MONEDA[it.method] || "USD", bs = moneda === "Bs", cash = it.method.startsWith("Efectivo");
    const usd = bs ? (num(it.amt) > 0 && numUsd(it.rate) > 0 ? Math.round(num(it.amt) / numUsd(it.rate) * 100) / 100 : NaN) : numUsd(it.amt);
    return { moneda, bs, cash, usd }; };
  const sum = items.reduce((t, it) => t + (calc(it).usd > 0 ? calc(it).usd : 0), 0);
  const after = before + sum; const falta = tot > 0 ? Math.max(tot - after, 0) : NaN;
  const pct = tot > 0 ? Math.min(100, Math.floor(after / tot * 100)) : null;
  const confirms = opens && sum > 0;
  const completes = tot > 0 && after >= tot;
  const vence = llegada ? addDays(llegada, -DIAS_SALDO) : null;
  const dias = llegada ? diff(TODAY, llegada) : null;
  // Se pueden elegir varias fotos a la vez (como al seleccionar fotos en el teléfono): la primera queda en
  // este pago y cada una de las otras abre su propio pago, con el mismo método, para escribir su monto y referencia.
  const conFoto = f => ({ file: f, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : "" });
  const pick = (k, e) => { const fs = [...(e.target.files || [])]; e.target.value = ""; if (!fs.length) return;
    const nuevos = fs.map((f, j) => ({ k: j === 0 ? k : Math.random().toString(36).slice(2), f }));
    setItems(xs => { const i = xs.findIndex(x => x.k === k); if (i < 0) return xs;
      const base = xs[i], extra = nuevos.slice(1, 1 + Math.max(0, 20 - xs.length)).map(({ k: kk, f }) => ({ ...nuevo(), k: kk, method: base.method, ...conFoto(f) }));
      return [...xs.slice(0, i), { ...base, ...conFoto(fs[0]) }, ...extra, ...xs.slice(i + 1)]; });
    nuevos.forEach(({ k: kk, f }) => leer(kk, f)); };
  // 0036: lectura automática. Llena solo los campos vacíos y deja todo a la vista para que se revise.
  const leer = async (k, f) => {
    if (!/^image\//.test(f.type) && f.type !== "application/pdf") return;
    upd(k, { lectura: { estado: "leyendo" } });
    const d = await leerFotoComprobante(f);
    if (d?.error) return upd(k, { lectura: { estado: d.error === "sin_saldo" || d.error === "sin_llave" || d.error === "llave_invalida" ? "apagada" : "error", texto: d.mensaje } });
    if (!d.es_comprobante) return upd(k, { lectura: { estado: "no", texto: d.nota || "No parece un comprobante de pago", leido: d } });
    // 0036: el panel NO llena nada. Guarda lo que leyó para compararlo con lo que escribe quien cobra.
    upd(k, { lectura: { estado: "ok", leido: d } });
  };
  // Compara lo escrito con lo que dice el comprobante. Devuelve { tono, titulo, lineas, nota } o null.
  const verificar = it => { const L = it.lectura; if (!L || L.estado === "leyendo") return null; const c = calc(it);
    if (L.estado === "apagada" || L.estado === "error") return { tono: "info", titulo: "No se pudo revisar el comprobante", lineas: ["Se guarda la foto igual. Revisa tú que el monto y la referencia coincidan."], nota: "" };
    const d = L.leido || {};
    if (L.estado === "no") return { tono: "warn", titulo: "No parece un comprobante de pago", lineas: [L.texto], nota: `Revisar: el archivo no parece un comprobante (${L.texto})` };
    const lineas = [], dif = [];
    const leidoTxt = [d.metodo && d.metodo !== "No se ve" ? d.metodo : "", d.monto ? `${d.moneda === "Bs" ? "Bs." : d.moneda === "USD" ? "$" : d.moneda} ${Number(d.monto).toLocaleString("es-VE")}` : "", d.referencia ? `Ref. ${d.referencia}` : ""].filter(Boolean).join(" · ");
    if (d.seguridad === "baja") dif.push("la foto no se ve clara");
    if (d.moneda && !["USD", "Bs", "No se ve"].includes(d.moneda)) dif.push(`el pago es en ${{ COP: "pesos colombianos", EUR: "euros" }[d.moneda] || "otra moneda"}`);
    const escrito = c.bs ? num(it.amt) : numUsd(it.amt);
    if (d.monto > 0 && escrito > 0 && ["USD", "Bs"].includes(d.moneda)) {
      if ((d.moneda === "Bs") !== c.bs) dif.push(`el comprobante es en ${d.moneda === "Bs" ? "bolívares" : "dólares"}`);
      else if (Math.abs(d.monto - escrito) > Math.max(1, d.monto * 0.005)) dif.push(`el monto del comprobante es ${d.moneda === "Bs" ? "Bs." : "$"} ${Number(d.monto).toLocaleString("es-VE")} y escribiste ${c.bs ? "Bs." : "$"} ${escrito.toLocaleString("es-VE")}`);
    }
    const nr = v => String(v || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    // Binance da un ID de la orden distinto a quien paga y a quien recibe: ahí no se compara la referencia.
    if (d.referencia && !c.cash && it.ref.trim() && it.method !== "Binance (USDT)") { const a = nr(d.referencia), b = nr(it.ref); if (a && b && !a.includes(b) && !b.includes(a)) dif.push(`la referencia del comprobante es ${d.referencia}`); }
    const mapa = { "Zelle": "Zelle", "Binance (USDT)": "Binance (USDT)", "Pago móvil": "Pago móvil", "Transferencia Bs": "Pago móvil" };
    if (mapa[d.metodo] && mapa[d.metodo] !== it.method && !c.cash) dif.push(`el comprobante parece de ${d.metodo}`);
    if (leidoTxt) lineas.push(`Se lee: ${leidoTxt}`);
    if (!dif.length) return { tono: "ok", titulo: escrito > 0 ? "Coincide con el comprobante" : "Comprobante leído", lineas, nota: escrito > 0 ? "Coincide con el comprobante" : "" };
    return { tono: "warn", titulo: "No coincide del todo con el comprobante", lineas: [...lineas, ...dif.map(x => x.charAt(0).toUpperCase() + x.slice(1) + ".")],
      nota: `No coincide con el comprobante: ${dif.join("; ")}`.slice(0, 400), dif: true };
  };
  const check = () => {
    if (items.some(it => it.lectura?.estado === "leyendo")) return "Espera un momento: todavía se está leyendo un comprobante.";
    if (!(tot > 0)) return "Escribe el total de la estadía.";
    const refs = new Set();
    for (let i = 0; i < items.length; i++) { const it = items[i], c = calc(it), pre = items.length > 1 ? `Pago ${i + 1}: ` : "";
      if (c.bs && !(num(it.amt) > 0)) return pre + "escribe el monto en bolívares.";
      if (c.bs && !(numUsd(it.rate) > 0)) return pre + "escribe la tasa BCV del euro.";
      if (!(c.usd > 0)) return pre + "escribe el monto que recibiste.";
      if (!c.cash && it.sinRef && jefe) { if (it.notaRef.trim().length < 5) return pre + "escribe por qué no tienes la referencia."; }
      else if (!c.cash && it.ref.trim().length < 4) return pre + "escribe la referencia del pago.";
      if (!c.cash && !(it.sinRef && jefe)) { const key = it.method + "|" + it.ref.replace(/[^A-Za-z0-9]/g, "").toUpperCase(); if (refs.has(key)) return pre + "esa referencia está repetida en otro pago."; refs.add(key); }
      if (c.cash && it.cashWith.trim().length < 2) return pre + "anota quién tiene el dinero en efectivo.";
      if (!it.file) return pre + (c.cash ? "sube la foto del recibo firmado por el cliente." : "sube el comprobante del pago.");
    }
    return "";
  };
  const payloads = paths => items.map((it, i) => { const c = calc(it);
    return { monto: c.bs ? null : c.usd, metodo: it.method, moneda: c.moneda, monto_original: c.bs ? num(it.amt) : null, tasa: c.bs ? numUsd(it.rate) : null,
      referencia: c.cash || (it.sinRef && jefe) ? "" : it.ref.trim(), ...(!c.cash && it.sinRef && jefe ? { sin_referencia: true, nota_referencia: it.notaRef.trim() } : {}), comprobante: paths[i], efectivo_lo_tiene: c.cash ? it.cashWith.trim() : "", verificacion: verificar(it)?.nota || "" }; });
  const files = items.map(it => it.file);
  const avisos = [];
  if (opens && sum > 0 && pct != null && pct < ABONO_NORMAL) avisos.push(`El abono es del ${pct} %. Lo normal para reservar es el ${ABONO_NORMAL} %: puedes seguir igual.`);
  if (sum > 0 && falta > 0 && dias != null && dias < DIAS_SALDO) avisos.push(`Faltan ${Math.max(dias, 0)} días para la llegada: lo normal es cobrar el 100 % de una vez. El saldo se cobra antes de entrar a la casa.`);
  const summary = <>
    <div className="pay-sum four" aria-live="polite">
      <div><span>Total</span><b>{tot > 0 ? money(tot) : "—"}</b></div>
      <div><span>Pagado</span><b>{money(after)}</b></div>
      <div className={pct == null ? "" : pct >= 100 ? "ok" : pct >= ABONO_NORMAL ? "mid" : "due"}><span>Pagando</span><b>{pct == null ? "—" : `${pct} %`}</b></div>
      <div className={falta > 0 ? "due" : "ok"}><span>{falta > 0 ? "Falta" : "Completo"}</span><b>{falta > 0 ? money(falta) : tot > 0 ? "100 %" : "—"}</b></div>
    </div>
    {falta > 0 && sum > 0 && vence && <p className="sec-f pay-vence">El saldo de {money(falta)} vence el {fdate(vence)}, una semana antes de la llegada. Recepción recibe el recordatorio 10 días antes.</p>}
    {avisos.length > 0 && <div className="quote warn"><div className="q-h"><Icon n="alert" c="s" w="f" /><b>Ojo</b></div>{avisos.map(a => <span key={a} className="q-f" style={{ color: "var(--ink)" }}>{a}</span>)}</div>}
  </>;
  const fields = <>
    {items.map((it, i) => { const c = calc(it), sx = i ? `-${i}` : "";
      return <div key={it.k} className="pay-item">
        <section className="sec"><div className="sec-h pay-h"><span>{items.length > 1 ? `Pago ${i + 1} · cómo pagó` : "Cómo pagó"}</span>
          {items.length > 1 && <button type="button" className="link-btn" onClick={() => setItems(xs => xs.filter(x => x.k !== it.k))}>Quitar</button>}</div>
          <Chips value={it.method} onChange={v => upd(it.k, { method: v })} label={`Método del pago ${i + 1}`} options={METODOS.map(m => [m, m])} /></section>
        <section className="sec"><div className="group">
          <div className="row"><label className="k" htmlFor={`payAmt${sx}`}>{c.bs ? "Monto en Bs." : "Monto recibido"}</label><span className="pre">{c.bs ? "Bs." : "$"}</span><input id={`payAmt${sx}`} style={anchoMonto(it.amt)} className="field-in money" inputMode="decimal" placeholder="0" value={it.amt} onChange={e => upd(it.k, { amt: e.target.value })} /></div>
          {c.bs && <div className="row"><label className="k" htmlFor={`payRate${sx}`}>Tasa BCV del euro{S.tasa?.fecha ? <small className="k-sub">del {fdate(S.tasa.fecha)}</small> : null}</label><span className="pre">Bs./€</span><input id={`payRate${sx}`} style={anchoMonto(it.rate)} className="field-in money" inputMode="decimal" placeholder="0" value={it.rate} onChange={e => upd(it.k, { rate: e.target.value })} /></div>}
          {c.bs && <div className="row"><span className="k">Equivale a</span><span className="val">{c.usd > 0 ? money(c.usd) : "—"}</span></div>}
          {!c.cash && !(it.sinRef && jefe) && <div className="row"><label className="k" htmlFor={`payRef${sx}`}>Referencia</label><input id={`payRef${sx}`} className="field-in" value={it.ref} onChange={e => upd(it.k, { ref: e.target.value })} autoComplete="off" placeholder={it.method === "Binance (USDT)" ? "ID de la orden" : "Número de referencia"} /></div>}
          {!c.cash && jefe && <div className="row"><label className="k" htmlFor={`paySinRef${sx}`}>No tengo la referencia<small className="k-sub">reservas viejas o si el cliente no la envió</small></label><Switch id={`paySinRef${sx}`} checked={it.sinRef} onChange={v => upd(it.k, { sinRef: v })} /></div>}
          {!c.cash && jefe && it.sinRef && <div className="row"><label className="k" htmlFor={`payNotaRef${sx}`}>¿Por qué?</label><input id={`payNotaRef${sx}`} className="field-in" value={it.notaRef} onChange={e => upd(it.k, { notaRef: e.target.value })} autoComplete="off" placeholder="Ej.: reserva de diciembre, no tengo la orden" maxLength={300} /></div>}
          {c.cash && <div className="row"><label className="k" htmlFor={`payCash${sx}`}>Quién tiene el dinero</label><input id={`payCash${sx}`} className="field-in" value={it.cashWith} onChange={e => upd(it.k, { cashWith: e.target.value })} autoComplete="off" /></div>}
        </div></section>
        <section className="sec"><div className="sec-h">{c.cash ? "Recibo firmado por el cliente" : "Comprobante"}</div>
          <label className="proof press" htmlFor={`payProof${sx}`}>
            {it.preview ? <img src={it.preview} alt={`Comprobante del pago ${i + 1}`} /> : <span className="ico"><Icon n={it.file ? "check" : "camera"} c="s" /></span>}
            <span className="grow"><span className="t">{it.file ? (it.preview ? "Cambiar la foto" : it.file.name) : c.cash ? "Foto del recibo firmado" : "Subir foto o PDF del comprobante"}</span>
              <span className="st">{c.cash ? "El cliente firma el recibo de caja y le tomas una foto" : it.file ? "Captura de la transferencia, pago móvil, Zelle o Binance" : "Puedes elegir varias fotos a la vez. El panel revisa que coincidan con lo que escribas"}</span></span>
            <input type="file" id={`payProof${sx}`} accept="image/*,application/pdf" multiple className="sr" onChange={e => pick(it.k, e)} /></label>
          {it.lectura?.estado === "leyendo" && <p className="lectura leyendo" aria-live="polite">Revisando el comprobante…</p>}
          {(() => { const v = verificar(it); if (!v) return null;
            return <div className={`quote ${v.tono} verif`} aria-live="polite"><div className="q-h"><Icon n={v.tono === "ok" ? "check" : v.tono === "warn" ? "alert" : "receipt"} c="s" w="f" /><b>{v.titulo}</b></div>
              {v.lineas.map(l => <span key={l} className="q-f">{l}</span>)}
              {v.dif && <span className="q-f">Puedes registrarlo igual: el pago queda guardado con esta nota para que se revise.</span>}</div>; })()}
        </section>
      </div>; })}
    {items.length < 20 && <button type="button" className="btn plain press add-pay" onClick={() => setItems(xs => [...xs, nuevo()])}><Icon n="plus" w="b" />Agregar otro pago</button>}
  </>;
  // Para el borrador: los pagos sin fotos ni lecturas, y cómo ponerlos de nuevo.
  const borrador = items.map(({ k, file, preview, lectura, ...r }) => r); // eslint-disable-line no-unused-vars
  const restaurar = xs => Array.isArray(xs) && xs.length && setItems(xs.map(x => ({ ...nuevo(), ...x, file: null, preview: "" })));
  return { summary, fields, check, payloads, files, confirms, completes, falta, after, pct, count: items.length, borrador, restaurar };
}

// Después de confirmar: el comprobante sale solo por correo y se avisa el código.
async function afterConfirm(act, toast, id, res) {
  await act(async a => { const c = await a.enviarComprobante(id);
    toast(`Confirmada · ${res.localizador || ""}. ${c?.sinCorreo ? "No tiene correo anotado: envíale el código por WhatsApp" : `Comprobante y acceso a Mi reserva enviados a ${c.to}`}`); }, null);
}

/* ---------- Historial del cliente (solo Dirección): la bitácora que nadie puede borrar ---------- */
const H_STATE = { nueva: "Nueva", conversacion: "En conversación", pre: "Apartada", confirmada: "Confirmada", casa: "En casa", finalizada: "Salió", rechazada: "Sin cupo", vencida: "Vencida", cancelada: "Cancelada" };
export function histLine(e, S) {
  const c = e.cambios || {}; const ch = k => Array.isArray(c[k]) ? c[k] : null; const m = v => money(+v || 0);
  const res = e.reserva_id && S.reservas.find(r => r.id === e.reserva_id); const tag = res ? ` · ${res.loc || res.code}` : "";
  if (e.tabla === "reservas") {
    if (e.accion === "insert") return { t: `Reserva creada${tag}`, s: `${frange(c.llegada, c.salida)} · ${c.personas} personas · llegó por ${c.canal}` };
    if (e.accion === "delete") return { t: `Reserva borrada${tag}`, s: `${frange(c.llegada, c.salida)}`, raro: true };
    const out = []; let raro = false;
    if (ch("estado")) { out.push(`${H_STATE[ch("estado")[0]] || ch("estado")[0]} → ${H_STATE[ch("estado")[1]] || ch("estado")[1]}`); if (ch("estado")[1] === "cancelada") raro = true; }
    if (ch("localizador") && ch("localizador")[1]) out.push(`código ${ch("localizador")[1]}`);
    if (ch("total")) { out.push(`total ${m(ch("total")[0])} → ${m(ch("total")[1])}`); if (+ch("total")[0] > 0) raro = true; }
    if (ch("pagado")) out.push(`pagado ${m(ch("pagado")[0])} → ${m(ch("pagado")[1])}`);
    if (ch("llegada") || ch("salida")) out.push("cambiaron las fechas");
    if (ch("personas")) out.push(`personas ${ch("personas")[0]} → ${ch("personas")[1]}`);
    if (ch("plan")) out.push(`plan ${ch("plan")[0]} → ${ch("plan")[1]}`);
    if (ch("cotizacion_id")) out.push("se unió a su cotización");
    return out.length ? { t: `Reserva${tag}`, s: out.join(" · "), raro } : null;
  }
  if (e.tabla === "pagos") {
    if (e.accion === "insert") return { t: `Pago ${m(c.monto)}${tag}`, s: [c.metodo, c.moneda === "Bs" ? `Bs. ${c.monto_original} a ${c.tasa}` : "", c.referencia ? `Ref. ${c.referencia}` : "", c.efectivo_lo_tiene ? `efectivo con ${c.efectivo_lo_tiene}` : ""].filter(Boolean).join(" · ") };
    return { t: e.accion === "delete" ? `Pago borrado${tag}` : `Pago modificado${tag}`, s: Object.keys(c).join(", "), raro: true };
  }
  if (e.tabla === "cotizaciones") {
    if (e.accion === "insert") return { t: `Cotización ${c.codigo}`, s: `${Object.entries(c.totales || {}).map(([k, v]) => `${PLAN[k]?.short || k} ${m(v)}`).join(" · ")}${c.llegada ? ` · ${frange(c.llegada, c.salida)}` : ""} · vence ${fdate(c.vence)}` };
    if (ch("reserva_id")) return { t: "Cotización unida a la reserva" + tag, s: "" };
    return { t: "Cotización modificada", s: Object.keys(c).join(", "), raro: true };
  }
  if (e.tabla === "aprobaciones") {
    if (e.accion === "insert") return { t: `Cobro fuera de lo normal${tag}`, s: `${c.detalle} · motivo: ${c.motivo}`, raro: true };
    if (ch("estado")) return { t: `Cobro ${ch("estado")[1] === "aprobada" ? "aprobado" : ch("estado")[1] === "rechazada" ? "rechazado" : ch("estado")[1]}${tag}`, s: c.nota ? (Array.isArray(c.nota) ? c.nota[1] : c.nota) : "", raro: ch("estado")[1] === "rechazada" };
    return null;
  }
  if (e.tabla === "conversaciones") return e.accion === "insert" ? { t: `Nota de la conversación${tag}`, s: c.texto } : { t: `Nota cambiada o borrada${tag}`, s: "", raro: true };
  if (e.tabla === "huespedes") {
    if (e.accion === "insert") return { t: "Cliente registrado", s: [c.telefono, c.email].filter(Boolean).join(" · ") };
    const k = Object.keys(c).map(x => ({ nombre: "nombre", telefono: "teléfono", email: "correo", documento: "documento" }[x] || x));
    return { t: "Cambiaron sus datos", s: k.join(", "), raro: Object.keys(c).some(x => Array.isArray(c[x]) && (x === "documento" ? c[x][0] === "anterior" : ["telefono","email"].includes(x) && c[x][0])) };
  }
  return null;
}
export function HistorySheet({ id }) {
  const { S, act } = useMC();
  const g = S.guests[id] || { name: "Cliente" };
  const [rows, setRows] = useState(null); const [only, setOnly] = useState("todo");
  useEffect(() => { let on = true; act(async a => { const d = await a.historial(id); if (on) setRows(d); }, null, { quiet: true }).then(er => { if (er && on) setRows([]); }); return () => { on = false; }; }, [id]);
  const who = uid => uid ? ((S.team.find(p => p.id === uid) || {}).name || "Alguien del equipo") : "El sistema";
  const items = (rows || []).map(e => ({ e, l: histLine(e, S) })).filter(x => x.l && (only === "todo" || x.l.raro));
  return <div className="form">
    <div className="res-hero" style={{ paddingBottom: 6 }}><div><h3>{g.name}</h3><div className="st">Todo lo que pasó con este cliente. Nadie puede borrar ni cambiar este historial.</div></div></div>
    <Seg value={only} onChange={setOnly} label="Mostrar" options={[["todo", "Todo"], ["raro", "Fuera de lo normal"]]} />
    <section className="sec">{rows == null ? <p className="sec-f">Cargando…</p> : items.length ? <div className="group hist">{items.map(({ e, l }) => <div key={e.id} className={`row ${l.raro ? "raro" : ""}`}>
      <span className="ico">{l.raro ? <Icon n="alert" c="s" w="f" /> : <Icon n="check" c="s" w="b" />}</span>
      <span className="grow"><span className="t">{l.t}</span>{l.s && <span className="st">{l.s}</span>}<span className="st">{who(e.quien)} · {new Date(e.cuando).toLocaleString("es-VE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></span></div>)}</div>
      : <p className="sec-f">{only === "raro" ? "Nada fuera de lo normal con este cliente." : "Todavía no hay movimientos anotados."}</p>}</section>
  </div>;
}

/* ---------- Cobro en espera: Administración o Dirección lo aprueba o lo rechaza ---------- */
export function ApprovalSheet({ id }) {
  const { S, act, toast, openSheet, me, role } = useMC();
  const a = (S.approvals || []).find(x => x.id === id);
  const [note, setNote] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  if (!a) return <p className="sec-f">Esta solicitud ya no existe.</p>;
  const r = S.reservas.find(x => x.id === a.res); const g = r ? S.guests[r.g] || {} : {};
  const q = a.quoteId && (S.quotes || []).find(x => x.id === a.quoteId);
  const who = id => (S.team.find(p => p.id === id) || {}).name || "Alguien del equipo";
  const p = a.pay; const usd = p.monto || (p.monto_original && p.tasa ? Math.round(p.monto_original / p.tasa * 100) / 100 : 0);
  const mine = a.by === me?.id && role !== "direccion";
  const decide = async ok => { setErr(""); if (!ok && note.trim().length < 3) return setErr("Escribe por qué se rechaza.");
    setBusy(true); let res = null; const er = await act(async x => { res = await x.resolverAprobacion(a.id, ok, note.trim()); }, null);
    setBusy(false); if (er) return setErr(er);
    if (ok && res?.confirmada) await afterConfirm(act, toast, a.res, res); else toast(ok ? "Cobro aprobado y registrado" : "Cobro rechazado");
    if (r) openSheet("res", { id: r.id }); };
  const proof = async () => { const w = window.open("", "_blank"); let url = null; await act(async x => { url = await x.verComprobante(p.comprobante); }, null, { quiet: true }); if (url && w) w.location = url; else w?.close(); };
  return <div className="form">
    <div className="res-hero" style={{ paddingBottom: 6 }}><div><h3>{g.name || "Reserva"}</h3><div className="st">{r ? `${frange(r.in, r.out)} · ${PLAN[r.plan]?.name} · ${r.people} personas` : ""}</div></div></div>
    <div className="quote warn"><div className="q-h"><Icon n="alert" c="s" w="f" /><b>Lo que no coincide</b></div><p className="q-f" style={{ color: "var(--ink)", fontSize: 14.5 }}>{a.detail}</p>
      <span className="q-l">Motivo de {who(a.by)}</span><p className="q-f" style={{ color: "var(--ink)", fontSize: 14.5 }}>{a.reason}</p></div>
    <section className="sec"><div className="sec-h">El pago</div><div className="group kv">
      <KV k="Monto" v={money(usd)} />{p.moneda === "Bs" && <KV k="En bolívares" v={`Bs. ${Number(p.monto_original).toLocaleString("es-VE")} a ${p.tasa}`} />}
      <KV k="Método" v={p.metodo} />{p.referencia ? <KV k="Referencia" v={p.referencia} /> : <KV k="Tiene el efectivo" v={p.efectivo_lo_tiene} />}
      <KV k="Total que quedaría" v={p.total ? money(p.total) : "—"} /><KV k="Cotización" v={q ? `${q.code} · ${money(q.totals[r?.plan])}` : "Sin cotización"} />
      <KV k="Pedido" v={`${who(a.by)} · ${ago(a.at)}`} /></div>
      {p.comprobante && <div className="btns" style={{ marginTop: 10 }}><button type="button" className="btn plain press" onClick={proof}><Icon n="receipt" w="f" />Ver comprobante</button></div>}</section>
    {a.state === "pendiente" ? <>
      <section className="sec"><div className="group"><div className="row"><label htmlFor="apNote" className="sr">Nota</label><textarea id="apNote" className="field-full" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Nota (obligatoria para rechazar)" /></div></div></section>
      <Err msg={err} />
      {mine ? <p className="sec-f">Tú pediste este cobro: lo aprueba otra persona de Administración o Dirección.</p>
        : <div className="btns"><button className="btn press" disabled={busy} onClick={() => decide(true)}><Icon n="check" w="b" />Aprobar y registrar el pago</button><button className="btn danger press" disabled={busy} onClick={() => decide(false)}>Rechazar</button></div>}
    </> : <div className="note"><Icon n={a.state === "aprobada" ? "check" : "alert"} c="s" w="f" /><span>{a.state === "aprobada" ? "Aprobado" : "Rechazado"} por {who(a.doneBy)} {ago(a.doneAt)}{a.note ? `: ${a.note}` : "."}</span></div>}
  </div>;
}

export function PaySheet({ id }) {
  const { S, act, openSheet, toast } = useMC();
  const r = S.reservas.find(x => x.id === id); const g = S.guests[r.g] || {};
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [total, setTotal] = useState(r.total ? String(r.total) : "");
  const [concept, setConcept] = useState(r.concept || `${nights(r)} noches · ${PLAN[r.plan].name} · ${r.people} personas`);
  const totIn = total === "" ? NaN : Number(String(total).replace(",", "."));
  const [afterAmt, setAfterAmt] = useState(r.paid || 0);
  const Q = useQuote({ plan: r.plan, in: r.in, out: r.out, people: r.people, quoteId: r.quoteId }, totIn, afterAmt);
  const tot = Q.tot;
  const P = usePay(tot, r.paid || 0, ["nueva","conversacion","pre"].includes(r.state), r.in);
  const B = useBorrador(`pay:${r.id}`, { total, concept, pagos: P.borrador, cot: Q.rawCode, motivo: Q.reason }, {
    restaurar: v => { setTotal(v.total); setConcept(v.concept); P.restaurar(v.pagos); if (v.cot) Q.setCode(v.cot); if (v.motivo) Q.setReason(v.motivo); },
    vacio: v => !v.motivo.trim() && v.pagos.every(x => !String(x.amt).trim() && !x.ref.trim()),
    resumen: () => `un pago de ${g.name ? g.name.split(" ")[0] : "esta reserva"}`, foto: true });
  useEffect(() => { setAfterAmt(P.after); }, [P.after]);
  const pend = Q.diffs.length > 0;
  // Si algo falla de forma inesperada, se muestra el error en vez de quedarse sin hacer nada.
  const submit = e => { e.preventDefault(); guardar(e).catch(x => { setBusy(false); setErr(`No se pudo guardar (${x?.message || x}). Mándale una captura de esto a Daniel.`); }); };
  const guardar = async e => {
    e.preventDefault(); setErr("");
    const bad = P.check(); if (bad) return setErr(bad);
    if (pend && Q.reason.trim().length < 5) return setErr(Q.jefe ? "No coincide con la cotización: escribe el motivo (por ejemplo, reserva de diciembre con el precio de entonces)." : "El cobro no coincide con la cotización: escribe el motivo para pedir la aprobación.");
    setBusy(true); let res = null;
    let enEspera = 0;   // cuántos pagos quedaron esperando aprobación (no confundir con «pend» de arriba)
    const er = await act(async a => { const paths = []; for (const f of P.files) paths.push(await a.subirComprobante(r.id, f));
      for (const pg of P.payloads(paths)) { res = await a.registrarPago(r.id, { ...pg, total: Q.locked ? null : tot, cotizacion: Q.code, motivo: Q.reason.trim(), concepto: concept.trim() }); if (res?.pendiente) enEspera++; } }, null);
    if (er) { setBusy(false); return setErr(er); }
    B.limpiar();
    if (enEspera) toast(enEspera > 1 ? `${enEspera} pagos enviados a Administración: quedan en espera de aprobación` : "Enviado a Administración. El pago queda en espera de aprobación");
    else if (res?.confirmada) await afterConfirm(act, toast, r.id, res);
    else { await act(a => a.enviarComprobante(r.id), null, { quiet: true }); toast(res?.falta > 0 ? `Pago registrado. Falta ${money(res.falta)}` : "Pago registrado: la reserva quedó pagada completa"); }
    setBusy(false); openSheet("res", { id: r.id });
  };
  return <form className="form" onSubmit={submit}>{B.aviso}    <div className="res-hero" style={{ paddingBottom: 6 }}><div><h3>{g.name}</h3><div className="st">{frange(r.in, r.out)} · {nights(r)} noches · {r.people} personas</div></div></div>
    {Q.view}
    <section className="sec"><div className="sec-h">Para el comprobante del huésped</div><div className="group">
      <div className="row"><label className="k" htmlFor="payTot">Total de la estadía</label><span className="pre">$</span><input id="payTot" style={anchoMonto(Q.locked ? String(tot) : total)} className="field-in money" inputMode="decimal" placeholder="0" value={Q.locked ? String(tot) : total} disabled={Q.locked} onChange={e => setTotal(e.target.value)} /></div>
      <div className="row"><label className="k" htmlFor="payCon">Concepto</label><input id="payCon" className="field-in" value={concept} onChange={e => setConcept(e.target.value)} autoComplete="off" /></div>
    </div><p className="sec-f">{P.confirms ? "Con este abono la reserva se confirma, recibe su código y el huésped recibe el comprobante con lo pagado y lo que falta." : "Cada pago se suma al comprobante del huésped."}</p></section>
    {P.summary}{P.fields}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : pend && Q.show && !Q.jefe ? "Pedir aprobación del cobro" : P.confirms ? `Registrar ${P.count > 1 ? `los ${P.count} pagos` : "el abono"} y confirmar` : P.count > 1 ? `Registrar los ${P.count} pagos` : "Registrar el pago"}</button></div>
  </form>;
}

/* ---------- 0051: cobrar la cuenta de extras (aparte del alojamiento) ---------- */
export function CobrarExtrasSheet({ id }) {
  const { S, act, openSheet, toast } = useMC();
  const r = S.reservas.find(x => x.id === id); const g = S.guests[r.g] || {};
  const debe = debeExtras(S, r.id), antes = pagadoExtras(S, r.id);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const P = usePay(debe, antes, false, null);
  // Si algo falla de forma inesperada, se muestra el error en vez de quedarse sin hacer nada.
  const submit = e => { e.preventDefault(); guardar(e).catch(x => { setBusy(false); setErr(`No se pudo guardar (${x?.message || x}). Mándale una captura de esto a Daniel.`); }); };
  const guardar = async e => {
    e.preventDefault(); setErr("");
    const bad = P.check(); if (bad) return setErr(bad);
    setBusy(true); let queda = null;
    const er = await act(async a => { const paths = []; for (const f of P.files) paths.push(await a.subirComprobante(r.id, f));
      for (const pg of P.payloads(paths)) queda = await a.cobrarExtras(r.id, pg); }, null);
    setBusy(false);
    if (er) return setErr(er);
    toast(queda > 0 ? `Extras cobrados. Faltan ${moneyX(queda)}` : "Extras cobrados completos");
    openSheet("res", { id: r.id });
  };
  return <form className="form" onSubmit={submit}>
    <div className="res-hero" style={{ paddingBottom: 6 }}><div><h3>{g.name}</h3><div className="st">Cuenta de extras · {moneyX(debe)}{antes > 0 ? ` · pagado ${moneyX(antes)}` : ""} · faltan {moneyX(Math.max(0, debe - antes))}</div></div></div>
    <p className="sec-f">Se cobra aparte del alojamiento: el total y el saldo de la reserva no cambian.</p>
    {P.fields}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : P.count > 1 ? `Registrar los ${P.count} pagos` : "Registrar el cobro"}</button></div>
  </form>;
}

/* ---------- Reserva pagada: cliente + estadía + pago del 100 % en un solo paso ---------- */
export function PaidSheet({ date }) {
  const { S, act, openSheet, toast } = useMC();
  const din = date || day(7);
  const [f, setF] = useState({ name: "", phone: "", email: "", lang: "es", plan: "esencial", in: din, out: addDays(din, 2), people: 4, babies: 0, pet: false, channel: "WhatsApp", notes: "", total: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const known = findGuest(S, f.phone); const kg = known && S.guests[known];
  // Cruce con Solicitudes: si esta persona ya pidió fechas (mismo teléfono, correo o nombre), se usa esa solicitud.
  const nm = x => (x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const mail = f.email.trim().toLowerCase();
  const match = S.reservas.filter(r => SOLICITUD.includes(r.state) && r.in >= TODAY && (r.g === known
    || (mail.length > 5 && (S.guests[r.g]?.email || "").toLowerCase() === mail)
    || (nm(f.name).length > 5 && nm(S.guests[r.g]?.name) === nm(f.name))));
  const useSol = async r => { const g = S.guests[r.g] || {};
    if (mail && !g.email) await act(a => a.updateHuesped(r.g, { email: f.email.trim() }), null, { quiet: true });
    openSheet("pay", { id: r.id }); };
  const n = f.in && f.out && f.out > f.in ? diff(f.in, f.out) : 0;
  const totIn = f.total === "" ? NaN : Number(String(f.total).replace(",", "."));
  const [afterAmt, setAfterAmt] = useState(0);
  const Q = useQuote({ plan: f.plan, in: f.in, out: f.out, people: f.people, quoteId: null }, totIn, afterAmt);
  const tot = Q.tot;
  const P = usePay(tot, 0, true, f.in);
  useEffect(() => { setAfterAmt(P.after); }, [P.after]);
  const pend = Q.diffs.length > 0;
  const B = useBorrador("paid", { f, pagos: P.borrador, cot: Q.rawCode, motivo: Q.reason }, {
    restaurar: v => { setF(x => ({ ...x, ...v.f })); P.restaurar(v.pagos); if (v.cot) Q.setCode(v.cot); if (v.motivo) Q.setReason(v.motivo); },
    vacio: v => !v.f.name.trim() && v.f.phone.replace(/\D/g, "").length < 4 && !v.f.notes.trim() && !v.f.email.trim() && !v.cot && !v.motivo.trim() && v.pagos.every(x => !String(x.amt).trim() && !x.ref.trim()),
    resumen: v => `una reserva${v.f.name.trim() ? ` de ${v.f.name.trim().split(" ")[0]}` : ""}${v.f.in && v.f.out ? `, ${frange(v.f.in, v.f.out)}` : ""}`, foto: true });
  // Con una cotización encontrada, la estadía queda fija (se ve, no se edita) salvo que se toque «Modificar».
  const [editar, setEditar] = useState(false);
  const deCot = !!Q.q && !!Q.q.in && Q.locked && !editar;
  // Al poner el código de una cotización se llena lo que ella ya sabe: nombre, fechas, personas, bebés y el plan (si trae uno solo).
  const filled = useRef(null);
  useEffect(() => { const q = Q.q; if (!q || filled.current === q.id) return; filled.current = q.id;
    const planes = Object.keys(q.totals || {});
    setF(x => ({ ...x, name: x.name.trim() ? x.name : q.name, ...(q.in ? { in: q.in, out: q.out } : {}), ...(q.people ? { people: q.people } : {}),
      babies: q.babies || 0, ...(planes.length === 1 ? { plan: planes[0] } : {}) }));
    toast(planes.length > 1 ? `Datos de ${q.code} listos. Elige Esencial o Plena` : `Datos de ${q.code} listos`); }, [Q.q]); // eslint-disable-line react-hooks/exhaustive-deps
  // Si algo falla de forma inesperada, se muestra el error en vez de quedarse sin hacer nada.
  const submit = e => { e.preventDefault(); guardar(e).catch(x => { setBusy(false); setErr(`No se pudo guardar (${x?.message || x}). Mándale una captura de esto a Daniel.`); }); };
  const guardar = async e => {
    e.preventDefault(); setErr("");
    if (!f.name.trim() && !kg) return setErr("Escribe el nombre del cliente.");
    if (f.phone.replace(/\D/g, "").length < 7) return setErr("Escribe el WhatsApp del cliente.");
    if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return setErr("Revisa el correo: no parece válido. Si no lo tienes, déjalo vacío.");
    if (!n) return setErr("Revisa las fechas: la salida tiene que ser después de la llegada.");
    const bad = P.check(); if (bad) return setErr(bad);
    if (pend && Q.reason.trim().length < 5) return setErr(Q.jefe ? "No coincide con la cotización: escribe el motivo (por ejemplo, reserva de diciembre con el precio de entonces)." : "El cobro no coincide con la cotización: escribe el motivo para pedir la aprobación.");
    setBusy(true); const id = crypto.randomUUID(); let res = null;
    const er = await act(async a => { const paths = []; for (const fl of P.files) paths.push(await a.subirComprobante(id, fl));
      res = await a.crearReservaPagada(id, { nombre: f.name.trim() || kg.name, telefono: f.phone, email: f.email.trim(), idioma: f.lang, plan: f.plan, personas: f.people, mascota: f.pet,
        llegada: f.in, salida: f.out, canal: f.channel, notas: f.notes, pagos: P.payloads(paths), total: Q.locked ? null : tot, cotizacion: Q.code, motivo: Q.reason.trim(), concepto: `${n} ${n === 1 ? "noche" : "noches"} · ${PLAN[f.plan].name} · ${f.people} personas` }); }, null);
    if (er) { setBusy(false); return setErr(er); }
    B.limpiar();
    // Los bebés que no pagan (0022). Si la base aún no tiene la 0022, no se anotan pero la reserva queda igual.
    if (f.babies > 0) await act(a => a.fijarBebes(id, f.babies), null, { quiet: true });
    if (res?.pendientes > 0 && !res?.confirmada) toast("Reserva anotada. El pago queda en espera de que Administración lo apruebe");
    else await afterConfirm(act, toast, id, res);
    setBusy(false); openSheet("res", { id });
  };
  return <form className="form" onSubmit={submit}>{B.aviso}    <p className="sec-f" style={{ padding: "4px 4px 0" }}>Cuando el cliente ya acordó y abonó (lo normal es el 70 %). Al guardar, la reserva queda confirmada con su código CM- y el saldo pendiente queda anotado. Si todavía está preguntando, eso se maneja en Solicitudes.</p>
    {Q.view}
    <p className="sec-f">¿Tiene cotización? Escribe el código y se llenan solos el nombre, las fechas, las personas y el total.</p>
    <section className="sec"><div className="sec-h">Cliente</div><div className="group">
      <div className="row"><label className="k" htmlFor="rpName">Nombre</label><input id="rpName" className="field-in" placeholder="Nombre y apellido" value={f.name} onChange={e => set("name", e.target.value)} autoComplete="off" /></div>
      <div className="row"><label className="k" htmlFor="rpPhone">WhatsApp</label><Telefono id="rpPhone" value={f.phone} onChange={v => set("phone", v)} /></div>
      <div className="row"><label className="k" htmlFor="rpMail">Correo <small className="k-sub">opcional</small></label><input id="rpMail" type="email" className="field-in" placeholder="Si lo tiene, le llega el comprobante" value={f.email} onChange={e => set("email", e.target.value)} autoComplete="off" /></div>
    </div>{kg && <div className="note"><Icon n="heart" c="s" w="f" /><span>Es <b>{kg.name}</b>{kg.visits ? `, que ya vino ${kg.visits === 1 ? "1 vez" : `${kg.visits} veces`}` : ", que ya está en Huéspedes"}. La reserva se guarda en su ficha.</span></div>}</section>
    {match.length > 0 && <div className="quote ok" style={{ marginTop: 10 }}><div className="q-h"><Icon n="chat" c="s" w="f" /><b>Esta persona ya tiene {match.length === 1 ? "una solicitud" : `${match.length} solicitudes`}</b></div>
      {match.map(r => <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span>{S.guests[r.g]?.name} · {frange(r.in, r.out)} · {r.people} pers. · {PLAN[r.plan].short} · llegó por {r.channel}</span>
        <button type="button" className="btn small press" onClick={() => useSol(r)}>Usar esta solicitud</button></div>)}
      <span className="q-f">Así no queda duplicada: se registra el pago en esa solicitud y pasa a Reservas con su código.</span></div>}
    {deCot ? <section className="sec"><div className="sec-h pay-h"><span>Estadía · de la cotización {Q.q.code}</span><button type="button" className="link-btn" onClick={() => setEditar(true)}>Modificar</button></div>
      {Object.keys(Q.q.totals || {}).length > 1 && <Seg value={f.plan} onChange={v => set("plan", v)} label="Plan" options={[["esencial", "Esencial"], ["plena", "Plena"]]} />}
      <div className="group kv cot-lock" style={{ marginTop: 10 }}>
        <KV k="Plan" v={PLAN[f.plan].name} />
        <KV k="Fechas" v={`${frange(f.in, f.out)} · ${n} ${n === 1 ? "noche" : "noches"}`} />
        <KV k="Personas" v={`${f.people}${f.babies ? ` + ${f.babies} ${f.babies === 1 ? "bebé" : "bebés"}` : ""}`} />
        <div className="row"><label className="k" htmlFor="rpPet">Viene con mascota</label><Switch id="rpPet" checked={f.pet} onChange={v => set("pet", v)} /></div>
        <KV k="Total de la estadía" v={money(tot)} />
      </div><p className="sec-f">Viene de la cotización, así que no se puede cambiar por error. Si el cliente cambió algo, toca «Modificar»: el cobro quedará para aprobación si no coincide.</p></section>
    :     <section className="sec"><div className="sec-h">Estadía</div><Seg value={f.plan} onChange={v => set("plan", v)} label="Plan" options={[["esencial", "Esencial"], ["plena", "Plena"]]} />
      <div className="group" style={{ marginTop: 10 }}>
        <div className="row rf-row"><RangoFechas id="rpFechas" inD={f.in} outD={f.out} busy={ocupadas(S)} min={TODAY} onChange={(i, o) => setF(x => ({ ...x, in: i, out: o }))} /></div>
        <div className="row"><span className="k" id="rpPeopleL">Personas</span><div className="stepper" role="group" aria-labelledby="rpPeopleL"><button type="button" onClick={() => set("people", Math.max(1, f.people - 1))} aria-label="Una persona menos">−</button><output>{f.people}</output><button type="button" onClick={() => set("people", Math.min(12, f.people + 1))} aria-label="Una persona más">+</button></div></div>
        <div className="row"><span className="k" id="rpBabiesL">Bebés <small style={{ display: "block", fontWeight: 500, color: "var(--ink3)" }}>menores de 3 años, no pagan</small></span><div className="stepper" role="group" aria-labelledby="rpBabiesL"><button type="button" onClick={() => set("babies", Math.max(0, f.babies - 1))} aria-label="Un bebé menos">−</button><output>{f.babies}</output><button type="button" onClick={() => set("babies", Math.min(2, f.babies + 1))} aria-label="Un bebé más">+</button></div></div>
        <div className="row"><label className="k" htmlFor="rpPet">Viene con mascota</label><Switch id="rpPet" checked={f.pet} onChange={v => set("pet", v)} /></div>
        <div className="row"><label className="k" htmlFor="rpTot">Total de la estadía</label><span className="pre">$</span><input id="rpTot" style={anchoMonto(Q.locked ? String(tot) : f.total)} className="field-in money" inputMode="decimal" placeholder="0" value={Q.locked ? String(tot) : f.total} disabled={Q.locked} onChange={e => set("total", e.target.value)} /></div>
      </div></section>}
    <section className="sec"><div className="group"><div className="row"><label htmlFor="rpNotes" className="sr">Notas</label><textarea id="rpNotes" className="field-full" rows={2} placeholder="¿Celebran algo? ¿Alguna alergia? ¿Hora de llegada?" value={f.notes} onChange={e => set("notes", e.target.value)} /></div></div></section>
    {P.summary}{P.fields}
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit" disabled={busy}><Icon n="check" w="b" />{busy ? "Guardando…" : pend && Q.show && !Q.jefe ? "Anotar y pedir aprobación del cobro" : P.completes ? "Confirmar la reserva pagada" : "Confirmar la reserva con el abono"}</button></div>
  </form>;
}

/* ---------- Solicitudes (0019): cupo, posibles duplicados y la conversación ---------- */
// ¿Hay cupo? Si no, las fechas libres más cercanas con las mismas noches, listas para mandar por WhatsApp.
export function CupoBox({ r, first, wa }) {
  const { S, toast } = useMC();
  const c = cupo(S, r.in, r.out, r.id, 4);
  if (c.free) return <div className="cupo-box si"><b><Icon n="check" c="s" w="b" /> Hay cupo del {frange(r.in, r.out)}</b><span className="st">Nadie más tiene apartadas o pagadas esas noches.</span></div>;
  const lista = c.alt.map(a => frange(a.in, a.out)).join(", ");
  const msg = `Hola ${first}, para el ${frange(r.in, r.out)} ya no tenemos cupo 😔 Lo más cerca que tenemos libre, con las mismas noches: ${lista}. ¿Te sirve alguna?`;
  return <div className="cupo-box no">
    <b>Sin cupo del {frange(r.in, r.out)}</b>
    {c.alt.length ? <><span className="st">Lo más cerca libre, con las mismas {nights(r)} noches:</span>
      <div className="cupo-alt">{c.alt.map(a => <button key={a.in} type="button" onClick={() => copy(`${frange(a.in, a.out)}`, toast)} title="Copiar estas fechas">{frange(a.in, a.out)}</button>)}</div>
      <div className="btns" style={{ marginTop: 4 }}><a className="btn small press" href={`${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><Icon n="chat" w="f" />Ofrecer estas fechas por WhatsApp</a></div></>
      : <span className="st">No hay fechas libres con esas noches en los próximos cuatro meses.</span>}
  </div>;
}

// La misma persona con fechas parecidas: se archiva la repetida en un toque.
export function Dupes({ r }) {
  const { S, act } = useMC();
  const t = (S.guests[r.g] || {}).telNorm; if (!t) return null;
  const d = S.reservas.filter(x => x.id !== r.id && SOLICITUD.includes(x.state) && (S.guests[x.g] || {}).telNorm === t && x.in < addDays(r.out, 3) && addDays(r.in, -3) < x.out);
  if (!d.length) return null;
  const merge = x => act(async a => { await a.anotar(r.id, `Se unió la solicitud repetida ${x.code} (${frange(x.in, x.out)})`); await a.anotar(x.id, `Repetida: se unió a ${r.code}`); await a.cambiarEstado(x.id, "no_siguio"); }, `Unida: ${x.code} quedó archivada`);
  return <div className="quote warn" style={{ marginTop: 10 }}><div className="q-h"><Icon n="alert" c="s" w="f" /><b>Posible duplicado</b></div>
    <span className="q-f" style={{ color: "var(--ink)" }}>Este cliente tiene {d.length === 1 ? "otra solicitud" : `${d.length} solicitudes más`} con fechas parecidas.</span>
    {d.map(x => <div key={x.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><span>{x.code} · {frange(x.in, x.out)} · {x.people} pers.</span><button type="button" className="btn small plain press" onClick={() => merge(x)}>Unir aquí</button></div>)}
  </div>;
}

// Lo que se habla con el cliente: notas fijas con autor y hora.
export function Chat({ r }) {
  const { S, act, me } = useMC();
  const [t, setT] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const notes = (S.notes || []).filter(n => n.res === r.id);
  const who = id => (S.team.find(p => p.id === id) || {}).name || "Alguien del equipo";
  const send = async e => { e.preventDefault(); const x = t.trim(); if (!x) return; setBusy(true); setErr("");
    const er = await act(a => a.anotar(r.id, x), null, { quiet: true }); setBusy(false); if (er) setErr(er); else setT(""); };
  return <section className="sec"><div className="sec-h">Conversación con el cliente</div>
    {notes.length ? <div className="chat">{notes.map(n => <div key={n.id} className={`msg ${n.by === me?.id ? "mine" : ""}`}><p>{n.text}</p><small>{who(n.by)} · {new Date(n.at).toLocaleString("es-VE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small></div>)}</div>
      : <p className="sec-f">Anota aquí lo que hablas con el cliente: lo que pidió, lo que le enviaste, lo que quedó pendiente.</p>}
    <form className="chat-in" onSubmit={send}><label htmlFor={`nota-${r.id}`} className="sr">Nueva nota</label>
      <textarea id={`nota-${r.id}`} rows={1} value={t} onChange={e => setT(e.target.value)} placeholder="Ej.: le mandé la tarifa y la presentación" maxLength={1000} />
      <button className="btn small press" type="submit" disabled={busy || !t.trim()}>Anotar</button></form>
    <Err msg={err} />
    <p className="sec-f">Las notas quedan fijas: no se editan ni se borran.</p>
  </section>;
}

