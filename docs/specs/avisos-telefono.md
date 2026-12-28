# Spec: Avisos al teléfono del equipo (panel como app + notificaciones)

## Objetivo
Que a cada persona del equipo le llegue al teléfono un aviso cuando pase algo que le toca,
aunque el panel esté cerrado. Gratis, sin tiendas de apps, con el mismo usuario y los mismos roles.

- El panel se instala desde el navegador («Agregar a pantalla de inicio») y abre como app.
- La primera vez, el panel ofrece «Activar avisos en este teléfono». Cada persona puede tener varios
  teléfonos o computadoras activados.
- En su perfil, cada persona ve qué avisos le llegan por su rol y puede apagar los que no quiera.
- Al tocar un aviso se abre el panel justo en lo que avisa (la reserva, la tarea, el cobro).

### Invitación a instalar (solo panel, solo equipo)
- La invitación aparece en el panel (/admin) a quien inició sesión, **en el teléfono**. La web pública
  para huéspedes no muestra nada de esto.
- Android (Chrome): tarjeta «Instala el panel en tu teléfono» con botón **Instalar**, que abre el
  instalador del teléfono (evento `beforeinstallprompt`).
- iPhone (Safari): la misma tarjeta con los 2 pasos ilustrados: Compartir → «Agregar a pantalla de inicio».
- **Detectar que ya está instalada:** cuando la persona abre el panel desde el ícono (modo app),
  el panel lo anota en la base de datos (`avisos_dispositivos`: persona, tipo de teléfono, instalada,
  avisos activados, última vez visto). Desde ese momento, si esa persona entra por el navegador,
  **no se le vuelve a invitar**: puede seguir usando la web normal.
- Si cierra la tarjeta sin instalar, no vuelve a salir en 7 días en ese teléfono.
- En computadora no se invita (los avisos en computadora se pueden activar desde el perfil si se quiere).
- Dirección y Administración ven en **Equipo** quién tiene el panel instalado y con avisos activos
  (y quién no), para recordárselo a quien falte.

### Avisos (versión 1) y a quién llegan
| Aviso | Llega a |
|---|---|
| Nueva solicitud de reserva | Recepción, Dirección |
| Pago que espera aprobación | Dirección, Administración |
| Pago registrado / reserva confirmada | Dirección, Recepción |
| El huésped firmó la ficha | Recepción, Cocina |
| El huésped eligió su menú | Cocina |
| Menú enviado por Cocina para aprobar | Dirección |
| Dirección aprobó o devolvió el menú | Cocina |
| Tarea asignada | La persona asignada (o su rol si no hay persona) |
| Daño reportado | Mantenimiento, Operaciones, Dirección |
| Resumen del día, 7:00 am (Caracas): quién llega, quién sale, tareas de hoy | Todo el equipo que tenga algo ese día |
| Extras por cobrar el día de salida | Recepción |
| Factura por pagar que vence hoy o mañana | Dirección, Administración |

Quien hace la acción no recibe su propio aviso. Los avisos nunca llevan datos sensibles: solo el
nombre del huésped y el motivo, sin teléfonos, montos de documentos ni números de cuenta.

## Cómo funciona (técnica)
- **App instalable:** `site.webmanifest` del panel con `display: standalone` y `start_url: /admin`,
  más un service worker (`public/sw-avisos.js`) que solo recibe avisos y abre el enlace al tocarlos.
  No cachea páginas (para no servir versiones viejas del panel).
- **Web Push estándar (VAPID):** la llave pública va en el código; la llave privada solo en los
  secretos de Supabase (`VAPID_PRIVATE_KEY`), la carga Daniel. Nunca va al repositorio ni al chat.
