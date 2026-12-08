import qrcode from "qrcode-generator";

// Lo que comparten la cotización en PDF (panel) y su página en la web (/cotizacion?c=<id>).
export const SITE_URL = "https://casa-maracuya.com";
export const NORMAS_URL = `${SITE_URL}/normas`;
export const cotizacionUrl = id => `${SITE_URL}/cotizacion?c=${id}`;

// Las 4 notas que pidió Dirección para la cotización. `codigo`: el COT- de la cotización, si ya tiene.
export const NOTAS_CORTAS = [
  ["Para reservar", "Para que tu reserva quede confirmada te pedimos un abono del 70 % lo antes posible. Las fechas no se apartan sin pago: tiene prioridad quien realice el abono primero."],
  ["Horarios", "Check-in a partir de las 3:00 PM y check-out hasta las 11:00 AM."],
  ["Cambios de fecha", "Puedes cambiar tu fecha avisando con al menos 2 semanas de anticipación, hasta un máximo de 2 veces y sujeto a disponibilidad. Fuera de estas condiciones la reserva se pierde y el abono no es reembolsable."],
  ["Métodos de pago", "Efectivo en dólares, Zelle o USDT (Binance). Te enviamos los datos por WhatsApp."]
];

// Código QR como imagen SVG (data:), con el color de la tinta de los documentos.
export function qrDataUri(text, color = "#2E2E24") {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * 8}" height="${n * 8}" shape-rendering="crispEdges"><path fill="${color}" d="${d}"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}
