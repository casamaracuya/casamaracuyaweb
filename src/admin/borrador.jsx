// Borradores automáticos de las hojas largas (Nueva reserva, Registrar pago, Nueva solicitud, Anotar gasto).
// Mientras se escribe, lo escrito se guarda en este teléfono. Si la hoja se cierra, la app se cae o se recarga,
// al volver a abrirla sale «Tienes … sin terminar · Seguir donde ibas / Empezar de nuevo».
// Al guardar de verdad, o al elegir «Salir sin guardar», el borrador se borra. Las fotos no se guardan.
import { useEffect, useRef, useState } from "react";
import { useMC, Icon } from "./ui.jsx";

const SIETE_DIAS = 7 * 864e5;
const leer = k => { try { const x = JSON.parse(localStorage.getItem(k) || "null"); return x && Date.now() - x.at < SIETE_DIAS ? x : null; } catch { return null; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify({ v, at: Date.now() })); } catch { /* sin espacio: no pasa nada */ } };
const borrar = k => { try { localStorage.removeItem(k); } catch { /* nada */ } };
const hace = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "hace un momento" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`; };

// «Salir sin guardar» en el panel avisa con este evento para que la hoja abierta borre su borrador.
export const descartarBorrador = () => window.dispatchEvent(new Event("mc-descartar-borrador"));

/**
 * clave: nombre de la hoja (y la reserva si aplica). datos: lo que hay escrito (sin fotos).
 * restaurar(v): pone de nuevo lo guardado. vacio(v): true si no hay nada que valga guardar.
 * resumen(v): texto corto para el aviso («una reserva de Ana, 3–5 ene»).
 */
export function useBorrador(clave, datos, { restaurar, vacio, resumen, foto }) {
  const { me } = useMC();
  const k = `mc-borrador:${me?.id || "anon"}:${clave}`;
  const [guardado, setGuardado] = useState(() => leer(k));
  const listo = useRef(false);
  const json = JSON.stringify(datos);
  // Guardar mientras se escribe (si no está el aviso de uno anterior esperando respuesta).
  useEffect(() => {
    if (guardado || listo.current) return;
    const t = setTimeout(() => { if (listo.current) return; if (vacio(datos)) borrar(k); else escribir(k, datos); }, 500);
    return () => clearTimeout(t);
  }, [json, guardado]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => { listo.current = true; borrar(k); }; window.addEventListener("mc-descartar-borrador", f); return () => window.removeEventListener("mc-descartar-borrador", f); }, [k]);
  const limpiar = () => { listo.current = true; borrar(k); };
  const aviso = guardado && <div className="borrador" role="status">
    <span className="borrador-ico"><Icon n="clock" c="s" /></span>
    <div className="borrador-t"><b>Tienes {resumen(guardado.v)} sin terminar</b><span>Guardado {hace(guardado.at)}{foto ? ". La foto del comprobante hay que volver a elegirla." : "."}</span></div>
    <div className="borrador-b">
      <button type="button" className="btn small press" onClick={() => { restaurar(guardado.v); setGuardado(null); window.dispatchEvent(new Event("mc-hoja-sucia")); }}>Seguir donde ibas</button>
      <button type="button" className="btn small plain press" onClick={() => { borrar(k); setGuardado(null); }}>Empezar de nuevo</button>
    </div></div>;
  return { aviso, limpiar };
}
