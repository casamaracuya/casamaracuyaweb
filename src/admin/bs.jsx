import { useState } from "react";
import { useMC, Icon, Err } from "./ui.jsx";
import { fdate, money, anchoMonto } from "./util.js";

// Cotizar en bolívares (0035): la tasa BCV del euro del día (la trae el panel sola) y una calculadora
// para dar el precio en Bs. Dirección y Administración pueden actualizarla o corregirla a mano.
const bsFmt = n => `Bs. ${Math.round(n).toLocaleString("es-VE")}`;
const toN = v => Number(String(v).replace(/\./g, "").replace(",", "."));

export function CotizarBs({ montos = [] }) {
  const { S, act, role, toast } = useMC();
  const t = S.tasa;
  const [usd, setUsd] = useState(montos[0] ? String(montos[0][1]) : "");
  const [manual, setManual] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const puede = role === "direccion" || role === "admin";
  const n = toN(usd);
  const actualizar = async () => { setBusy(true); setErr(""); let d = null;
    const e = await act(async a => { d = await a.actualizarTasa(); }, null); setBusy(false);
    if (e) setErr(e); else toast(d?.eur ? `Tasa BCV del euro: Bs. ${Number(d.eur).toLocaleString("es-VE", { maximumFractionDigits: 2 })}` : "Tasa actualizada"); };
  const fijar = async e => { e.preventDefault(); setErr(""); const v = toN(manual); if (!(v > 0)) return setErr("Escribe la tasa: bolívares por cada euro.");
    const er = await act(a => a.fijarTasa(v), "Tasa del día guardada"); if (er) setErr(er); else setManual(""); };
  return <>
    <section className="sec"><div className="sec-h">Tasa BCV del euro</div><div className="group">
      <div className="row"><span className="grow"><span className="t bs-tasa">{t ? `Bs. ${t.eur.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Todavía no hay tasa"}</span>
        <span className="st">{t ? `Por cada euro · ${t.fuente === "manual" ? "anotada a mano" : "tasa oficial del BCV"} · ${fdate(t.fecha)}` : "Se trae sola del BCV al abrir el panel"}</span></span>
        {puede && <button type="button" className="btn small plain press" disabled={busy} onClick={actualizar}>{busy ? "Buscando…" : "Actualizar"}</button>}</div>
      {puede && <form className="row" onSubmit={fijar}><label className="k" htmlFor="bsManual">Corregir a mano</label><span className="pre">Bs./€</span>
        <input id="bsManual" style={anchoMonto(manual)} className="field-in money" inputMode="decimal" placeholder="0" value={manual} onChange={e => setManual(e.target.value)} />
        <button type="submit" className="btn small press" style={{ width: "auto" }}>Guardar</button></form>}
    </div><Err msg={err} /></section>
    <section className="sec"><div className="sec-h">Cotizar en bolívares</div><div className="group">
      <div className="row"><label className="k" htmlFor="bsUsd">Monto en dólares</label><span className="pre">$</span><input id="bsUsd" style={anchoMonto(usd)} className="field-in money" inputMode="decimal" placeholder="0" value={usd} onChange={e => setUsd(e.target.value)} /></div>
      {montos.length > 0 && <div className="row bs-chips">{montos.map(([l, v]) => <button key={l} type="button" className={`chip ${toN(usd) === v ? "on" : ""}`} onClick={() => setUsd(String(v))}>{l} · {money(v)}</button>)}</div>}
      <div className="row"><span className="k">En bolívares</span><span className="val bs-res" aria-live="polite">{t && n > 0 ? bsFmt(n * t.eur) : "—"}</span></div>
    </div><p className="sec-f">Precio en dólares × tasa BCV del euro. Al registrar un pago móvil o efectivo en Bs., el panel usa esta misma tasa.</p></section>
  </>;
}

export function BsSheet({ montos }) { return <CotizarBs montos={montos || []} />; }
