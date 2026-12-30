# Stock de celulares — Diseño

## Objetivo

Reemplazar la planilla de Excel desactualizada que hoy controla el stock de
celulares de la empresa (entregas a choferes y administrativos, líneas de
Claro, IMEIs, actas de entrega) por un módulo del sistema interno. Debe
permitir saber en todo momento qué celulares hay, quién tiene cada uno y con
qué línea, cargando todo desde **una sola pantalla** (sin tipear el mismo
dato en varios lugares), e imprimir el acta de entrega lista para firmar.

Contexto: llegaron 40 celulares nuevos y hay que decidir a quién se les
entrega. En una sesión previa con otra herramienta (Claude Sheets) ya se
depuró la planilla vieja (duplicados de IMEI, choferes que ya no trabajan en
la empresa, líneas cruzadas contra el export de Claro) y se armó una
planilla "Stock de celulares" con hojas Equipos/Personas/Líneas/Movimientos
y un formulario de entregas. Ese trabajo de limpieza es la base de la carga
inicial de este módulo (ver "Carga inicial" más abajo), pero el sistema en
sí se construye de cero en PocketBase + React, no se migra la planilla tal
cual.

## Alcance

**Entra:**
- Alta de equipos (celulares) y de líneas.
- Registrar movimientos: entrega, devolución, reparación (con costo y
  taller), vuelta de reparación, perdido/robado, baja.
- Un único formulario de carga que resuelve persona/equipo/línea por
  búsqueda y no requiere tocar otras pantallas.
- Estado de equipos y líneas calculado por el servidor a partir del último
  movimiento, nunca editado a mano.
- Acta de entrega en una página HTML lista para imprimir.
- Permiso por módulo (`celulares`), igual al resto del sistema.
- Carga inicial de los equipos/líneas ya en uso (import, condicionado a que
  se resuelvan antes los puntos pendientes de la planilla).

**No entra (quedan para después, si hace falta):**
- Integración con la API de Claro (las líneas se cargan y mantienen a
  mano).
- Envío de notificaciones por mail al entregar/recibir un equipo.
- Generación de PDF descargable (se imprime desde el navegador).
- Reportes agregados (ej. gasto en reparaciones por período) más allá de lo
  que ya permite filtrar la tabla de Movimientos.

## Modelo de datos

Tres colecciones nuevas (PocketBase), con el mismo patrón de permisos por
módulo que ya usa el resto del sistema
(`@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "celulares")`
para create/update/delete; list/view con la misma regla).

### `celulares_equipos`

| Campo | Tipo | Notas |
|---|---|---|
| `codigo` | text, único | Ej. `CEL-001`. Se carga a mano al alta; el formulario de alta sugiere el próximo número libre (máximo `CEL-NNN` existente + 1), pero no lo fuerza. |
| `marca_modelo` | text | |
| `imei` | text, único | 15 dígitos, valida dígito verificador (algoritmo Luhn) antes de guardar. |
| `numero_serie` | text, opcional | |
| `condicion` | select: `nuevo` / `usado` | |
| `fecha_alta` | date | |
| `estado` | select: `disponible` / `entregado` / `en_reparacion` / `perdido_robado` / `baja` | **No se edita a mano.** Lo recalcula el servidor al guardar un movimiento (mismo patrón que `choferes.activo` sincronizado desde `fichadas_legajos.estado` en `pb_hooks/fichadas.pb.js`). |

### `celulares_lineas`

| Campo | Tipo | Notas |
|---|---|---|
| `numero` | text, único | Ej. `3564-225272`. |
| `sim` | text, opcional | |
| `abono` | text, opcional | |
| `estado` | select: `en_uso` / `libre` / `alarma` / `suspendida` / `baja` | `en_uso`/`libre` los pone el servidor al asignarse/liberarse en una entrega o devolución. `alarma`/`suspendida`/`baja` se editan a mano desde la pantalla de Líneas (son líneas fijas de oficina/alarma, no atadas a una persona). |

### `celulares_movimientos` (no se borran, se anulan)

| Campo | Tipo | Notas |
|---|---|---|
| `fecha` | date | |
| `tipo` | select: `entrega` / `devolucion` / `reparacion` / `vuelta_reparacion` / `perdido_robado` / `baja` | |
| `equipo` | relation → `celulares_equipos` | |
| `persona` | relation → **`fichadas_legajos`**, opcional | No se usa `choferes`: `fichadas_legajos` ya tiene choferes y administrativos por igual, cada uno con `empresa` (sucursal/área) y `dni` cargados. Opcional porque `reparacion`/`perdido_robado`/`baja` no siempre tienen una persona asociada en el momento. |
| `linea` | relation → `celulares_lineas`, opcional | |
| `equipo_anterior` | relation → `celulares_equipos`, opcional | Para una entrega que retira un equipo viejo de la misma persona. |
| `costo` | number, opcional | Solo tiene sentido en `reparacion`. |
| `taller` | text, opcional | Solo en `reparacion`. |
| `accesorios` | text, opcional | Lista libre (cargador, funda, etc.), igual que en el acta actual. |
| `acta_firmada` | bool | Se tilda después de imprimir y firmar, no al cargar. |
| `observaciones` | text, opcional | |
| `anulado` | bool, default false | Si se anula, el estado de equipo/línea se recalcula como si ese movimiento no existiera. |
| `usuario` | relation → `users` | Quién lo cargó (`@request.auth.id` al crear). |

