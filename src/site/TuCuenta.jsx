// La cuenta de extras de la estadía en Mi reserva (0051): lo que se anotó fuera del plan y lo que falta.
const TX = {
  es: { title: "Tu cuenta de", em: "extras", lead: "Lo que pidieron fuera del plan durante la estadía. Se paga al final, aparte del alojamiento.", total: "Total", falta: "Por pagar", pagado: "Todo pagado. ¡Gracias!" },
  en: { title: "Your", em: "extras", lead: "What you ordered outside your plan during the stay. It is settled at the end, separately from the accommodation.", total: "Total", falta: "To pay", pagado: "All paid. Thank you!" },
};
const usd = n => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export default function TuCuenta({ lang, extras }) {
  const t = TX[lang] || TX.es;
  if (!extras || !Array.isArray(extras.items) || !extras.items.length) return null;
  const locale = lang === "en" ? "en-US" : "es-VE";
  const dia = s => new Date(String(s).slice(0, 10) + "T00:00:00Z").toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <article className="mr-card tc">
      <h3 className="tm-title">{t.title} <em>{t.em}</em></h3>
      <p>{t.lead}</p>
      <ul className="tc-list">
        {extras.items.map((x, i) => <li key={i}><span><b>{x.cantidad} × {x.nombre}</b><small>{dia(x.fecha)}</small></span><span>{usd(x.total)}</span></li>)}
      </ul>
      <div className="tc-tot"><span>{t.total}</span><b>{usd(extras.total)}</b></div>
      {extras.pendiente > 0
        ? <div className="tc-tot tc-falta"><span>{t.falta}</span><b>{usd(extras.pendiente)}</b></div>
        : <p className="tc-ok">{t.pagado}</p>}
    </article>
  );
}
