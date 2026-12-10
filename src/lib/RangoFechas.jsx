import { useEffect, useRef, useState } from "react";
import "./rango-fechas.css";

// Calendario de llegada y salida con las noches ocupadas apagadas. Lo usan la web (formulario de
// reserva) y el panel (Presupuesto y Nueva reserva).
// busy: rangos [desde, hasta) de noches ocupadas, en texto AAAA-MM-DD (hasta = día de salida, libre).
// La casa se alquila completa y el día de salida de un grupo puede ser la llegada del siguiente
// (check-out 11:00 AM, check-in 3:00 PM): por eso se mira noche por noche, no día por día.

const TX = {
  es: { meses: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
    dias: ["lu", "ma", "mi", "ju", "vi", "sá", "do"], corto: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], mesC: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
    in: "Llegada", out: "Salida", elegir: "Elegir", pasoIn: "Elige el día de llegada", pasoOut: "Ahora elige el día de salida",
    libre: "Libre", ocupado: "Ocupado", tuyo: "Tus fechas", borrar: "Borrar fechas", ant: "Mes anterior", sig: "Mes siguiente", cerrar: "Listo",
    noches: n => `${n} ${n === 1 ? "noche" : "noches"}`, ocupadoDia: "ocupado", hasta: "hasta aquí se puede" },
  en: { meses: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    dias: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"], corto: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], mesC: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    in: "Check-in", out: "Check-out", elegir: "Select", pasoIn: "Choose your check-in day", pasoOut: "Now choose your check-out day",
    libre: "Available", ocupado: "Booked", tuyo: "Your dates", borrar: "Clear dates", ant: "Previous month", sig: "Next month", cerrar: "Done",
    noches: n => `${n} ${n === 1 ? "night" : "nights"}`, ocupadoDia: "booked", hasta: "latest check-out" },
};

const iso = d => d.toISOString().slice(0, 10);
const dt = s => new Date(s + "T00:00:00Z");
const add = (s, n) => { const d = dt(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const noches = (a, b) => Math.round((dt(b) - dt(a)) / 864e5);
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export default function RangoFechas({ id, lang = "es", inD, outD, onChange, busy = [], min, maxNoches = 30 }) {
  const t = TX[lang] || TX.es;
  const minD = min || hoyISO();
  const [open, setOpen] = useState(false);
  const [mes, setMes] = useState(() => (inD || minD).slice(0, 7));
  const box = useRef(null);
  useEffect(() => { if (inD) setMes(inD.slice(0, 7)); }, [inD]);
  useEffect(() => {
    if (!open) return;
    const fuera = e => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", fuera); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", esc); };
  }, [open]);

  const ocupada = d => busy.some(([x, y]) => x <= d && d < y);              // la noche que empieza ese día
  const libreEntre = (a, b) => !busy.some(([x, y]) => x < b && a < y);       // todas las noches de a a b
  const eligiendoSalida = !!inD && !outD;
  const puedeLlegar = d => d >= minD && !ocupada(d);
  const puedeSalir = d => eligiendoSalida && d > inD && noches(inD, d) <= maxNoches && libreEntre(inD, d);

  const tocar = d => {
    if (puedeSalir(d)) { onChange(inD, d); setOpen(false); return; }
    if (puedeLlegar(d)) onChange(d, "");
  };
  const fmt = s => { const d = dt(s); return `${t.corto[d.getUTCDay()]} ${d.getUTCDate()} ${t.mesC[d.getUTCMonth()]}`; };

  const mesDe = ym => {
    const [y, m] = ym.split("-").map(Number);
    const primero = `${ym}-01`, dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lunes = (dt(primero).getUTCDay() + 6) % 7;
    const celdas = [...Array(lunes).fill(null), ...Array.from({ length: dias }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`)];
    return <div className="rf-mes" key={ym}>
      <div className="rf-mes-t">{t.meses[m - 1]} {y}</div>
      <div className="rf-sem" aria-hidden="true">{t.dias.map(d => <span key={d}>{d}</span>)}</div>
      <div className="rf-dias" role="grid">{celdas.map((d, i) => {
        if (!d) return <span key={"v" + i} />;
        const sale = puedeSalir(d), llega = puedeLlegar(d), activo = sale || llega;
        const occ = ocupada(d) && !sale;
        const enRango = inD && outD && d > inD && d < outD;
        const cls = ["rf-d", occ && "occ", d === inD && "ini", d === inD && outD && "con-fin", d === outD && "fin", enRango && "rango", d < minD && "pasado"].filter(Boolean).join(" ");
        const etiqueta = `${fmt(d)}${occ ? ` · ${t.ocupadoDia}` : ""}`;
        return <button type="button" key={d} className={cls} disabled={!activo} aria-label={etiqueta} aria-pressed={d === inD || d === outD} onClick={() => tocar(d)}>{Number(d.slice(8))}</button>;
      })}</div>
    </div>;
  };
  const sigMes = ym => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
  const antMes = ym => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
  const puedeAtras = mes > minD.slice(0, 7);

  return <div className="rf" ref={box}>
    <button type="button" id={id} className={`rf-campo${open ? " abierto" : ""}`} aria-expanded={open} onClick={() => setOpen(o => !o)}>
      <span><small>{t.in}</small><b>{inD ? fmt(inD) : t.elegir}</b></span>
      <span><small>{t.out}</small><b>{outD ? fmt(outD) : t.elegir}</b></span>
      {inD && outD && <em>{t.noches(noches(inD, outD))}</em>}
    </button>
    {open && <div className="rf-panel" role="dialog" aria-label={eligiendoSalida ? t.pasoOut : t.pasoIn}>
      <div className="rf-top">
        <button type="button" className="rf-nav" aria-label={t.ant} disabled={!puedeAtras} onClick={() => setMes(antMes(mes))}>‹</button>
        <p className="rf-paso" aria-live="polite">{eligiendoSalida ? t.pasoOut : t.pasoIn}</p>
        <button type="button" className="rf-nav" aria-label={t.sig} onClick={() => setMes(sigMes(mes))}>›</button>
      </div>
      <div className="rf-meses">{mesDe(mes)}{mesDe(sigMes(mes))}</div>
      <div className="rf-pie">
        <span className="rf-ley"><i className="l" />{t.libre}</span><span className="rf-ley"><i className="o" />{t.ocupado}</span><span className="rf-ley"><i className="s" />{t.tuyo}</span>
        <span className="rf-acc">{(inD || outD) && <button type="button" className="rf-link" onClick={() => onChange("", "")}>{t.borrar}</button>}
          <button type="button" className="rf-listo" onClick={() => setOpen(false)}>{t.cerrar}</button></span>
      </div>
    </div>}
  </div>;
}