Permiso adicional necesario: agregar `celulares` a la lista de módulos que
pueden leer `fichadas_legajos` (hoy
`fichadas || reportes || vacaciones || personal || sueldos`), para que el
buscador de personas del formulario funcione sin dar acceso a todo RRHH.

## Reglas de negocio y validación

Todas las reglas viven en el servidor, en una ruta nueva
`pb_hooks/celulares.pb.js` (`POST /api/celulares/movimientos`), **no** en el
formulario ni como `create` directo contra las colecciones. El frontend
nunca decide un estado: manda la intención (tipo + equipo + persona/línea) y
el servidor:

1. Valida según el tipo:
   - `entrega`: el equipo debe estar `disponible`; si la línea elegida no
     está `libre` (o `en_uso` por la misma persona), rechaza.
   - `devolucion`/`perdido_robado`: el equipo debe estar `entregado`.
   - `baja`: el equipo debe estar `disponible`, `entregado` o
     `en_reparacion` (un equipo nuevo defectuoso se puede dar de baja sin
     haber sido entregado nunca).
   - `reparacion`: el equipo debe estar `disponible` o `entregado`.
   - `vuelta_reparacion`: el equipo debe estar `en_reparacion`.
   - IMEI con dígito verificador válido (ya se valida al alta del equipo,
     no en cada movimiento).
2. Crea el registro en `celulares_movimientos`.
3. Recalcula y guarda `estado` en el equipo, y `estado` en la línea (si
   corresponde), a partir de este movimiento.
4. Si hubo `equipo_anterior` marcado como devuelto en la misma operación,
   también actualiza su `estado` a `disponible`.

Anular un movimiento (`anulado = true`) dispara el mismo recálculo de
estado, tomando el movimiento no anulado más reciente como vigente.

## Pantallas

Ruta nueva `/rrhh/celulares` (mismo patrón que `/rrhh/personal`, con
`RequireModule moduleId="celulares"`), con pestañas:

- **Stock**: listado de equipos y de líneas, con su estado actual y quién
  tiene cada uno. Buscador por código/IMEI/línea/persona.
- **Movimientos** (la pantalla principal, "una sola pantalla"): el
  formulario único descripto en la sección anterior, más el historial de
  movimientos (con filtro por persona/equipo/tipo/fecha) y el botón
  "Anular" sobre cada fila.
- **Actas por firmar**: lista de movimientos de tipo `entrega` con
  `acta_firmada = false`, con acceso directo a reimprimir el acta y marcarla
  como firmada.

### Acta de entrega

Página HTML (no PDF), mismo patrón que
`web/src/pages/tarifas/CotizacionImprimirPage.tsx`: estilos `@media print`
y botón que llama a `window.print()`. Se completa sola con los datos del
movimiento de entrega: persona (nombre, legajo, DNI, sucursal), equipo
(código, modelo, IMEI, nuevo/usado), línea, equipo anterior (si lo hay, y si
fue devuelto), accesorios, y el texto fijo de condiciones de uso (el mismo
que ya usa la empresa en el acta actual). Legajo y DNI en blanco para
completar a mano quedan descartados: salen de `fichadas_legajos`, sin
tipeo.

## Carga inicial

Los ~80 equipos y 114 líneas ya depurados en la planilla de Sheets son la
base de la migración de alta inicial (`pb_migrations/`), **no** los archivos
viejos de `docs/superpowers/celulares/`. Antes de correr esa migración hay
que resolver en la planilla (fuera de este sistema):

- 11 equipos sin IMEI, 2 con IMEI duplicado, 1 incompleto.
- Líneas que no coinciden con Claro: Cotizaciones Córdoba, Pioli,
  Bracamonte; Costantino tiene dos líneas asignadas.
- El CUIT de Costantino, mal cargado (no coincide con su DNI).
- Si "Fernandez" en la planilla de choferes y "Fernandez José A." en Claro
  son la misma persona o dos distintas.
- Confirmar si Bracamonte, Arias y Vega (equipo de empresa, fuera del
  listado de choferes vigente) deben entrar como movimientos de entrega
  igual.

Con esos puntos resueltos, el usuario exporta la planilla depurada (Excel o
CSV) y se arma una migración de carga inicial puntual (no reutilizable,
igual que otras migraciones de seed de este repo) que crea los equipos, las
líneas y un movimiento de `entrega` por cada equipo ya asignado, vinculando
`persona` contra `fichadas_legajos` por DNI.

## Fuera de alcance de esta primera versión

- Integración con la API de Claro.
- Notificación por mail.
- PDF descargable (solo impresión vía navegador).
- Reportes agregados de costo de reparaciones por período (el campo
  `costo` queda cargado por movimiento; un reporte agregado se puede sumar
  después sin cambios de modelo).
