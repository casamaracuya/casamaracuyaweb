// Brochure de Casa Maracuyá para enviar por WhatsApp junto con la cotización.
// Páginas verticales (9:16) para leer en el teléfono: una idea por página, poco texto y letra grande.
// Uso: npm run brochure  →  public/casa-maracuya.pdf (español), public/casa-maracuya-en.pdf (inglés)
// y las versiones con aumento en pdf/ (no se publican). Ver VERSIONES al final.
// Necesita internet para bajar las letras (Google Fonts) y Chrome o Edge instalado.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { HIGH, MIN_ALTA } from "../src/admin/util.js";
import { brochureHTML, FOTOS_BROCHURE } from "../src/lib/brochure.js";

const ROOT = path.resolve(".");
const src = fs.readFileSync("src/lib/contacto.js", "utf8");
const EMAIL = src.match(/EMAIL = "([^"]+)"/)[1];
const WA = (process.env.VITE_WHATSAPP || src.match(/\|\| "(\d+)"/)[1]).replace(/\D/g, "");
const WA_TXT = `+${WA.slice(0, 2)} ${WA.slice(2, 5)} ${WA.slice(5, 8)} ${WA.slice(8)}`;

const BROWSERS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"
].filter(Boolean);
const browser = BROWSERS.find(b => fs.existsSync(b));
if (!browser) throw new Error("No encontré Chrome ni Edge. Indica la ruta con CHROME_PATH.");

// Fotos reducidas y comprimidas para que el PDF pese poco y baje rápido por WhatsApp.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "brochure-"));
const FOTOS = FOTOS_BROCHURE;
const img = {};
for (const n of FOTOS) {
  const out = path.join(tmp, `${n}.jpg`);
  await sharp(path.join(ROOT, "public", "fotos", `${n}.jpg`)).resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 72, mozjpeg: true }).toFile(out);
  img[n] = pathToFileURL(out).href;
}
const logo = n => pathToFileURL(path.join(ROOT, "public", "logo", n)).href;

// ---------- Precios por noche (solo en el PDF, nunca en la web) ----------
// Deben ser los mismos de Tarifas en el panel. Desde el panel (Tarifas › «Presentación en PDF») se descarga
// siempre con los precios del día, así que este archivo solo hace falta para la copia publicada.
// [precio base hasta 6 personas, cada persona adicional]. Máximo 12 huéspedes.
const PRECIOS = {
  base: 6, max: 12,
  esencial: { weekend: [720, 80], midweek: [520, 60] },
  plena: { weekend: [920, 120], midweek: [780, 100] }
};
// Los mismos precios con un aumento en %, redondeados al dólar.
// «extra» fija a mano la persona adicional de una versión: { esencial: { weekend: 138 }, ... }.
const conAumento = (pct, extra = {}) => { const up = v => Math.round(v * (1 + pct / 100));
  const k = (plan, o) => Object.fromEntries(Object.entries(o).map(([n, [b, x]]) => [n, [up(b), extra[plan]?.[n] ?? up(x)]]));
  return { ...PRECIOS, esencial: k("esencial", PRECIOS.esencial), plena: k("plena", PRECIOS.plena) }; };
// Temporada alta: el año con calendario cargado más próximo (o ALTA_AÑO=2028 npm run brochure).
const ALTA_Y = +(process.env.ALTA_AÑO || Object.keys(HIGH).map(Number).filter(y => y >= new Date().getFullYear()).sort()[0] || 0);

// ---------- Versiones ----------
// Idioma, aumento de precios (%) y archivo. Las de la carpeta pdf/ no se publican en la web.
const VERSIONES = [
  { lang: "es", pct: 0, out: "public/casa-maracuya.pdf" },
  { lang: "en", pct: 0, out: "public/casa-maracuya-en.pdf" },
  { lang: "es", pct: 15, extra: { esencial: { weekend: 138, midweek: 100 }, plena: { weekend: 176, midweek: 130 } }, out: "pdf/casa-maracuya-15.pdf" },
  { lang: "en", pct: 15, extra: { esencial: { weekend: 138, midweek: 100 }, plena: { weekend: 176, midweek: 130 } }, out: "pdf/casa-maracuya-en-15.pdf" }
];
for (const v of VERSIONES) {
  const P = conAumento(v.pct, v.extra);
  const { html, N } = brochureHTML(v.lang, P, { img, logo, EMAIL, WA_TXT, ALTA_Y, HIGH, MIN_ALTA });
  const out = path.join(ROOT, v.out); fs.mkdirSync(path.dirname(out), { recursive: true });
  const file = path.join(tmp, `${path.basename(v.out, ".pdf")}.html`);
  fs.writeFileSync(file, html);
  execFileSync(browser, [
    "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files",
    "--run-all-compositor-stages-before-draw", "--virtual-time-budget=15000",
    `--user-data-dir=${path.join(tmp, "perfil")}`, `--print-to-pdf=${out}`, pathToFileURL(file).href
  ], { stdio: "ignore" });
  console.log(`✓ ${v.out} (${v.lang}${v.pct ? `, +${v.pct}%` : ""}, ${N} páginas, ${(fs.statSync(out).size / 1024).toFixed(0)} kB)`);
}
if (process.env.PDFS_KEEP) console.log("HTML en", tmp); else fs.rmSync(tmp, { recursive: true, force: true });
