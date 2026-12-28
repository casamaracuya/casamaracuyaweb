// Envía al teléfono los avisos pendientes del equipo (migración 0052, spec docs/specs/avisos-telefono.md).
// La llama la base cada minuto (pg_cron + pg_net) con la clave interna de avisos_config;
// sin esa clave no hace nada. No usa sesión de usuario (se publica con --no-verify-jwt).
//
// La primera vez crea las llaves de los avisos (VAPID) y las guarda en avisos_config,
// que solo leen la base y esta función. No hay que configurar secretos a mano.
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
//
// Publicar: supabase functions deploy enviar-avisos --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import webpush from "npm:web-push@3.6.7";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async req => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let { data: cfg, error } = await db.from("avisos_config").select("clave, vapid_publica, vapid_privada").eq("id", 1).single();
  if (error || !cfg) return json({ ok: false, error: "Sin configuración" }, 500);
  const clave = req.headers.get("x-avisos-clave") || "";
  if (!clave || clave !== cfg.clave) return json({ ok: false }, 401);

  // Primera vez: crear las llaves.
  if (!cfg.vapid_publica || !cfg.vapid_privada) {
    const k = webpush.generateVAPIDKeys();
    await db.rpc("avisos_guardar_llaves", { p_publica: k.publicKey, p_privada: k.privateKey });
    ({ data: cfg } = await db.from("avisos_config").select("clave, vapid_publica, vapid_privada").eq("id", 1).single());
    if (!cfg?.vapid_publica) return json({ ok: false, error: "No se guardaron las llaves" }, 500);
  }
  webpush.setVapidDetails("mailto:reservas@casa-maracuya.com", cfg.vapid_publica, cfg.vapid_privada);

  const corte = new Date().toISOString();
  const { data: lista, error: e2 } = await db.rpc("avisos_a_enviar", { p_limite: 2000 });
  if (e2) return json({ ok: false, error: e2.message }, 500);

  const ok = new Set<string>(), vencidas = new Set<string>();
  const porAviso = new Map<string, { bien: number; mal: number }>();
  await Promise.all((lista || []).map(async (a: { aviso_id: string; endpoint: string; p256dh: string; auth: string; titulo: string; cuerpo: string; url: string; tipo: string }) => {
    const st = porAviso.get(a.aviso_id) || { bien: 0, mal: 0 }; porAviso.set(a.aviso_id, st);
    try {
      await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
        JSON.stringify({ title: a.titulo, body: a.cuerpo, url: a.url, tag: `${a.tipo}-${a.aviso_id}` }),
        { TTL: 6 * 3600, urgency: a.tipo === "resumen" ? "normal" : "high" });
      st.bien++; ok.add(a.endpoint);
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) vencidas.add(a.endpoint);   // ese teléfono ya no tiene los avisos
      else st.mal++;
    }
  }));
  // Se reintenta solo el aviso que no llegó a nadie por un error pasajero (así nadie lo recibe repetido).
  const fallidos = [...porAviso].filter(([, s]) => s.bien === 0 && s.mal > 0).map(([id]) => id);
  const { error: e3 } = await db.rpc("avisos_marcar", { p_corte: corte, p_fallidos: fallidos, p_ok: [...ok], p_vencidas: [...vencidas] });
  if (e3) return json({ ok: false, error: e3.message }, 500);
  return json({ ok: true, enviados: ok.size, avisos: porAviso.size, vencidas: vencidas.size, reintentar: fallidos.length });
});
