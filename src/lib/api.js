// Capa de datos del panel: todas las consultas a Supabase.
import { supabase } from "./supabase.js";

const friendly = (e) => {
  const m = (e && (e.message || e.details)) || String(e);
  if (e && e.code === "23P01") return "Esas noches ya están tomadas por otra reserva.";
  if (/row-level security|permission/i.test(m)) return "Tu rol no tiene permiso para hacer esto.";
  return m;
};
const ok = ({ data, error }) => { if (error) throw new Error(friendly(error)); return data; };
const ms = t => (t ? new Date(t).getTime() : null);
const myId = async () => (await supabase.auth.getSession()).data.session?.user?.id || null;
// Reconoce a un huésped por los últimos 10 dígitos de su teléfono.
export const telNorm = p => (p || "").replace(/\D/g, "").slice(-10);
export const findGuest = (S, phone) => {
  const n = telNorm(phone); if (n.length < 7) return null;
  const hit = Object.entries(S.guests).find(([, g]) => (g.telNorm || telNorm(g.phone)) === n);
  return hit ? hit[0] : null;
};

// Columnas que el equipo lee directo. El teléfono, el correo, las cédulas y el comprobante
// no están aquí: los entrega datos_personales() solo a quien le toca (migración 0015).
// Si agregas una columna a estas tablas, súmala aquí y en el «grant select» de la migración.
const COLS = {
  huespedes: "id,nombre,ciudad,alergias,gustos,mascota,celebra,kite,visitas,creado,cumple,no_le_gusta,notas",
  acompanantes: "id,huesped_id,nombre,relacion,cumple,alergias,notas,creado,edad",
  reservas: "id,codigo,huesped_id,plan,personas,mascota,llegada,salida,estado,canal,idioma,total,pagado,notas,vence_en,creado," +
    "hora_llegada,adultos,ninos,vehiculos,bebidas,requerimientos,motivo,mascota_nombre,mascota_raza,ficha_firma,ficha_firmada,ficha_por,ficha_en," +
    "concepto,comprobante_enviado"
};
async function privateData() {
  const { data, error } = await supabase.rpc("datos_personales");
  if (!error) return data || { huespedes: [], acompanantes: [], reservas: [] };
  // Mientras no se haya corrido la migración 0015, la función no existe: se leen como antes.
  const [h, a, r] = await Promise.all([
    supabase.from("huespedes").select("id,telefono,tel_norm,email,documento"),
    supabase.from("acompanantes").select("id,documento"),
    supabase.from("reservas").select("id,ocupantes,comprobante_token,comprobante_correo")
  ]);
  return { huespedes: h.data || [], acompanantes: a.data || [], reservas: r.data || [] };
}
async function mergePrivate(S) {
  const p = await privateData();
  (p.huespedes || []).forEach(x => { const g = S.guests[x.id]; if (g) Object.assign(g, { phone: x.telefono || "", telNorm: x.tel_norm || "", email: x.email || "", doc: x.documento || "" }); });
  const docs = {}; (p.acompanantes || []).forEach(x => { docs[x.id] = x.documento || ""; });
  Object.values(S.guests).forEach(g => g.companions.forEach(c => { c.doc = docs[c.id] || ""; }));
  const rs = {}; (p.reservas || []).forEach(x => { rs[x.id] = x; });
  S.reservas.forEach(r => { const x = rs[r.id]; if (!x) return; r.ficha.people = x.ocupantes || []; r.receiptToken = x.comprobante_token || null; r.receiptTo = x.comprobante_correo || "";
    r.emergency = x.emergencia && x.emergencia.nombre ? { name: x.emergencia.nombre, rel: x.emergencia.parentesco || "", phone: x.emergencia.telefono || "" } : null; });
}

