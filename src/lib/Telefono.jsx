import { useEffect, useState } from "react";

// WhatsApp con código de país (0035): se elige el país y se escribe el número normal.
// Guarda el número completo como «+58 4241234567». Si pegan un número con «+», detecta el país.
export const PAISES = [
  ["+58", "VE", "Venezuela"], ["+57", "CO", "Colombia"], ["+1", "US", "EE. UU. / Canadá"], ["+34", "ES", "España"], ["+507", "PA", "Panamá"], ["+52", "MX", "México"],
  ["+51", "PE", "Perú"], ["+56", "CL", "Chile"], ["+54", "AR", "Argentina"], ["+593", "EC", "Ecuador"], ["+55", "BR", "Brasil"], ["+506", "CR", "Costa Rica"],
  ["+53", "CU", "Cuba"], ["+297", "AW", "Aruba"], ["+599", "CW", "Curazao"], ["+39", "IT", "Italia"], ["+351", "PT", "Portugal"], ["+33", "FR", "Francia"], ["+49", "DE", "Alemania"], ["+44", "GB", "Reino Unido"],
];
const POR_LARGO = PAISES.map(p => p[0]).sort((a, b) => b.length - a.length);

export function separarTelefono(v, def = "+58") {
  const t = String(v || "").trim();
  if (t.startsWith("+")) {
    const d = "+" + t.slice(1).replace(/\D/g, "");
    const c = POR_LARGO.find(k => d.startsWith(k));
    if (c) return { code: c, num: d.slice(c.length) };
    return { code: def, num: d.slice(1) };
  }
  return { code: def, num: t.replace(/\D/g, "") };
}

export default function Telefono({ id, value, onChange, def = "+58" }) {
  const [p, setP] = useState(() => separarTelefono(value, def));
  useEffect(() => { const x = separarTelefono(value, p.code); if (x.num !== p.num || (String(value || "").startsWith("+") && x.code !== p.code)) setP(x); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const emit = (code, raw) => {
    let num = String(raw).trim();
    if (num.startsWith("+")) { const x = separarTelefono(num, code); code = x.code; num = x.num; }
    num = num.replace(/\D/g, "");
    if (code === "+58" && num.startsWith("0")) num = num.slice(1);   // 0424… → 424…
    setP({ code, num }); onChange(num ? `${code} ${num}` : "");
  };
  return <span className="tel-in">
    <label htmlFor={`${id}-pais`} className="sr">Código del país</label>
    <select id={`${id}-pais`} value={p.code} onChange={e => emit(e.target.value, p.num)}>
      {PAISES.map(([c, iso, n]) => <option key={iso} value={c} title={n}>{iso} {c}</option>)}
    </select>
    <input id={id} className="field-in" inputMode="tel" autoComplete="off" placeholder={p.code === "+58" ? "424 123 4567" : "Número"} value={p.num} onChange={e => emit(p.code, e.target.value)} />
  </span>;
}
