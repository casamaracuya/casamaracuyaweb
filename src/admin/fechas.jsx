import { useState } from "react";
import { useMC, Icon, Err } from "./ui.jsx";
import { TODAY, METODOS, ocupadas, diff, fdate, frange, money, anchoMonto } from "./util.js";
import { precioTarifas } from "./docs.jsx";
import RangoFechas from "../lib/RangoFechas.jsx";

// Cambiar fechas de una reserva confirmada, o reactivar una cancelada (0034).
// Las reglas de cambio avisan pero no bloquean: Dirección decide caso por caso.
export const MAX_CAMBIOS = 2, DIAS_AVISO = 15, MESES_REACTIVAR = 6;

export function avisosCambio(S, r) {
  const n = (S.dateChanges || []).filter(c => c.res === r.id).length, out = [];
  if (n >= MAX_CAMBIOS) out.push(`Sería el ${n + 1}.º cambio de esta reserva (las normas permiten ${MAX_CAMBIOS}).`);
  if (r.state === "confirmada" && diff(TODAY, r.in) < DIAS_AVISO) out.push(`Faltan ${Math.max(diff(TODAY, r.in), 0)} días para la llegada (las normas piden avisar con ${DIAS_AVISO}).`);
  if (r.state === "cancelada") {
    const ult = S.payments.filter(p => p.res === r.id && !p.refund).map(p => p.date).sort().pop();
    if (ult && diff(ult, TODAY) > MESES_REACTIVAR * 30) out.push(`El último pago fue hace más de ${MESES_REACTIVAR} meses (${fdate(ult)}).`);
  }
  return out;
}

export function mensajeFechas(r, first, inD, outD) {
  const f = (d, en) => new Date(d + "T12:00:00").toLocaleDateString(en ? "en-US" : "es-VE", { weekday: "long", day: "numeric", month: "long" });
  return r.lang === "en"
    ? `Hi ${first}! All set: we moved your stay at Casa Maracuyá ✨\n\nNew dates:\n• Check-in: ${f(inD, 1)}, from 3:00 PM\n• Check-out: ${f(outD, 1)}, until 11:00 AM\n\nEverything you already paid stays with your booking. Any questions, we're right here 🌊`
    : `¡Hola ${first}! Listo, cambiamos tu estadía en Casa Maracuyá ✨\n\nTus fechas nuevas:\n• Llegada: ${f(inD)}, desde las 3:00 PM\n• Salida: ${f(outD)}, hasta las 11:00 AM\n\nTodo lo que ya pagaste sigue a favor de tu reserva. Cualquier cosa, aquí estamos 🌊`;
}

