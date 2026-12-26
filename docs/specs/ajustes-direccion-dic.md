# Ajustes pedidos por Dirección (diciembre 2026)

1. **Tarifas.** En temporada alta no hay midweek: todas las noches van a precio weekend (la tarifa full). Se quitó el campo aparte «Temporada alta» (`rateKeyIn` siempre usa `plan-finde` en alta).
2. **Alergias en la ficha.** La parte 4 de la ficha pregunta, de forma obligatoria: «¿Alguien del grupo tiene alguna alergia alimentaria o restricción especial?». Si la respuesta es «Sí», hay que decir a qué y de quién.
3. **Clientes que vuelven** (migración 0044 `ficha_de_antes`).
   - Al entrar a «Mi reserva» de una estadía nueva, la ficha llega llena con lo de su última estadía firmada: acompañantes, contacto de emergencia, vehículos, bebidas, requerimientos y mascota (solo si trae mascota esta vez).
   - Se copia una sola vez y solo si la ficha está sin empezar. Nada se firma solo.
   - En Huéspedes, el buscador encuentra también por teléfono y por correo.
4. **Correo después.** En el comprobante, si el huésped no tiene correo, «Enviar por correo» abre un campo para escribirlo; queda guardado en su ficha y el comprobante sale enseguida.
5. **Prueba de la parte 3 del menú.** Ya no choca con reservas reales (usa 2099 y una estadía finalizada para el plazo).
