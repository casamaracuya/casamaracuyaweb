# Spec: Encuesta al salir — POR APROBAR

## Objetivo
Saber qué piensa cada grupo antes de que se le olvide, arreglar lo que falle y convertir a los contentos en reseñas.

Éxito: Dirección ve «Diciembre: 4,7 / 5 · Comida 4,9 · Limpieza 4,5 · Atención 4,8 · 6 de 7 grupos respondieron» y lee los comentarios. Quien califica alto recibe el enlace para dejar su reseña en Google.

## Cómo funciona
1. **Cuándo.** Al marcar la salida, **Mi reserva** del huésped cambia a «¿Cómo te fue en Casa Maracuyá?». El enlace es el mismo que ya tiene, sin entrar con clave nueva.
2. **Cómo le llega.**
   - El día después de la salida, Recepción tiene la tarea «Enviar encuesta a Ana», con un botón que abre WhatsApp con el mensaje listo y el enlace.
   - Si dejó correo, también se le puede enviar desde ahí.
3. **Qué pregunta** (un minuto):
   - de 1 a 5 estrellas: **la comida, la limpieza, la atención del equipo, la casa** y **en general**;
   - «¿Qué fue lo que más te gustó?» y «¿Qué podríamos mejorar?», opcionales;
   - «¿Nos recomendarías?»: sí o no.
4. **Después de responder.**
   - Si la nota general es 4 o 5: «¡Gracias! ¿Nos ayudas con una reseña en Google?», con el botón al perfil de la casa.
   - Si es 3 o menos: «Gracias por contarnos. Dirección va a leer tu comentario personalmente.»
5. **Dirección.**
   - En **Reportes › Encuestas**: el promedio del mes por tema, cuántos grupos respondieron y los comentarios, cada uno con su estadía.
   - Una nota de 3 o menos aparece en el Hoy de Dirección para que la lea ese día.
   - El promedio también sale en la **rentabilidad** de cada estadía, para ver si lo que más deja es también lo que más gusta.
6. Se responde **una sola vez** por estadía, y hasta 30 días después de la salida.

## Base de datos (migración 0052)
- `encuestas` (reserva_id único, comida, limpieza, atencion, casa, general (1–5), gusto, mejorar, recomienda, creado).
- Funciones:
  - `portal_encuesta(token, p)`: valida el enlace, que la estadía esté finalizada, que no haya respondido y que esté dentro del plazo;
  - `portal_datos` dice si toca encuesta.
- Solo Dirección y Administración leen las respuestas.
- Pruebas:
  - solo después de la salida;
  - una sola vez y dentro del plazo;
  - las notas van de 1 a 5;
  - un enlace de otra reserva no sirve;
  - quién lee las respuestas.

## Límites
- **Siempre:** PR, pruebas y vista previa de la página del huésped en el celular.
- **Nunca:** mostrar los comentarios en la web pública ni pedir datos nuevos al huésped.

## Preguntas abiertas
1. ¿Cuál es el enlace de reseñas de Google de la casa? (Si no lo tienen, el botón queda oculto hasta que lo pongan en Ajustes.)
2. ¿Las preguntas están bien, o agregamos o quitamos alguna (por ejemplo, el menú o la experiencia con la historiadora)?
