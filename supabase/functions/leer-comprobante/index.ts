// Lee la foto (o el PDF) de un comprobante de pago con Claude (visión) y devuelve lo que trae: si es un
// comprobante, el método, la moneda, el monto, la referencia y la fecha. El panel llena los campos
// y la persona que cobra SIEMPRE revisa y confirma antes de guardar; nada se registra desde aquí.
// Solo para quien cobra: Dirección, Administración y Recepción.
//
// La foto viaja a la API de Anthropic solo para leerla. El panel la achica antes (≈1100 px).
//
// Secretos (Supabase › Edge Functions › Secrets):
//   ANTHROPIC_API_KEY  llave de https://platform.claude.com (con un tope de gasto bajo)
// SUPABASE_URL y SUPABASE_ANON_KEY los pone Supabase solo.
// Publicar: supabase functions deploy leer-comprobante
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const MODELO = "claude-haiku-5-5";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TIPOS = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const HERRAMIENTA = {
  name: "comprobante",
  description: "Datos leídos de la imagen de un comprobante de pago.",
  input_schema: {
    type: "object",
    properties: {
      es_comprobante: { type: "boolean", description: "true solo si la imagen es un comprobante o captura de un pago o transferencia" },
      metodo: { type: "string", enum: ["Zelle", "Binance (USDT)", "Pago móvil", "Transferencia Bs", "Efectivo", "Otro", "No se ve"] },
      moneda: { type: "string", enum: ["USD", "Bs", "COP", "EUR", "Otra", "No se ve"], description: "USD dólares, Bs bolívares, COP pesos colombianos, EUR euros. Fíjate en el símbolo y el país del banco." },
      monto: { type: ["number", "null"], description: "Monto pagado, como número (sin separadores de miles). null si no se lee." },
      referencia: { type: ["string", "null"], description: "Número de referencia, confirmación u ID de la orden, tal como aparece. null si no hay." },
      fecha: { type: ["string", "null"], description: "Fecha del pago en formato AAAA-MM-DD si se ve. null si no." },
      ordenante: { type: ["string", "null"], description: "Nombre de quien paga, si aparece." },
      seguridad: { type: "string", enum: ["alta", "media", "baja"], description: "Qué tan claro se leyó el monto y la referencia" },
      nota: { type: "string", description: "Una frase corta en español si algo no se ve bien o no parece un comprobante. Vacía si todo está claro." }
    },
    required: ["es_comprobante", "metodo", "moneda", "monto", "referencia", "fecha", "seguridad", "nota"]
  }
};

const INSTRUCCIONES = `Eres el asistente de cobros de una casa vacacional en Venezuela. Te llega la imagen de un comprobante de pago que envió un huésped.
Lee solo lo que se ve en la imagen. No inventes ni completes datos.
- Zelle suele mostrar «Zelle», un monto en dólares y un número de confirmación.
- Binance muestra USDT, un ID de orden o de transacción.
- Pago móvil o transferencia en bolívares muestran «Bs.» o «VES», banco, referencia y a veces el teléfono.
- En Venezuela los montos en bolívares usan punto para miles y coma para decimales: «1.015.207,50» es 1015207.5.
- Distingue bien la moneda: «$» en Zelle o USDT es dólar; «Bs.», «VES» o un banco venezolano es bolívar; «COP», «pesos» o bancos colombianos (Bancolombia, Nequi, Daviplata) son pesos colombianos; «€» es euro. Si no estás seguro, pon «No se ve».
- Si ves varios montos (comisión, saldo), el monto es lo que se pagó o transfirió.
Si la imagen no es un comprobante de pago, pon es_comprobante=false y explica en nota qué es.`;

// Gastos (0038): la foto es la factura o el recibo de una compra de la casa.
const INSTRUCCIONES_FACTURA = `Eres el asistente de gastos de una casa vacacional en Venezuela. Te llega la foto de una factura, recibo, ticket o comprobante de pago de una compra de la casa (mercado, gasolina, repuestos, servicios…).
Lee solo lo que se ve en la imagen. No inventes ni completes datos.
- es_comprobante=true si es una factura, recibo, ticket o comprobante de pago; false si es otra cosa (explica en nota).
- monto es el TOTAL pagado (no el subtotal ni el IVA por separado).
- En Venezuela los montos en bolívares usan punto para miles y coma para decimales: «1.015.207,50» es 1015207.5.
- Moneda: «Bs.», «VES» o un comercio venezolano con montos grandes es bolívar; «$» o «USD» es dólar; «COP» o «pesos» son pesos colombianos; «€» es euro. Si no estás seguro, pon «No se ve».
- metodo: cómo se pagó si se ve (efectivo, punto de venta, pago móvil, Zelle, Binance); si no se ve, «No se ve».
- referencia: número de factura o de control si se ve.`;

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
    const cuerpo = await req.json().catch(() => ({}));
    const factura = cuerpo.clase === "factura";
    // Pagos: quien cobra. Facturas: cualquiera del equipo con un rol (cada quien anota sus gastos).
    if (factura ? !(perfil?.roles || []).length : !(perfil?.roles || []).some((r: string) => ["direccion", "admin", "recepcion"].includes(r))) return json({ error: "Tu rol no registra pagos" }, 403);

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "sin_llave", mensaje: "Falta configurar la lectura automática (ANTHROPIC_API_KEY)" }, 503);

    const { imagen, tipo } = cuerpo;
    if (typeof imagen !== "string" || imagen.length < 100) return json({ error: "Falta la imagen" }, 400);
    if (imagen.length > 7_000_000) return json({ error: "La imagen es muy grande" }, 413);
    const pdf = tipo === "application/pdf";
    const mt = TIPOS.includes(tipo) ? tipo : "image/jpeg";
    // Un PDF va como documento (Claude lo lee igual que una foto); una imagen, como imagen.
    const archivo = pdf ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: imagen } }
      : { type: "image", source: { type: "base64", media_type: mt, data: imagen } };

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODELO, max_tokens: 400, system: factura ? INSTRUCCIONES_FACTURA : INSTRUCCIONES,
        tools: [HERRAMIENTA], tool_choice: { type: "tool", name: "comprobante" },
        messages: [{ role: "user", content: [
          archivo,
          { type: "text", text: factura ? "Lee esta factura." : "Lee este comprobante." }
        ] }]
      })
    });
    if (!res.ok) {
      const t = await res.text();
      // Sin saldo o sin permiso: el panel sigue funcionando y la persona escribe los datos a mano.
      if (/credit balance|billing|insufficient/i.test(t)) return json({ error: "sin_saldo", mensaje: "La lectura automática se quedó sin saldo" }, 402);
      if (res.status === 401 || res.status === 403) return json({ error: "llave_invalida", mensaje: "La llave de la lectura automática no es válida" }, 503);
      return json({ error: "no_leyo", mensaje: `No se pudo leer (${res.status})` }, 502);
    }
    const d = await res.json();
    const out = (d.content || []).find((c: any) => c.type === "tool_use")?.input;
    if (!out) return json({ error: "no_leyo", mensaje: "No se pudo leer el comprobante" }, 502);
    return json({ ok: true, ...out });
  } catch (e) {
    return json({ error: "no_leyo", mensaje: String((e as Error)?.message || e) }, 500);
  }
});