- **Base de datos (migración 0052):**
  - `avisos_suscripciones(id, perfil_id, endpoint único, p256dh, auth, dispositivo, creado, ultimo_ok)`:
    cada persona solo ve y borra las suyas.
  - `avisos_dispositivos(id, perfil_id, equipo, plataforma ios|android|otro, instalada, avisos, visto)`:
    lo anota el panel con `marcar_dispositivo(p)`; cada persona ve los suyos, Dirección y
    Administración ven todos (para la lista en Equipo).
  - `avisos_preferencias(perfil_id, tipo, activo)`: lo que cada uno apagó.
  - `avisos_cola(id, tipo, para_roles[], para_perfil, excluir_perfil, titulo, cuerpo, url, creado, enviado, intentos)`:
    la llenan triggers en reservas, pagos, aprobaciones, fichas, menús, tareas y cuentas por pagar.
    Nadie del equipo la lee ni la escribe directo.
  - Funciones: `guardar_suscripcion(p)`, `borrar_suscripcion(endpoint)`, `guardar_preferencia_aviso(tipo, activo)`.
  - pg_cron: cada minuto llama a la función `enviar-avisos`; a las 7:00 am Caracas encola el resumen del día.
- **Función `enviar-avisos` (Supabase Edge Function):** toma lo pendiente de la cola, busca las
  suscripciones de los destinatarios (por rol y preferencias), envía y marca enviado. Si un teléfono
  responde que ya no existe (404/410), borra esa suscripción. Reintenta hasta 3 veces.
  La llama pg_cron con una clave interna guardada en Vault; no se puede llamar desde afuera sin ella.

## Comandos
- Build: `VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build`
- Pruebas de base de datos: `scripts/supabase-aplicar.sh` (nueva suite `avisos:0052`).
- Vista previa: Playwright con mocks (`/tmp/claude-0/`).

## Estructura
- `supabase/migrations/0052_avisos.sql`, `supabase/tests/avisos.sql`
- `supabase/functions/enviar-avisos/index.ts`
- `public/sw-avisos.js`, `public/site.webmanifest` (o un manifest propio del panel)
- `src/admin/avisos.jsx` (activar avisos, preferencias en el perfil), `src/lib/api.js`

## Pruebas
- SQL: cada trigger encola el aviso correcto con los roles correctos; quien hace la acción queda
  excluido; nadie del equipo puede leer la cola ni suscripciones ajenas; el resumen de las 7 solo
  incluye a quien tiene algo ese día; las preferencias apagadas se respetan.
- Función: con suscripciones de prueba, verifica a quién envía y que borra las vencidas (sin llamar a internet).
- Panel: vista previa del botón «Activar avisos» y de la sección de preferencias en el perfil.
- Prueba real final: Daniel activa los avisos en su teléfono y le llega un aviso de prueba
  («Enviarme un aviso de prueba» en su perfil).

## Límites
- Siempre: PR aparte; pruebas antes de entregar; respaldo con format-patch.
- Preguntar antes: agregar avisos para huéspedes (eso iría por WhatsApp, otro cambio).
- Nunca: llave privada o claves en el repo o en el chat; datos sensibles en el texto del aviso.

## Lo que tiene que hacer Daniel (una sola vez)
1. Generar las llaves VAPID (le dejo un comando o una página para hacerlo en su PC) y guardar la
   privada en Supabase › Edge Functions › Secrets.
2. Activar la extensión `pg_net` en Supabase (Database › Extensions), si no está.
3. Nada más: la función `enviar-avisos` la publica el flujo de siempre (con `supabase/config.toml` para que la llame la base), y la dirección de la función la guarda el panel al abrirlo Dirección o Administración.
4. En cada teléfono del equipo: abrir el panel, «Agregar a pantalla de inicio», abrirlo desde el
   ícono y tocar «Activar avisos».

## Criterios de éxito
- En Android (Chrome) y en iPhone con iOS 16.4+ (panel agregado a la pantalla de inicio), al crear
  una solicitud de prueba le llega el aviso a Recepción en menos de 2 minutos, con el panel cerrado.
- Tocar el aviso abre la reserva correcta.
- Apagar un tipo de aviso en el perfil hace que deje de llegar.
- Todas las pruebas SQL pasan y las suites existentes siguen en verde.

## Preguntas abiertas
- Ninguna bloqueante. Si más adelante quieren más avisos, se agregan como filas nuevas.
