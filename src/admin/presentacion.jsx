// Tarifas › «Presentación en PDF»: la presentación de Casa Maracuyá (la que se manda por WhatsApp con la
// cotización) armada con los precios de Tarifas de este momento. Así nunca sale con precios viejos.
// Se abre en una pestaña con las 10 páginas y el teléfono o la computadora la guarda como PDF.
import { useMC, Icon } from "./ui.jsx";
import { HIGH, MIN_ALTA, TODAY } from "./util.js";
import { WHATSAPP, EMAIL } from "../lib/contacto.js";
import { brochureHTML, preciosDeTarifas, FOTOS_BROCHURE } from "../lib/brochure.js";

const WA_TXT = `+${WHATSAPP.slice(0, 2)} ${WHATSAPP.slice(2, 5)} ${WHATSAPP.slice(5, 8)} ${WHATSAPP.slice(8)}`;
const ALTA_Y = +(Object.keys(HIGH).map(Number).filter(y => y >= Number(TODAY.slice(0, 4))).sort()[0] || 0);

// Barra de arriba (no sale en el PDF) y, cuando cargan letras y fotos, se abre «Guardar como PDF».
const extra = L => `
<style>
.bar{position:sticky;top:0;z-index:9;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px;background:#2E2E24;color:#F9FFF4;font:600 14px/1.35 Manrope,system-ui,sans-serif}
.bar button{border:0;border-radius:999px;padding:10px 16px;background:#C4A56C;color:#2E2E24;font:700 14px Manrope,system-ui,sans-serif;cursor:pointer}
@media screen{body{background:#d9d2c5}.pg{margin:0 auto 12px;box-shadow:0 2px 12px rgba(0,0,0,.18)}}
@media print{.bar{display:none}}
</style>
<div class="bar" id="bar"><span>${L === "en" ? "Preparing the PDF…" : "Preparando el PDF…"}</span><button onclick="print()">${L === "en" ? "Save as PDF" : "Guardar como PDF"}</button></div>
<script>
(async () => {
  document.body.prepend(document.getElementById("bar"));
  const imgs = [...document.images].map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }));
  const bgs = [...document.querySelectorAll("[style*='url(']")].map(el => { const m = el.getAttribute("style").match(/url\\(["']?([^"')]+)/); if (!m) return null;
    return new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = m[1]; }); });
  await Promise.race([Promise.all([document.fonts.ready, ...imgs, ...bgs]), new Promise(r => setTimeout(r, 12000))]);
  document.querySelector("#bar span").textContent = ${JSON.stringify(L === "en" ? "Ready: choose «Save as PDF»." : "Lista: elige «Guardar como PDF».")};
  setTimeout(() => print(), 300);
})();
</script>`;

export function PresentacionPDF() {
  const { S, toast } = useMC();
  if (!S.rates) return null;
  const P = preciosDeTarifas(S.rates);
  const abrir = L => {
    const w = window.open("", "_blank");
    if (!w) return toast("El navegador bloqueó la ventana: permite las ventanas emergentes para casa-maracuya.com");
    const o = window.location.origin;
    const img = Object.fromEntries(FOTOS_BROCHURE.map(n => [n, `${o}/fotos/brochure/${n}.jpg`]));
    const { html } = brochureHTML(L, P, { img, logo: n => `${o}/logo/${n}`, EMAIL, WA_TXT, ALTA_Y, HIGH, MIN_ALTA });
    const titulo = `${L === "en" ? "Casa Maracuya - presentation" : "Casa Maracuya - presentacion"} ${TODAY}`;
    w.document.open();
    w.document.write(html.replace(/<title>[^<]*<\/title>/, `<title>${titulo}</title>`).replace("</body>", `${extra(L)}</body>`));
    w.document.close();
  };
  return <section className="sec"><div className="sec-h"><h2>Presentación en PDF</h2></div>
    <p className="sec-f" style={{ marginTop: 0 }}>La que se manda por WhatsApp con la cotización. Sale siempre con los precios de arriba: cuando cambies un precio, vuelve a descargarla y usa esa.</p>
    {P ? <div className="btns">
      <button type="button" className="btn press" onClick={() => abrir("es")}><Icon n="receipt" w="f" />Descargar en español</button>
      <button type="button" className="btn plain press" onClick={() => abrir("en")}>In English</button>
    </div> : <p className="sec-f">Faltan precios en las tarifas de arriba (Esencial y Plena, fin de semana y entre semana, con su persona adicional).</p>}
    <p className="sec-f">Se abre la presentación y luego la opción de guardarla: elige <b>«Guardar como PDF»</b> y compártela desde tus archivos.</p>
  </section>;
}
