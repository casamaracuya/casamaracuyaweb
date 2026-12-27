# Mapa de módulos: administración de Casa Maracuyá — POR APROBAR

Objetivo: que Dirección sepa en todo momento cuánto gana, cuánto va a tener, si va dentro del presupuesto, qué debe y qué le deben, y cuánto deja cada estadía. Todo sin depender de nadie, y con el panel listo para formalizarse ante el SENIAT.

| Módulo | Qué resuelve | Depende de |
|---|---|---|
| `presupuesto` | Presupuesto mensual por categoría de gasto; avisos al llegar al 80 % y al pasarse | gastos (existe) |
| `flujo-caja` | Cuánto dinero habrá en 30, 60 y 90 días: saldos de hoy + cobros pendientes − nómina − gastos fijos − cuentas por pagar | presupuesto, cuentas-por-pagar |
| `cuentas-por-pagar` | Proveedores (ficha, RIF, contacto, qué venden) y sus facturas por pagar con vencimiento; pagarlas genera el gasto con su factura | gastos (existe) |
| `rentabilidad` | Cuánto dejó cada estadía: lo cobrado − lo que costó (inventario servido, compras ligadas, gastos ligados) | inventario y menú (existen) |
| `listo-fiscal` | RIF de clientes y proveedores, base imponible e IVA separados, y libros de compras y ventas en formato SENIAT (Excel) para el día que se formalicen | cuentas-por-pagar |

**Orden:** presupuesto → cuentas-por-pagar → flujo-caja → rentabilidad → listo-fiscal.

Cada módulo lleva su propia especificación, su migración con pruebas y su propio PR.

**Fuera, por ahora:**
- Personal completo (vacaciones, aguinaldos, prestaciones): necesita asesoría por la ley laboral.
- Activos y depreciación: útil, pero menos urgente.
- Emitir facturas fiscales: lo hace una imprenta digital autorizada o el SENIAT; el panel solo se conectaría el día que se formalicen.
