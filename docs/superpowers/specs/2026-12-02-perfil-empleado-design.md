# Perfil de Empleado — Design Spec

## Contexto

En Personal → Empleados hoy se ve una tabla compacta por persona (legajo, nombre, área, horario, fecha de alta, categoría, estado) con un único botón "✎" que abre un popup para editar área/horario/categoría/fecha de alta. Los demás datos de una persona están repartidos en otros módulos: historial de categoría/básico (ya visible en ese mismo popup), historial de altas/bajas, vacaciones asignadas (módulo Vacaciones), fichadas crudas (módulo Fichadas) y liquidaciones de sueldo (módulo Sueldos — pero esas **no se guardan en ninguna tabla hoy**, se calculan al vuelo cada vez que se abre la pantalla).

El pedido: al tocar el nombre de una persona en Personal → Empleados, navegar a una página de perfil que junte "todo todo" — historial de vacaciones, historial de liquidaciones, horas extra, últimas fichadas.

## Alcance

Dos piezas:

1. **Historial de liquidaciones** (nuevo, requiere persistencia): las pantallas Sueldos → Liquidación (Administrativos y Choferes) ganan un botón explícito "Guardar liquidación" que confirma el cálculo mostrado y lo guarda en una colección nueva. Sin ese botón, calcular y mirar un mes no guarda nada — permite probar números libremente. Si ya había una liquidación guardada para esa persona y ese período, se pisa (es una corrección, no se versiona).
2. **Página de Perfil de Empleado** (nuevo): ruta `/rrhh/personal/:legajoId`, se abre al tocar el nombre en la tabla de Empleados. Junta en una sola pantalla datos que el sistema ya tiene repartidos en otros módulos — no inventa datos nuevos, salvo el historial de liquidaciones del punto 1.

Fuera de alcance:
- Editar cualquier dato desde el perfil — para eso se sigue usando el popup "✎" que ya existe en Personal → Empleados.
- Versionar liquidaciones guardadas (guardar más de una por persona/período) — pisar es suficiente.
- Horas extra como sección separada — ya forman parte del desglose de cada liquidación guardada (sección 5 de la página de perfil), no se duplica en otro lado.

## Datos: colección nueva `sueldos_liquidaciones`

Una fila = una liquidación confirmada de una persona para un período (mes/año).

| Campo | Tipo | Notas |
|---|---|---|
| `legajo` | relation → `fichadas_legajos` | requerido |
| `tipo` | select: `administrativo` \| `chofer` | requerido — indica qué forma tiene `detalle` |
| `periodo` | text, `"YYYY-MM"` | requerido |
| `bruto` | number | para listar/ordenar sin parsear `detalle` |
| `total_descuentos` | number | idem |
| `neto` | number | idem |
| `detalle` | json | el objeto de resultado completo tal como ya lo calculan hoy `calcularLiquidacionSueldoMensual` (administrativos, tipo `LiquidacionSueldoMensual` en `motor.ts`) o `LiquidacionChoferesSub.tsx` (choferes, tipo `Resultado`, que pasa a exportarse) |
| `calculado_por` | text, opcional | username de quien guardó |

Índice único compuesto `(legajo, periodo)` — el guardado hace upsert: si existe fila para esa combinación, `update`; si no, `create`.

Permisos: mismo criterio ya usado en `sueldos_tarifas_viaje` / `sueldos_basico_historial` (lectura para quien tiene acceso al módulo Sueldos o Personal, escritura para quien tiene acceso a Sueldos).

## Cambios en Sueldos → Liquidación

Ambas sub-pantallas (`LiquidacionAdministrativosSub.tsx`, `LiquidacionChoferesSub.tsx`) ganan, cuando `resultado` está cargado:

- Un botón **"Guardar liquidación"** (o **"Actualizar liquidación guardada"** si ya existe una para esa persona/período — se chequea al calcular).
- Si ya existía una guardada, un hint mostrando cuándo se guardó por última vez (`updated` del registro existente), para no pisarla sin querer.
- Al guardar: upsert en `sueldos_liquidaciones` con `legajo`, `tipo`, `periodo` (= `anioMes`/`mesStr` ya calculado en cada pantalla), `bruto`/`total_descuentos`/`neto` (de `resultado`), `detalle` = `resultado` completo.

## Página de Perfil de Empleado

Nueva: `web/src/pages/personal/PerfilEmpleadoPage.tsx`, ruta `/rrhh/personal/:legajoId` (mismo guard `RequireModule moduleId="personal"` que ya protege `/rrhh/personal`). En `PersonalPage.tsx`, el nombre de cada fila de la tabla de empleados pasa de texto plano a un link/botón que navega a esa ruta.

Secciones, todas de solo lectura (para editar, se sigue usando el popup "✎" de Empleados):

1. **Encabezado** — nombre, N° de legajo, área, estado (Activo/Inactivo), categoría actual, fecha de alta. Botón "Volver" a Personal → Empleados.
2. **Historial de categoría/básico** — de `sueldos_basico_historial` filtrado por legajo: categoría, básico, vigente desde, vigente hasta. Misma tabla que ya se ve en el popup de edición.
3. **Historial de altas/bajas** — de `fichadas_legajo_historial` filtrado por legajo: fecha alta, fecha baja, motivo.
4. **Vacaciones** — de `fichadas_vacaciones` filtrado por legajo, orden descendente por `desde`: año, desde, hasta, comentario, notificado.
5. **Liquidaciones** — de `sueldos_liquidaciones` filtrado por legajo, orden descendente por `periodo`: período, bruto, descuentos, neto, y un botón "Ver detalle" por fila que despliega el desglose completo guardado en `detalle` (mismo diseño de tabla que ya se usa en Sueldos → Liquidación, adaptado para leer de un `detalle` ya calculado en vez de recalcular).
6. **Últimas fichadas** — solo si la persona no es chofer (los choferes no fichan, mismo criterio `legajosDeChofer` ya usado en Fichadas): últimos registros de `fichadas_marcas` filtrados por legajo, orden descendente por fecha, limitados a una cantidad razonable (ej. últimos 60 días), con fecha, hora y reloj/depósito.

Cada sección que no tenga datos todavía muestra un mensaje simple ("Sin vacaciones asignadas todavía.", etc.), mismo patrón que ya usan las tablas de Personal.

## Testing

Sin tests automatizados de frontend (patrón ya establecido en el proyecto) — cada tarea del plan de implementación termina con `cd web && npm run build` limpio + verificación manual paso a paso contra datos reales de staging.
