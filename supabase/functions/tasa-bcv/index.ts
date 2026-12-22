// Trae la tasa oficial del euro (y del dólar) que publica el BCV y la guarda en «tasas» (0035).
// La llama el panel cuando la última tasa guardada no es de hoy, o cuando alguien toca «Actualizar».
// Lee primero www.bcv.org.ve; si no responde (su certificado a veces falla fuera de Venezuela), usa
// ve.dolarapi.com (la tasa «oficial», que es la del BCV) y por último bcv.today.
// Solo para el equipo que cobra: Dirección, Administración y Recepción.
//
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
// Publicar: supabase functions deploy tasa-bcv
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const hoyVE = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);   // Venezuela, UTC−4
// «1.004,27410000» → 1004.2741
const numVE = (s: string) => Number(s.trim().replace(/\./g, "").replace(",", "."));

async function desdeBCV(): Promise<{ eur: number; usd: number | null; fecha: string } | null> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch("https://www.bcv.org.ve/", { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (CasaMaracuya panel)" } });
    if (!res.ok) return null;
    const html = await res.text();
    const eur = html.match(/id="euro"[\s\S]*?<strong>\s*([\d.,]+)\s*<\/strong>/i)?.[1];
    const usd = html.match(/id="dolar"[\s\S]*?<strong>\s*([\d.,]+)\s*<\/strong>/i)?.[1];
    const fecha = html.match(/Fecha Valor:[\s\S]*?content="(\d{4}-\d{2}-\d{2})/i)?.[1] || hoyVE();
    if (!eur || !(numVE(eur) > 0)) return null;
    return { eur: numVE(eur), usd: usd ? numVE(usd) : null, fecha };
  } catch { return null; } finally { clearTimeout(t); }
}

async function desdeDolarApi(): Promise<{ eur: number; usd: number | null; fecha: string } | null> {
  try {
    const get = async (u: string) => { const r = await fetch(u, { headers: { Accept: "application/json" } }); return r.ok ? await r.json() : null; };
    const [eu, us] = await Promise.all([get("https://ve.dolarapi.com/v1/euros"), get("https://ve.dolarapi.com/v1/dolares")]);
    const of = (xs: any) => (Array.isArray(xs) ? xs : [xs]).find((x: any) => x && String(x.fuente).toLowerCase() === "oficial");
    const e = of(eu), d = of(us);
    const eur = Number(e?.promedio ?? e?.venta);
    if (!(eur > 0)) return null;
    const usd = Number(d?.promedio ?? d?.venta);
    const f = String(e?.fechaActualizacion || "").slice(0, 10);
    return { eur, usd: usd > 0 ? usd : null, fecha: /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : hoyVE() };
  } catch { return null; }
}

async function desdeCopia(): Promise<{ eur: number; usd: number | null; fecha: string } | null> {
  try {
    const res = await fetch("https://bcv.today/api/rate.json");
    if (!res.ok) return null;
    const d = await res.json();
    const eur = Number(d.EUR ?? d.eur), usd = Number(d.USD ?? d.usd);
    if (!(eur > 0)) return null;
    const f = String(d.date ?? d.fecha ?? d.fecha_valor ?? "").slice(0, 10);
    return { eur, usd: usd > 0 ? usd : null, fecha: /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : hoyVE() };
  } catch { return null; }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") || "";
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user: u } } = await user.auth.getUser();
    if (!u) return json({ error: "Inicia sesión en el panel" }, 401);
    const { data: perfil } = await user.from("perfiles").select("roles").eq("id", u.id).maybeSingle();
    if (!(perfil?.roles || []).some((r: string) => ["direccion", "admin", "recepcion"].includes(r))) return json({ error: "Tu rol no actualiza la tasa" }, 403);

    const { forzar } = await req.json().catch(() => ({}));
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const hoy = hoyVE();
    if (!forzar) {
      const { data: ya } = await db.from("tasas").select("fecha,eur,fuente").gte("fecha", hoy).limit(1).maybeSingle();
      if (ya) return json({ ok: true, ...ya, nueva: false });
    }
    let t = await desdeBCV(), fuente = "bcv";
    if (!t) { t = await desdeDolarApi(); fuente = "bcv (dolarapi)"; }
    if (!t) { t = await desdeCopia(); fuente = "bcv (bcv.today)"; }
    if (!t) return json({ error: "El BCV no respondió. Escribe la tasa a mano en Tarifas." }, 502);
    // Una corrección a mano del mismo día no se pisa sola.
    const { data: manual } = await db.from("tasas").select("fuente").eq("fecha", t.fecha).maybeSingle();
    if (manual?.fuente === "manual" && !forzar) return json({ ok: true, fecha: t.fecha, eur: t.eur, fuente: "manual", nueva: false });
    const { error } = await db.from("tasas").upsert({ fecha: t.fecha, eur: t.eur, usd: t.usd, fuente, actualizada: new Date().toISOString(), puesta_por: null });
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, fecha: t.fecha, eur: t.eur, usd: t.usd, fuente, nueva: true });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