// Fotos del celular: se reducen a 1600 px y JPG antes de subirlas (de ~4 MB a ~300 KB). PDF y otros, tal cual.
async function shrinkImage(file, max = 1600) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.82));
    return blob ? new File([blob], "comprobante.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

/* ===================== Supabase ===================== */
const real = {
  async session() { const { data } = await supabase.auth.getSession(); return data.session; },
  onAuth(cb) { const { data } = supabase.auth.onAuthStateChange((e, s) => cb(s, e)); return () => data.subscription.unsubscribe(); },
  async signIn(email, password) { ok(await supabase.auth.signInWithPassword({ email, password })); },
  async resetPassword(email) { ok(await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin` })); },
  async updatePassword(password) { ok(await supabase.auth.updateUser({ password })); },
  async signOut() { await supabase.auth.signOut(); },
  // Cada persona escribe su propio nombre (al aceptar la invitación o desde Perfil).
  async setMiNombre(_S, name) {
    const n = name.trim().replace(/\s+/g, " ");
    await supabase.auth.updateUser({ data: { nombre: n } });
    ok(await supabase.rpc("fijar_mi_nombre", { p_nombre: n }));
  },
  async me() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const p = ok(await supabase.from("perfiles").select("*").eq("id", user.id).maybeSingle());
    // Si el perfil todavía tiene el nombre sacado del correo, usa el que la persona escribió al entrar.
    const auto = !p?.nombre || p.nombre === user.email.split("@")[0];
    return { id: user.id, email: user.email, name: (auto && user.user_metadata?.nombre) || p?.nombre || user.email, roles: p?.roles || [] };
  },
  async load() {
    await supabase.rpc("liberar_vencidas");
    const q = t => supabase.from(t).select(COLS[t] || "*");
    const [hu, ac, re, ta, ha, ex, bl, pa, co, me, tf, pr, pe] = await Promise.all([
      q("huespedes"), q("acompanantes").order("creado"), q("reservas"), q("tareas").order("creado"), q("habitaciones").order("orden"), q("exteriores").order("orden"),
      q("bloqueos").order("desde"), q("pagos"), q("compras").order("creado", { ascending: false }),
      q("menus"), q("tarifas"), q("promociones").order("nombre"), q("perfiles").order("nombre")
    ]);
    // Semáforo de calidad: la base de datos solo se lo entrega a Dirección y Calidad.
    const au = await q("auditorias");
    // Cartas de menú (0013). Si la tabla aún no existe, el editor funciona pero no guarda.
    const ca = await q("cartas").order("creado");
    const S = {
      guests: {}, reservas: [], tasks: [], rooms: [], outside: [], blocks: [], payments: [], shopping: [], menus: {}, rates: {}, promos: [], team: [], audits: [], cartas: null
    };
    (hu.data || []).forEach(g => S.guests[g.id] = { name: g.nombre, city: g.ciudad, phone: "", telNorm: "", email: "", doc: "", birthday: g.cumple,
      allergies: g.alergias || [], likes: g.gustos || [], dislikes: g.no_le_gusta || [], notes: g.notas || "", pet: g.mascota, visits: g.visitas, kite: g.kite, celebra: g.celebra, companions: [] });
    (ac.data || []).forEach(a => S.guests[a.huesped_id]?.companions.push({ id: a.id, name: a.nombre, rel: a.relacion, birthday: a.cumple, allergies: a.alergias, notes: a.notas, doc: "", age: a.edad }));
    S.reservas = (re.data || []).map(r => ({ id: r.id, code: r.codigo, loc: "", g: r.huesped_id, plan: r.plan, people: r.personas, pet: r.mascota, in: r.llegada, out: r.salida, state: r.estado, channel: r.canal, lang: r.idioma || "es", created: ms(r.creado), hold: ms(r.vence_en), notes: r.notas,
      // Ficha de registro: la llena el huésped en papel y el equipo la pasa al panel.
      total: +r.total || 0, concept: r.concepto || "", receiptToken: null, receiptSent: ms(r.comprobante_enviado), receiptTo: "",
      ficha: { filled: !!r.ficha_en, at: ms(r.ficha_en), by: r.ficha_por, signed: ms(r.ficha_firmada), firma: r.ficha_firma || "", arrival: r.hora_llegada || "", adults: r.adultos, kids: r.ninos,
        vehicles: r.vehiculos || [], drinks: r.bebidas || "", needs: r.requerimientos || "", reason: r.motivo || "", petName: r.mascota_nombre || "", petBreed: r.mascota_raza || "", people: [] } }));
    S.tasks = (ta.data || []).map(t => ({ id: t.id, area: t.area, title: t.titulo, res: t.reserva_id, due: t.para, time: t.hora, done: t.hecha, damage: t.dano, photoPath: t.foto_url,
      who: t.asignada_a, doing: !!t.en_proceso && !t.hecha, doneBy: t.hecha_por, doneAt: ms(t.hecha_en) }));
    const withPhoto = S.tasks.filter(t => t.photoPath);
    if (withPhoto.length) {
      const { data } = await supabase.storage.from("danos").createSignedUrls(withPhoto.map(t => t.photoPath), 3600);
      (data || []).forEach((d, i) => { withPhoto[i].photo = d.signedUrl; });
    }
    S.rooms = (ha.data || []).map(h => ({ id: h.id, name: h.nombre, note: h.nota, img: h.foto, state: h.estado, by: h.cambiado_por || null, at: ms(h.cambiado_en) }));
    S.outside = (ex.data || []).map(e => ({ id: e.id, name: e.nombre, ok: e.al_dia, by: e.cambiado_por || null, at: ms(e.cambiado_en) }));
    S.blocks = (bl.data || []).map(b => ({ id: b.id, from: b.desde, to: b.hasta, reason: b.motivo }));
    S.payments = (pa.data || []).map(p => ({ id: p.id, res: p.reserva_id, amount: +p.monto, method: p.metodo, date: p.fecha, kind: p.tipo, by: p.creado_por, check: p.verificacion || "",
      currency: p.moneda || "USD", orig: p.monto_original != null ? +p.monto_original : null, rate: p.tasa != null ? +p.tasa : null,
      ref: p.referencia || "", proof: p.comprobante_path || null, cashWith: p.efectivo_lo_tiene || "", at: ms(p.creado) }));
    // Devoluciones (0034): entran como movimientos negativos, así todo lo que suma Ingresos ya las descuenta.
    const dv = await supabase.from("devoluciones").select("*");
    (dv.error ? [] : dv.data).forEach(d => S.payments.push({ id: "dev-" + d.id, res: d.reserva_id, amount: -d.monto, method: d.metodo, date: d.fecha, kind: "Devolución", refund: true,
      by: d.creado_por, currency: "USD", orig: null, rate: null, ref: d.nota || "", proof: null, cashWith: "", at: ms(d.creado) }));
    const cf = await supabase.from("cambios_fecha").select("*").order("hecho_en");
    S.dateChanges = cf.error ? [] : cf.data.map(c => ({ id: c.id, res: c.reserva_id, fromIn: c.llegada_antes, fromOut: c.salida_antes, toIn: c.llegada_nueva, toOut: c.salida_nueva,
      reactivated: c.reactivada, reason: c.motivo, warnings: c.avisos || [], by: c.hecho_por, at: ms(c.hecho_en) }));
    const paid = {}; S.payments.forEach(p => { paid[p.res] = (paid[p.res] || 0) + p.amount; });
    S.reservas.forEach(r => { r.paid = paid[r.id] || 0; });
    S.shopping = (co.data || []).map(c => ({ id: c.id, text: c.texto, done: c.hecho, res: c.reserva_id || null, item: c.item_id || null, auto: !!c.auto }));
    (me.data || []).forEach(m => S.menus[m.reserva_id] = m.texto);
    // Menú de la estadía (0041): estado de cada menú, recetario, reglas por día y plan.
    S.menuSt = {}; (me.data || []).forEach(m => { if (m.estado) S.menuSt[m.reserva_id] = { state: m.estado, note: m.nota_direccion || "", sentAt: ms(m.enviado_en), by: m.aprobado_por, at: ms(m.aprobado_en) }; });
    const [rc, mr, mp] = await Promise.all([supabase.from("recetas").select("*").order("nombre"), supabase.from("menu_reglas").select("*"), supabase.from("menu_plan").select("*")]);
    S.recetas = rc.error ? null : rc.data.map(r => ({ id: r.id, name: r.nombre, desc: r.descripcion || "", meal: r.comida, alerg: r.alergenos || [], ing: r.ingredientes || [], active: r.activa }));
    S.menuRules = {}; (mr.error ? [] : mr.data).forEach(x => { (S.menuRules[x.plan] ||= {})[x.dia] = x.comidas || []; });
    S.menuPlan = {}; (mp.error ? [] : mp.data).forEach(x => { (S.menuPlan[x.reserva_id] ||= {})[`${x.fecha}|${x.comida}`] = { receta: x.receta_id, note: x.nota || "", served: ms(x.servido_en), opts: x.opciones || null, chosen: Array.isArray(x.elegido) && x.elegido.length ? x.elegido : null, chosenAt: ms(x.elegido_en) }; });
    (tf.data || []).forEach(t => S.rates[t.clave] = t.monto == null ? "" : String(t.monto));
    // 0035: la tasa BCV del euro más reciente. Si no es de hoy, se le pide al BCV (función tasa-bcv) sin esperar.
    const tz = await supabase.from("tasas").select("fecha,eur,usd,fuente,actualizada").lte("fecha", hoyVE()).order("fecha", { ascending: false }).limit(1);
    const t0 = tz.error ? null : tz.data?.[0];
    S.tasa = t0 ? { fecha: t0.fecha, eur: Number(t0.eur), usd: t0.usd != null ? Number(t0.usd) : null, fuente: t0.fuente } : null;
    if (!tz.error && (!t0 || t0.fecha < hoyVE()) && !pedidaTasa) { pedidaTasa = true; supabase.functions.invoke("tasa-bcv", { body: {} }).catch(() => {}); }
    S.promos = (pr.data || []).map(p => ({ id: p.id, name: p.nombre, on: p.activa }));
    S.team = (pe.data || []).map(p => ({ id: p.id, name: p.nombre, roles: p.roles || [], phone: p.telefono || "" }));
    S.audits = (au.data || []).map(a => ({ id: a.id, res: a.reserva_id, area: a.ambito, level: a.nivel, note: a.nota, at: ms(a.creado) }));
    if (!ca.error) S.cartas = (ca.data || []).map(c => ({ id: c.id, name: c.nombre, data: c.datos || {}, updated: ms(c.actualizado) }));
    // Gastos y cajas (0038). Si las tablas aún no existen, todo queda vacío.
    const [cj, mv, cg] = await Promise.all([supabase.from("cajas").select("*").order("nombre"), supabase.from("movimientos").select("*").order("fecha", { ascending: false }), supabase.from("categorias_gasto").select("*").order("orden")]);
    S.cajas = cj.error ? [] : cj.data.map(c => ({ id: c.id, name: c.nombre, cur: c.moneda, kind: c.tipo, owner: c.dueno, method: c.metodo || null, active: c.activa !== false, since: (c.creada || "").slice(0, 10) }));
    S.movs = mv.error ? [] : mv.data.map(m => ({ id: m.id, type: m.tipo, date: m.fecha, from: m.caja_origen, to: m.caja_destino, amount: +m.monto, amountTo: m.monto_destino != null ? +m.monto_destino : null,
      rate: m.tasa != null ? +m.tasa : null, usd: +m.monto_usd || 0, cat: m.categoria || "", res: m.reserva_id || null, sub: m.subcategoria || "", concept: m.concepto || "", proof: m.comprobante_path, check: m.verificacion || "", by: m.creado_por, at: ms(m.creado), fijo: m.gasto_fijo_id || null, mesFijo: m.mes_fijo || null, cxp: m.cuenta_pagar_id || null, cxpAmt: m.monto_cuenta != null ? +m.monto_cuenta : null }));
    // 0046: proveedores y cuentas por pagar (solo Dirección y Administración las leen).
    const [pv, cx] = await Promise.all([supabase.from("proveedores").select("*").order("nombre"), supabase.from("cuentas_pagar").select("*").order("vence")]);
    S.provs = pv.error ? null : pv.data.map(p => ({ id: p.id, name: p.nombre, rif: p.rif || "", phone: p.telefono || "", email: p.email || "", cat: p.categoria || "", notes: p.notas || "", active: p.activo }));
    S.cxp = cx.error ? null : cx.data.map(c => ({ id: c.id, prov: c.proveedor_id, num: c.numero || "", date: c.fecha, due: c.vence, cur: c.moneda, amount: +c.monto, cat: c.categoria, concept: c.concepto || "", photo: c.foto_path, state: c.estado, why: c.motivo || "", at: ms(c.creada) }));
    // 0051: la cuenta de extras de cada estadía y su lista de precios. null = aún sin la migración.
    const xp = await supabase.from("extras_precios").select("*").order("nombre");
    S.extrasPrecios = xp.error ? null : xp.data.map(x => ({ id: x.id, name: x.nombre, kind: x.tipo, price: +x.precio_usd, active: x.activo }));
    const xe = await supabase.from("extras").select("*").order("creado");
    S.extras = xe.error ? [] : xe.data.map(x => ({ id: x.id, res: x.reserva_id, priceId: x.precio_id, name: x.nombre, kind: x.tipo, qty: +x.cantidad, price: +x.precio_usd,
      note: x.nota || "", void: x.anulado, why: x.motivo || "", by: x.creado_por, at: ms(x.creado), date: String(x.creado).slice(0, 10) }));
    // 0052: avisos al teléfono. Preferencias propias; dispositivos propios (Dirección y Administración ven todos).
    const avp = await supabase.from("avisos_preferencias").select("tipo, activo");
    S.avisosOff = avp.error ? null : avp.data.filter(x => !x.activo).map(x => x.tipo);
    const avd = await supabase.from("avisos_dispositivos").select("*");
    S.dispositivos = avd.error ? [] : avd.data.map(x => ({ id: x.id, who: x.perfil_id, equipo: x.equipo, plat: x.plataforma, movil: x.movil, app: x.instalada, avisos: x.avisos, visto: ms(x.visto), vistoApp: ms(x.visto_app) }));
    // 0054: la campanita: mis avisos de los últimos 30 días. null = aún sin la migración.
    const mav = await supabase.rpc("mis_avisos", { p_limite: 40 });
    S.misAvisos = mav.error ? null : (mav.data || []).map(x => ({ id: x.id, tipo: x.tipo, title: x.titulo, body: x.cuerpo, url: x.url, at: ms(x.creado), nuevo: x.nuevo }));
    // 0047: el colchón mínimo del flujo de caja (solo lo leen Dirección y Administración). undefined = aún sin la migración.
    const af = await supabase.from("ajustes_finanzas").select("colchon_usd").limit(1);
    S.colchon = af.error ? undefined : (af.data?.[0]?.colchon_usd != null ? +af.data[0].colchon_usd : null);
    // 0045: presupuesto mensual por categoría (solo lo leen Dirección y Administración).
    const bu = await supabase.from("presupuestos").select("categoria, mes, monto_usd");
    S.budget = {}; (bu.error ? [] : bu.data).forEach(x => { const o = (S.budget[x.categoria] ||= { all: null, m: {} }); if (x.mes) o.m[x.mes.slice(0, 7)] = +x.monto_usd; else o.all = +x.monto_usd; });
    S.cats = {}; (cg.error ? [] : cg.data).filter(c => c.activa !== false).forEach(c => { S.cats[c.clave] = { name: c.nombre, parent: c.padre || null, order: c.orden }; });
    // Inventario por área (0039). Si las tablas aún no existen, queda vacío.
    const desde = new Date(Date.now() - 120 * 864e5).toISOString();
    const [ii, im] = await Promise.all([supabase.from("inventario_items").select("*").eq("activo", true).order("nombre"), supabase.from("inventario_movs").select("*").gte("creado", desde).order("creado", { ascending: false }).limit(800)]);
    S.inv = ii.error ? [] : ii.data.map(i => ({ id: i.id, area: i.area, name: i.nombre, kind: i.tipo, unit: i.unidad, qty: +i.cantidad, min: i.minimo != null ? +i.minimo : null, ideal: i.ideal != null ? +i.ideal : null, cost: i.costo_unidad != null ? +i.costo_unidad : null,
      place: i.ubicacion || "", buyUnit: i.unidad_compra || "", factor: i.factor_compra != null ? +i.factor_compra : null }));
    S.invMovs = im.error ? [] : im.data.map(m => ({ id: m.id, item: m.item_id, type: m.tipo, qty: +m.cantidad, before: +m.cantidad_antes, note: m.nota || "", photo: m.foto_path, res: m.reserva_id, mov: m.movimiento_id, cost: m.costo_unidad != null ? +m.costo_unidad : null, by: m.creado_por, at: ms(m.creado), conteo: m.conteo_id || null }));
    // 0050: los conteos del mes (los últimos 60).
    const ic = await supabase.from("inventario_conteos").select("*").order("creado", { ascending: false }).limit(60);
    S.conteos = ic.error ? null : ic.data.map(c => ({ id: c.id, area: c.area, n: c.articulos, dif: c.con_diferencia, usd: +c.valor_usd, by: c.creado_por, at: ms(c.creado) }));
    // 0048: lo que se usó del inventario con cada reserva y lo que entró desde un gasto, sin límite de fecha (rentabilidad por estadía).
    const ir = await supabase.from("inventario_movs").select("id,item_id,tipo,cantidad,costo_unidad,reserva_id,movimiento_id").or("reserva_id.not.is.null,movimiento_id.not.is.null");
    S.invRes = ir.error ? [] : ir.data.map(m => ({ id: m.id, item: m.item_id, type: m.tipo, qty: +m.cantidad, cost: m.costo_unidad != null ? +m.costo_unidad : null, res: m.reserva_id, mov: m.movimiento_id }));
    // Nómina y gastos fijos (0040). La nómina solo llega a Dirección y Administración.
    const [np, nl, nq, gf] = await Promise.all([supabase.from("nomina_personas").select("*").order("nombre"), supabase.from("nomina_prestamos").select("*").order("creado"),
      supabase.from("nomina_pagos").select("*").order("periodo_desde", { ascending: false }).limit(500), supabase.from("gastos_fijos").select("*").eq("activo", true).order("dia_mes")]);
    S.nom = { people: np.error ? [] : np.data.map(x => ({ id: x.id, perfil: x.perfil_id, name: x.nombre, job: x.cargo, salary: +x.sueldo_usd, freq: x.frecuencia, since: x.desde, active: x.activo })),
      loans: nl.error ? [] : nl.data.map(x => ({ id: x.id, person: x.persona_id, kind: x.tipo, amount: +x.monto, fee: +x.cuota, left: +x.saldo, note: x.nota, at: ms(x.creado) })),
      pays: nq.error ? [] : nq.data.map(x => ({ id: x.id, person: x.persona_id, from: x.periodo_desde, to: x.periodo_hasta, salary: +x.sueldo, cuts: x.descuentos || [], adj: +x.ajuste, why: x.motivo, net: +x.neto_usd, mov: x.movimiento_id, at: ms(x.creado) })) };
    S.fijos = gf.error ? [] : gf.data.map(x => ({ id: x.id, name: x.nombre, cat: x.categoria, approx: x.monto_aprox != null ? +x.monto_aprox : null, cur: x.moneda, day: x.dia_mes, resp: x.responsable }));
    await mergePrivate(S);
    // Cotizaciones con código (0017). Aparte, por si la migración aún no se corrió.
    const qt = await supabase.from("cotizaciones").select("*").order("creada", { ascending: false }).limit(500);
    S.quotes = qt.error ? [] : qt.data.map(q => ({ id: q.id, code: q.codigo, name: q.nombre, in: q.llegada, out: q.salida, nights: q.noches, people: q.personas,
      totals: q.totales || {}, until: q.vence, res: q.reserva_id, by: q.creado_por, at: ms(q.creada),
      babies: q.bebes || 0, notes: q.notas ?? null, detail: q.detalle || [], basedOn: q.basada_en || null }));
    // Código de reserva CM-XXXXXX (0017). Aparte, para que el panel siga andando si la migración aún no se corrió.
    const lo = await supabase.from("reservas").select("id,localizador,cotizacion_id");
    if (!lo.error) { const m = {}; lo.data.forEach(x => { m[x.id] = x; }); S.reservas.forEach(r => { r.loc = m[r.id]?.localizador || ""; r.quoteId = m[r.id]?.cotizacion_id || null; }); }
    // Portal del cliente «Mi reserva» (0020): de dónde vino la ficha y el envío del acceso. Aparte, por si aún no se corrió.
    const po = await supabase.from("reservas").select("id,ficha_origen,ficha_partes,acceso_enviado,acceso_veces,acceso_por");
    if (!po.error) { const m = {}; po.data.forEach(x => { m[x.id] = x; });
      S.reservas.forEach(r => { const x = m[r.id]; if (!x) return; r.ficha.origin = x.ficha_origen || ""; r.ficha.parts = x.ficha_partes || [];
        r.access = { at: ms(x.acceso_enviado), times: x.acceso_veces || 0, by: x.acceso_por }; }); }
    // Bebés que no pagan (0022). Aparte, por si aún no se corrió.
    const bb = await supabase.from("reservas").select("id,bebes");
    if (!bb.error) { const m = {}; bb.data.forEach(x => { m[x.id] = x.bebes || 0; }); S.reservas.forEach(r => { r.babies = m[r.id] || 0; }); }
    // La conversación de cada solicitud (0019). Aparte, por si la migración aún no se corrió.
    const cv = await supabase.from("conversaciones").select("*").order("creada").limit(3000);
    S.notes = cv.error ? [] : cv.data.map(n => ({ id: n.id, res: n.reserva_id, text: n.texto, by: n.autor, at: ms(n.creada) }));
    // Cobros en espera de aprobación (0017 parte 6).
    const ap = await supabase.from("aprobaciones").select("*").order("pedida_en", { ascending: false }).limit(300);
    S.approvals = ap.error ? [] : ap.data.map(a => ({ id: a.id, res: a.reserva_id, quoteId: a.cotizacion_id, pay: a.pago || {}, diffs: a.diferencias || [], detail: a.detalle, reason: a.motivo,
      state: a.estado, by: a.pedida_por, at: ms(a.pedida_en), doneBy: a.resuelta_por, doneAt: ms(a.resuelta_en), note: a.nota }));
    return S;
  },
  subscribe(onChange) {
    let t; const ping = () => { clearTimeout(t); t = setTimeout(onChange, 400); };
    const ch = supabase.channel("cambios");
    ["reservas","tareas","habitaciones","exteriores","bloqueos","pagos","compras","menus","recetas","menu_plan","menu_reglas","presupuestos","ajustes_finanzas","extras","extras_precios","avisos_dispositivos","avisos_preferencias","proveedores","cuentas_pagar","huespedes","acompanantes","auditorias","cotizaciones","aprobaciones","conversaciones"].forEach(table =>
      ch.on("postgres_changes", { event: "*", schema: "public", table }, ping));
    ch.subscribe();
    return () => supabase.removeChannel(ch);
  },
  async cambiarEstado(_S, id, to) { ok(await supabase.rpc("cambiar_estado", { p_reserva: id, p_estado: to })); },
  // Pago con su prueba (0017). p: { monto, metodo, moneda, monto_original, tasa, referencia, comprobante, efectivo_lo_tiene, total, concepto }.
  // Devuelve { confirmada, localizador, pagado, total, falta }.
  async registrarPago(_S, id, p) { return ok(await supabase.rpc("registrar_pago", { p_reserva: id, p })); },
  // Sube el comprobante (foto reducida o PDF) al bucket privado y devuelve su ruta.
  async subirComprobante(_S, resId, file) {
    const f = await shrinkImage(file);
    const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg";
    const path = `${resId}/${crypto.randomUUID()}.${ext}`;
    ok(await supabase.storage.from("comprobantes").upload(path, f, { contentType: f.type }));
    return path;
  },
  // Cliente + reserva + pago del 100 % en una sola transacción (0017 parte 3).
  async crearReservaPagada(_S, id, p) { return ok(await supabase.rpc("crear_reserva_pagada", { p_id: id, p })); },
  // Cotización con código COT-XXXX (0017 parte 5). Devuelve { codigo, vence }.
  async guardarCotizacion(_S, p) { return ok(await supabase.rpc("guardar_cotizacion", { p })); },
  async resolverAprobacion(_S, id, aprobar, nota = "") { return ok(await supabase.rpc("resolver_aprobacion", { p_id: id, p_aprobar: aprobar, p_nota: nota })); },
  // Historial del cliente (0017 parte 7). La base de datos solo se lo entrega a Dirección.
  // Portal «Mi reserva» (0020): anota que se envió el acceso al cliente; la firma que hizo el cliente.
  // Bebés menores de 3 años que no pagan (0022), de 0 a 2.
  async fijarBebes(_S, id, n) { return ok(await supabase.rpc("fijar_bebes", { p_reserva: id, p_bebes: n })); },
  async registrarAcceso(_S, id) { return ok(await supabase.rpc("registrar_acceso", { p_reserva: id })); },
  async verFirma(_S, id) { return ok(await supabase.rpc("ver_firma", { p_reserva: id })); },
  async historial(_S, guestId) { return ok(await supabase.from("bitacora").select("*").eq("huesped_id", guestId).order("cuando", { ascending: false }).limit(400)); },
  async bitacoraReciente(_S, days = 7) { const d = new Date(Date.now() - days * 864e5).toISOString(); return ok(await supabase.from("bitacora").select("*").gte("cuando", d).order("cuando", { ascending: false }).limit(800)); },
  // Nota de la conversación con el cliente (0019). Queda fija: no se edita ni se borra.
  async anotar(_S, resId, texto) { ok(await supabase.from("conversaciones").insert({ reserva_id: resId, texto, autor: await myId() })); },
  // Limpieza de solicitudes (0030), solo Dirección: archiva las viejas sin movimiento o borra una de prueba.
  async limpiarSolicitudes(_S, dias) { return ok(await supabase.rpc("limpiar_solicitudes", { p_dias: dias, p_simular: false })); },
  async fijarTasa(_S, eur) { ok(await supabase.rpc("fijar_tasa", { p_eur: eur })); },
  async actualizarTasa() { const { data, error } = await supabase.functions.invoke("tasa-bcv", { body: { forzar: true } });
    if (error) { let m = ""; try { m = (await error.context.json())?.error || ""; } catch { /* sin detalle */ }
      throw new Error(m || "No se pudo traer la tasa del BCV. Puedes escribirla a mano."); }
    return data; },
  async cambiarFechas(_S, id, inD, outD, total, motivo) { return ok(await supabase.rpc("cambiar_fechas", { p_reserva: id, p_llegada: inD, p_salida: outD, p_total: total, p_motivo: motivo })); },
  async registrarDevolucion(_S, id, monto, metodo, nota) { return ok(await supabase.rpc("registrar_devolucion", { p_reserva: id, p_monto: monto, p_metodo: metodo, p_nota: nota })); },
  async borrarSolicitud(_S, id) { ok(await supabase.rpc("borrar_solicitud", { p_id: id })); },
  // Reserva de prueba ya cancelada: se va con sus pagos (dejan de sumar en Ingresos) y se quitan sus comprobantes.
  async borrarPrueba(_S, id) {
    const rutas = ok(await supabase.rpc("borrar_prueba", { p_id: id })) || [];
    if (rutas.length) await supabase.storage.from("comprobantes").remove(rutas).catch(() => {});
  },
  async cambiarIdioma(_S, id, idioma) { ok(await supabase.rpc("cambiar_idioma", { p_reserva: id, p_idioma: idioma })); },
  // Gastos (0038). La foto va a facturas/<id de quien registra>/…; luego el movimiento con su ruta.
  async registrarMovimiento(_S, p, file) {
    const { data: { user } } = await supabase.auth.getUser();
    const f = await shrinkImage(file);
    const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    ok(await supabase.storage.from("facturas").upload(path, f, { contentType: f.type }));
    return ok(await supabase.rpc("registrar_movimiento", { p: { ...p, comprobante_path: path } }));
  },
  async crearCaja(_S, c) { return ok(await supabase.rpc("crear_caja", { p_nombre: c.nombre || "", p_moneda: c.moneda, p_tipo: c.tipo, p_dueno: c.dueno || null, p_metodo: c.metodo || null })); },
  async crearCategoria(_S, nombre, padre) { return ok(await supabase.rpc("crear_categoria", { p_nombre: nombre, p_padre: padre || null })); },
  async verFactura(_S, path) { const { data } = await supabase.storage.from("facturas").createSignedUrl(path, 600); return data?.signedUrl || null; },
  // Inventario (0039).
  // Menú de la estadía (0041)
  async guardarReceta(_S, p) { return ok(await supabase.rpc("guardar_receta", { p })); },
  async guardarReglaMenu(_S, plan, dia, comidas) { ok(await supabase.rpc("guardar_regla_menu", { p_plan: plan, p_dia: dia, p_comidas: comidas })); },
  async ponerPlato(_S, p) { ok(await supabase.rpc("poner_plato", { p })); },
  async enviarMenu(_S, id) { ok(await supabase.rpc("enviar_menu", { p_reserva: id })); },
  async aprobarMenu(_S, id) { ok(await supabase.rpc("aprobar_menu", { p_reserva: id })); },
  // 0046: proveedores y cuentas por pagar. La foto de la factura va a facturas/<id>/… como en Gastos.
  async guardarProveedor(_S, p) { return ok(await supabase.rpc("guardar_proveedor", { p })); },
  async anotarCuenta(_S, p, file) { const foto_path = file ? await subirFactura(file) : null; return ok(await supabase.rpc("anotar_cuenta", { p: { ...p, foto_path } })); },
  async pagarCuenta(_S, p, file) { const comprobante_path = file ? await subirFactura(file) : ""; return ok(await supabase.rpc("pagar_cuenta", { p: { ...p, comprobante_path } })); },
  async anularCuenta(_S, id, motivo) { ok(await supabase.rpc("anular_cuenta", { p_id: id, p_motivo: motivo })); },
  async guardarPresupuesto(_S, cat, monto, mes) { ok(await supabase.rpc("guardar_presupuesto", { p_categoria: cat, p_monto: monto, p_mes: mes })); },
  async marcarEstadia(_S, mov, reserva) { ok(await supabase.rpc("marcar_gasto_estadia", { p_mov: mov, p_reserva: reserva || null })); },
  async marcarDispositivo(_S, p) { ok(await supabase.rpc("marcar_dispositivo", { p })); },
  async guardarSuscripcion(_S, p) { ok(await supabase.rpc("guardar_suscripcion", { p })); },
  async borrarSuscripcion(_S, endpoint) { ok(await supabase.rpc("borrar_suscripcion", { p_endpoint: endpoint })); },
  async guardarPreferenciaAviso(_S, tipo, activo) { ok(await supabase.rpc("guardar_preferencia_aviso", { p_tipo: tipo, p_activo: activo })); },
  async configurarAvisos() { const u = import.meta.env.VITE_SUPABASE_URL; if (u) await supabase.rpc("avisos_configurar_desde_panel", { p_url: `${u.replace(/\/+$/, "")}/functions/v1/enviar-avisos` }); },
  async marcarAvisosVistos() { ok(await supabase.rpc("avisos_marcar_vistos")); },
  async avisoPrueba() { ok(await supabase.rpc("aviso_prueba")); },
  async llaveAvisos() { return ok(await supabase.rpc("avisos_llave_publica")); },
  async guardarPrecioExtra(_S, p) { return ok(await supabase.rpc("guardar_precio_extra", { p })); },
  async anotarExtra(_S, p) { return ok(await supabase.rpc("anotar_extra", { p })); },
  async anularExtra(_S, id, motivo) { ok(await supabase.rpc("anular_extra", { p_id: id, p_motivo: motivo || "" })); },
  async cobrarExtras(_S, id, p) { return ok(await supabase.rpc("cobrar_extras", { p_reserva: id, p })); },
  async guardarColchon(_S, monto) { ok(await supabase.rpc("guardar_colchon", { p_monto: monto })); },
  async quitarPresupuesto(_S, cat, mes) { ok(await supabase.rpc("quitar_presupuesto", { p_categoria: cat, p_mes: mes })); },
  async servirPlato(_S, p) { return ok(await supabase.rpc("servir_plato", { p })); },
  async devolverMenu(_S, id, nota) { ok(await supabase.rpc("devolver_menu", { p_reserva: id, p_nota: nota })); },
  async crearItem(_S, p) { return ok(await supabase.rpc("crear_item", { p })); },
  async editarItem(_S, p) { ok(await supabase.rpc("editar_item", { p })); },
  async contarInventario(_S, area, items) { return ok(await supabase.rpc("contar_inventario", { p: { area, items } })); },
  async registrarInventario(_S, p, file) {
    let foto_path = null;
    if (file) { const { data: { user } } = await supabase.auth.getUser(); const f = await shrinkImage(file); foto_path = `${user.id}/${crypto.randomUUID()}.jpg`;
      ok(await supabase.storage.from("facturas").upload(foto_path, f, { contentType: f.type })); }
    return ok(await supabase.rpc("registrar_inventario", { p: { ...p, foto_path } }));
  },
  // Gasto + lo comprado al inventario, en un solo paso.
  async registrarCompra(_S, p, file) {
    const { data: { user } } = await supabase.auth.getUser();
    const f = await shrinkImage(file);
    const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    ok(await supabase.storage.from("facturas").upload(path, f, { contentType: f.type }));
    return ok(await supabase.rpc("registrar_compra", { p: { ...p, comprobante_path: path } }));
  },
  // Nómina y gastos fijos (0040). La foto va a facturas/<id>/… como en Gastos.
  async guardarPersona(_S, p) { return ok(await supabase.rpc("guardar_persona", { p })); },
  async darPrestamo(_S, p, file) { return ok(await supabase.rpc("dar_prestamo", { p: { ...p, comprobante_path: await subirFactura(file) } })); },
  async pagarNomina(_S, p, file) { return ok(await supabase.rpc("pagar_nomina", { p: { ...p, comprobante_path: await subirFactura(file) } })); },
  async guardarGastoFijo(_S, p) { return ok(await supabase.rpc("guardar_gasto_fijo", { p })); },
  async pagarGastoFijo(_S, p, file) { return ok(await supabase.rpc("pagar_gasto_fijo", { p: { ...p, comprobante_path: await subirFactura(file) } })); },
  async verComprobante(_S, path) { const { data } = await supabase.storage.from("comprobantes").createSignedUrl(path, 600); return data?.signedUrl || null; },
  async fijarTotal(_S, id, total, concept) { ok(await supabase.rpc("fijar_total", { p_reserva: id, p_total: total, p_concepto: concept })); },
  // Correo con el comprobante (función enviar-comprobante en Supabase). Devuelve { ok, to } o { sinCorreo: true }.
  // El acceso a «Mi reserva» por correo (función enviar-acceso, 0020). {ok, to} o {sinCorreo}.
  async enviarAcceso(_S, id) {
    const { data, error } = await supabase.functions.invoke("enviar-acceso", { body: { reserva: id } });
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch { /* sin detalle */ } throw new Error(m); }
    return data;
  },
  async enviarComprobante(_S, id) {
    const { data, error } = await supabase.functions.invoke("enviar-comprobante", { body: { reserva: id } });
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch { /* sin detalle */ } throw new Error(m); }
    return data;
  },
  // Si el teléfono ya existe, usa la ficha de ese huésped en vez de crear otra.
  async crearReserva(S, d) {
    let gid = d.guestId || findGuest(S, d.phone);
    if (!gid) gid = ok(await supabase.from("huespedes").insert({ nombre: d.name, telefono: d.phone }).select("id").single()).id;
    const r = ok(await supabase.from("reservas").insert({ huesped_id: gid, plan: d.plan, personas: d.people, mascota: d.pet, llegada: d.in, salida: d.out, estado: "conversacion", canal: d.channel, notas: d.notes }).select("id").single());
    return r.id;
  },
  async crearHuesped(S, name, phone) {
    const found = findGuest(S, phone); if (found) return found;
    return ok(await supabase.from("huespedes").insert({ nombre: name, telefono: phone || "" }).select("id").single()).id;
  },
  async crearTarea(_S, d) {
    let foto_url = null;
    if (d.file) {
      const path = `${crypto.randomUUID()}.${(d.file.name.split(".").pop() || "jpg").toLowerCase()}`;
      ok(await supabase.storage.from("danos").upload(path, d.file, { contentType: d.file.type }));
      foto_url = path;
    }
    ok(await supabase.from("tareas").insert({ area: d.area, titulo: d.title, reserva_id: d.res || null, para: d.due, dano: !!d.damage, foto_url, asignada_a: d.who || null }));
  },
  async setTarea(_S, id, done) {
    const me = await myId();
    ok(await supabase.from("tareas").update(done ? { hecha: true, en_proceso: false, hecha_por: me, hecha_en: new Date().toISOString() } : { hecha: false, hecha_por: null, hecha_en: null }).eq("id", id));
  },
  // Empezar una tarea: si nadie la tenía, queda a nombre de quien la empieza.
  async enProceso(S, id, on) {
    const t = S.tasks.find(x => x.id === id); const me = await myId();
    ok(await supabase.from("tareas").update(on ? { en_proceso: true, hecha: false, asignada_a: t?.who || me } : { en_proceso: false }).eq("id", id));
  },
  async asignarTarea(_S, id, who) { ok(await supabase.from("tareas").update({ asignada_a: who === "me" ? await myId() : who }).eq("id", id)); },
  async setCompra(_S, id, done) { ok(await supabase.from("compras").update({ hecho: done }).eq("id", id)); },
  async addCompra(_S, text) { ok(await supabase.from("compras").insert({ texto: text })); },
  async guardarCarta(_S, c) {
    const row = { nombre: c.name || "Menú", datos: c.data || {} };
    if (c.id) { ok(await supabase.from("cartas").update(row).eq("id", c.id)); return c.id; }
    return ok(await supabase.from("cartas").insert(row).select("id").single()).id;
  },
  async borrarCarta(_S, id) { ok(await supabase.from("cartas").delete().eq("id", id)); },
  async setMenu(_S, resId, text) { ok(await supabase.from("menus").upsert({ reserva_id: resId, texto: text })); },
  async nextRoom(_S, id) { ok(await supabase.rpc("siguiente_estado_habitacion", { p_id: id })); },
  // 0028: se elige el estado; «Revisada» solo Calidad, Operaciones y Dirección, y si está lista.
  async setRoom(_S, id, estado) { ok(await supabase.rpc("fijar_estado_habitacion", { p_id: id, p_estado: estado })); },
  async setExterior(_S, id, v) { ok(await supabase.from("exteriores").update({ al_dia: v }).eq("id", id)); },
  async addBloqueo(_S, b) { ok(await supabase.from("bloqueos").insert({ desde: b.from, hasta: b.to, motivo: b.reason })); },
  async delBloqueo(_S, id) { ok(await supabase.from("bloqueos").delete().eq("id", id)); },
  async setTarifa(_S, k, v) { ok(await supabase.from("tarifas").upsert({ clave: k, monto: v === "" ? null : Number(v.replace(",", ".")) })); },
  async setPromo(_S, id, on) { ok(await supabase.from("promociones").update({ activa: on }).eq("id", id)); },
  async addPromo(_S, name) { ok(await supabase.from("promociones").insert({ nombre: name, activa: false })); },
  // Ficha del huésped
  async updateHuesped(_S, gid, patch) {
    const col = { name: "nombre", city: "ciudad", phone: "telefono", email: "email", doc: "documento", birthday: "cumple", pet: "mascota", celebra: "celebra", kite: "kite", notes: "notas", allergies: "alergias", likes: "gustos", dislikes: "no_le_gusta" };
    const row = {}; Object.entries(patch).forEach(([k, v]) => { row[col[k]] = k === "birthday" ? (v || null) : v; });
    ok(await supabase.from("huespedes").update(row).eq("id", gid));
  },
  async addAcomp(_S, gid, a) { ok(await supabase.from("acompanantes").insert({ huesped_id: gid, nombre: a.name, relacion: a.rel || "", cumple: a.birthday || null, alergias: a.allergies || "", notas: a.notes || "" })); },
  async delAcomp(_S, id) { ok(await supabase.from("acompanantes").delete().eq("id", id)); },
  async setAuditoria(_S, resId, ambito, nivel, nota) { ok(await supabase.from("auditorias").upsert({ reserva_id: resId, ambito, nivel, nota: nota || "" }, { onConflict: "reserva_id,ambito" })); },
  async guardarFicha(_S, resId, data) { ok(await supabase.rpc("guardar_ficha", { p_reserva: resId, p: data })); },
  async setRoles(_S, uid, roles) { ok(await supabase.from("perfiles").update({ roles }).eq("id", uid)); },
  async setTelefono(_S, uid, tel) { ok(await supabase.from("perfiles").update({ telefono: tel }).eq("id", uid)); },
};

export const api = real;

/* ===================== Web pública ===================== */
// Cuántas solicitudes archivaría «Limpiar solicitudes viejas», sin tocar nada.
let pedidaTasa = false;
const hoyVE = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);   // Venezuela, UTC−4
// Lectura automática de un comprobante (función leer-comprobante, con Claude). Achica la foto, la manda y
// devuelve lo que leyó: { ok, es_comprobante, metodo, moneda, monto, referencia, fecha, seguridad, nota }
// o { error, mensaje }. Nunca lanza: si falla, el panel sigue y la persona escribe los datos a mano.
// Sube una foto o PDF a facturas/<id de quien registra>/… y devuelve la ruta.
async function subirFactura(file) {
  const { data: { user } } = await supabase.auth.getUser();
  const f = await shrinkImage(file);
  const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : "jpg";
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
  ok(await supabase.storage.from("facturas").upload(path, f, { contentType: f.type }));
  return path;
}
export async function leerFotoComprobante(file, clase) {
  const pdf = file?.type === "application/pdf";
  if (!supabase || !(pdf || /^image\//.test(file?.type || ""))) return { error: "no_imagen" };
  if (pdf && file.size > 4.5e6) return { error: "no_leyo", mensaje: "El PDF es muy grande para leerlo" };
  try {
    const f = pdf ? file : await shrinkImage(file, 1100);
    const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(f); });
    const { data, error } = await supabase.functions.invoke("leer-comprobante", { body: { imagen: b64, tipo: pdf ? "application/pdf" : f.type, clase: clase || "pago" } });
    if (error) { let d = {}; try { d = await error.context.json(); } catch { /* sin detalle */ } return { error: d.error || "no_leyo", mensaje: d.mensaje || d.error || "" }; }
    return data || { error: "no_leyo" };
  } catch (e) { return { error: "no_leyo", mensaje: String(e?.message || e) }; }
}
export async function contarSolicitudesViejas(dias) { return ok(await supabase.rpc("limpiar_solicitudes", { p_dias: dias, p_simular: true })); }

export async function crearSolicitud(d) {
  if (!supabase) return null;
  const base = {
    p_nombre: d.name, p_telefono: d.phone || "", p_plan: d.plan, p_personas: d.people, p_mascota: d.pet,
    p_llegada: d.in, p_salida: d.out, p_notas: d.notes || "", p_canal: d.channel || "Web", p_idioma: d.lang || "es"
  };
  // Los bebés que no pagan (0023). Si la base todavía no tiene la 0023 (unos minutos después de
  // publicar, antes de aprobar), se manda sin ellos para que la solicitud nunca se pierda.
  if (d.babies > 0) {
    const r = await supabase.rpc("crear_solicitud", { ...base, p_bebes: d.babies });
    if (!r.error || r.error.code !== "PGRST202") return ok(r);
  }
  return ok(await supabase.rpc("crear_solicitud", base));
}
export async function nochesOcupadas(from, to) {
  if (!supabase) return [];
  const { data } = await supabase.rpc("noches_ocupadas", { p_desde: from, p_hasta: to });
  return data || [];
}

/* ===================== Comprobante (enlace privado, solo lectura) ===================== */
// Portal del huésped (0020): entra con el código CM- y el apellido del titular.
// Devuelve {ok:true, reserva, ficha} o {ok:false, error}.
export async function portalEntrar(codigo, apellido) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("portal_entrar", { p_codigo: codigo, p_apellido: apellido }));
}

// Guarda una parte de la ficha (1 a 5). Devuelve lo mismo que portalEntrar, o {ok:false, error}.
export async function portalGuardarFicha(codigo, apellido, parte, datos) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("portal_guardar_ficha", { p_codigo: codigo, p_apellido: apellido, p_parte: parte, p: datos }));
}

// Antes de guardar un gasto: ¿con este monto la categoría va bien, cerca o se pasa? (0045). Sin cifras para quien no es jefe.
export async function presupuestoAviso(cat, usd, fecha) {
  if (!supabase || !cat) return null;
  const r = await supabase.rpc("presupuesto_aviso", { p_categoria: cat, p_monto_usd: usd, p_fecha: fecha });
  return r.error ? null : r.data;
}

// El huésped elige una comida abierta de su menú (0043). Devuelve lo mismo que portalEntrar, o {ok:false, error}.
export async function portalElegir(codigo, apellido, datos) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("portal_elegir", { p_codigo: codigo, p_apellido: apellido, p: datos }));
}

// Firma la ficha (normas + firma con el dedo). Devuelve lo mismo que portalEntrar, o {ok:false, error}.
export async function portalFirmar(codigo, apellido, datos) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("portal_firmar", { p_codigo: codigo, p_apellido: apellido, p: datos }));
}

// La cotización completa que ve el cliente con el QR de su cotización (0031). Sin sesión.
export async function leerCotizacion(id) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("cotizacion_publica", { p_id: id }));
}

export async function leerComprobante(token) {
  if (!supabase) throw new Error("Sin conexión con la base de datos");
  return ok(await supabase.rpc("leer_comprobante", { p_token: token }));
}