export function FechasSheet({ id }) {
  const { S, act, openSheet } = useMC();
  const r = S.reservas.find(x => x.id === id);
  const [f, setF] = useState({ in: "", out: "" });
  const [usar, setUsar] = useState("pactado");
  const [motivo, setMotivo] = useState("");
  const [err, setErr] = useState(""); const [listo, setListo] = useState(null);
  if (!r) return <p className="sec-f">Esta reserva ya no existe.</p>;
  const g = S.guests[r.g] || { name: "Huésped" }; const first = g.name.split(" ")[0];
  const wa = g.phone && g.phone.replace(/\D/g, "").length > 6 ? `https://wa.me/${g.phone.replace(/\D/g, "")}` : "https://wa.me/";
  const reactivar = r.state === "cancelada";

  if (listo) return <>
    <div className="note"><Icon n="check" c="s" w="b" /><span>{reactivar ? "Reserva reactivada" : "Fechas cambiadas"}: <b>{frange(listo.in, listo.out)}</b>. Lo pagado ({money(r.paid)}) sigue con la reserva.</span></div>
    <div className="btns">
      <a className="btn press" href={`${wa}?text=${encodeURIComponent(mensajeFechas(r, first, listo.in, listo.out))}`} target="_blank" rel="noreferrer"><Icon n="chat" w="f" />Avisar a {first} por WhatsApp</a>
      <button className="btn plain press" onClick={() => openSheet("res", { id: r.id })}>Volver a la reserva</button>
    </div></>;

  const n = f.in && f.out ? diff(f.in, f.out) : 0;
  const tarifa = n ? precioTarifas(S, f.in, f.out, r.plan, r.people) : null;
  const total = usar === "tarifas" && tarifa != null ? tarifa : r.total;
  const avisos = avisosCambio(S, r);
  const falta = (total || 0) - (r.paid || 0);
  const submit = async e => {
    e.preventDefault(); setErr("");
    if (!n) return setErr("Elige la llegada y la salida nuevas.");
    if (!motivo.trim()) return setErr("Escribe el motivo: queda en el historial de la reserva.");
    const er = await act(a => a.cambiarFechas(r.id, f.in, f.out, usar === "tarifas" ? tarifa : null, motivo.trim()), reactivar ? "Reserva reactivada" : "Fechas cambiadas");
    if (er) setErr(er); else setListo({ in: f.in, out: f.out });
  };

  return <form className="form" onSubmit={submit}>
    <section className="sec"><div className="sec-h">{reactivar ? "Reactivar con otras fechas" : "Fechas actuales"}</div><div className="group">
      <div className="row"><span className="grow"><span className="t">{frange(r.in, r.out)}</span><span className="st">{reactivar ? "Estaba cancelada" : "Confirmada"} · pagado {money(r.paid)}{r.total ? ` de ${money(r.total)}` : ""}</span></span></div>
    </div></section>
    {avisos.length > 0 && <div className="quote warn"><div className="q-h"><Icon n="alert" c="s" w="f" /><b>Fuera de las normas</b></div>
      {avisos.map(a => <span key={a} className="q-f" style={{ color: "var(--ink)" }}>{a}</span>)}
      <span className="q-f">Puedes seguir: queda anotado en el historial.</span></div>}
    <section className="sec"><div className="sec-h">Fechas nuevas</div><div className="group">
      <div className="row rf-row"><RangoFechas id="cfFechas" inD={f.in} outD={f.out} busy={ocupadas(S, r.id)} min={TODAY} onChange={(i, o) => setF({ in: i, out: o })} /></div>
    </div><p className="sec-f">Lo apagado ya está ocupado. Las tareas pendientes de la reserva se mueven solas.</p></section>
    {n > 0 && <section className="sec"><div className="sec-h">Precio</div><div className="group">
      <label className="row press"><input type="radio" name="cfPrecio" checked={usar === "pactado"} onChange={() => setUsar("pactado")} /><span className="grow"><span className="t">Mantener lo pactado · {money(r.total)}</span><span className="st">Recomendado</span></span></label>
      <label className={`row ${tarifa == null ? "" : "press"}`}><input type="radio" name="cfPrecio" disabled={tarifa == null} checked={usar === "tarifas"} onChange={() => setUsar("tarifas")} /><span className="grow"><span className="t">Con las tarifas de hoy · {tarifa == null ? "falta alguna tarifa" : money(tarifa)}</span><span className="st">{n} {n === 1 ? "noche" : "noches"} · {r.people} personas</span></span></label>
    </div><p className="sec-f">{falta > 0 ? `Quedaría por cobrar ${money(falta)}.` : falta < 0 ? `Pagó ${money(-falta)} más que el total nuevo.` : "Queda pagado completo."}</p></section>}
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="cfMot">Motivo</label><input id="cfMot" className="field-in" placeholder="Ej.: se le enfermó un familiar" value={motivo} onChange={e => setMotivo(e.target.value)} autoComplete="off" /></div>
    </div></section>
    <Err msg={err} />
    <div className="btns"><button className="btn press" type="submit"><Icon n="calendario" />{reactivar ? "Reactivar la reserva" : "Cambiar las fechas"}</button></div>
  </form>;
}

// Devolver dinero de una reserva cancelada: solo Dirección. Lo devuelto deja de contar en Ingresos.
export function DevolucionSheet({ id }) {
  const { S, act, openSheet } = useMC();
  const r = S.reservas.find(x => x.id === id);
  const [monto, setMonto] = useState(""); const [metodo, setMetodo] = useState(METODOS[0]); const [nota, setNota] = useState(""); const [err, setErr] = useState("");
  if (!r) return null;
  const queda = r.paid || 0;
  const submit = async e => {
    e.preventDefault(); setErr(""); const m = Number(String(monto).replace(",", "."));
    if (!m || m <= 0) return setErr("Escribe cuánto se devolvió.");
    if (m > queda) return setErr(`No puede ser más de ${money(queda)}.`);
    const er = await act(a => a.registrarDevolucion(r.id, m, metodo, nota.trim()), "Devolución anotada");
    if (er) setErr(er); else openSheet("res", { id: r.id });
  };
  return <form className="form" onSubmit={submit}>
    <section className="sec"><div className="group">
      <div className="row"><label className="k" htmlFor="dvM">Monto devuelto</label><span className="pre">$</span><input id="dvM" style={anchoMonto(monto)} className="field-in money" inputMode="decimal" placeholder="0" value={monto} onChange={e => setMonto(e.target.value)} /></div>
      <div className="row"><label className="k" htmlFor="dvMet">Cómo</label><select id="dvMet" className="field-in" value={metodo} onChange={e => setMetodo(e.target.value)}>{METODOS.map(x => <option key={x}>{x}</option>)}</select></div>
      <div className="row"><label className="k" htmlFor="dvN">Nota</label><input id="dvN" className="field-in" placeholder="Opcional" value={nota} onChange={e => setNota(e.target.value)} autoComplete="off" /></div>
    </div><p className="sec-f">Le queda a favor {money(queda)}. Lo que anotes aquí deja de contar en Ingresos; el pago original se conserva en el historial.</p></section>
    <Err msg={err} /><div className="btns"><button className="btn press" type="submit">Anotar la devolución</button></div>
  </form>;
}
