# Historial de Rendiciones de Chofer — Design Spec

## Contexto

En Liquidación → Planilla Choferes (`PlanillaChoferesPage.tsx`), el usuario elige un chofer y un rango de fechas, ve los tramos de ese período, tilda qué vales de caja entran en esa rendición (eso marca `usado=true` en cada vale, con el rango de fechas guardado en `periodo_desde`/`periodo_hasta`) y exporta un Excel con el detalle.

El problema: **no existe ningún registro de "rendición" como tal**. El Excel exportado es el único rastro permanente de lo que contenía esa rendición — si se pierde, o si después alguien libera un vale y lo usa en otra rendición distinta, no hay forma de reconstruir qué rendición incluyó qué, cuándo, con qué totales. Es el mismo problema que tenía Sueldos → Liquidación antes de agregarle el guardado explícito (ver `docs/superpowers/specs/2026-12-02-perfil-empleado-design.md`), y se resuelve con el mismo patrón ya aprobado ahí.

## Alcance

Una colección nueva `rendiciones_choferes` que guarda una foto completa de cada rendición confirmada, llenada por un botón **"Guardar rendición"** nuevo en `PlanillaChoferesPage.tsx`, y una sección nueva **"Rendiciones guardadas"** en la misma pantalla que lista las rendiciones ya guardadas del chofer elegido, con un detalle completo por fila.

Fuera de alcance:
- Tocar el mecanismo de `usado`/`periodo_desde`/`periodo_hasta` de `vales_caja` — sigue funcionando exactamente igual que hoy. Esta colección nueva es puramente aditiva, un historial *además* de ese mecanismo, no un reemplazo.
- Integrar esto a una futura "página de perfil" del chofer (como la que ya existe para empleados en Personal) — queda como un paso posible más adelante, no parte de este alcance.
- Versionar correcciones — guardar de nuevo el mismo chofer+período pisa la rendición anterior (con aviso), no se guardan ambas versiones.

## Datos: colección nueva `rendiciones_choferes`

Una fila = una rendición confirmada de un chofer para un rango de fechas.

| Campo | Tipo | Notas |
|---|---|---|
| `chofer` | relation → `choferes` | requerido |
| `periodo_desde` | text, `"YYYY-MM-DD"` | requerido |
| `periodo_hasta` | text, `"YYYY-MM-DD"` | requerido |
| `total_a_liquidar` | number | para listar sin parsear `detalle` |
| `detalle` | json | foto completa: lista de tramos incluidos (con todos sus campos, no solo IDs — si un tramo se edita o borra después, la rendición guardada no cambia), lista de vales tildados (número, fecha, importe, observación), y el objeto de totales (`totalVales`, `totalGastos`, `totalKmAlargue`, `totalPermanencia`, `saldo`, `montoAlargue`, `viaticos`, `totalALiquidar`) — mismo contenido que ya calcula `summary` en la pantalla, solo que congelado al momento de guardar |
| `guardado_por` | text, opcional | username de quien guardó |

Sin índice único — a diferencia de `sueldos_liquidaciones`, el guardado "pisa" se resuelve a mano (buscar si ya existe antes de guardar, avisar, y usar `update` en vez de `create` si el usuario confirma), no por una restricción de base de datos.

Permisos: mismo módulo que ya protege esta pantalla (`planilla_choferes`) — lectura y escritura para quien tiene ese módulo o es admin, borrado solo admin.

## Cambios en `PlanillaChoferesPage.tsx`

**Botón "Guardar rendición"**, al lado de "Exportar Excel":

1. Al tocarlo, busca si ya existe una fila en `rendiciones_choferes` para este `chofer`+`periodo_desde`+`periodo_hasta` exactos.
2. Si existe: pide confirmación con el mismo patrón `useConfirm()` que ya usa esta pantalla (ej. para "Cerrar mes") — algo como *"Ya hay una rendición guardada para este chofer en este período (guardada el `<fecha>` por `<usuario>`, total `<monto>`). ¿Reemplazarla con esta nueva versión?"*. Si cancela, no se guarda nada.
3. Si no existe, o si confirmó el reemplazo: guarda (`create` o `update` según corresponda) con `chofer`, `periodo_desde`=`desde`, `periodo_hasta`=`hasta`, `total_a_liquidar`=`summary.totalALiquidar`, `guardado_por`=usuario actual, y `detalle` = `{ choferNombre, tramos, vales: valesUsados.map(...), summary, generadoPor }` (mismos datos que ya arma `exportExcel()` para el Excel, reusados tal cual).
4. Toast de confirmación al guardar.

**Sección nueva "Rendiciones guardadas"**, debajo de la tabla de tramos: lista todas las rendiciones de `rendiciones_choferes` filtradas por el `choferId` elegido arriba, ordenadas por `periodo_desde` descendente — período, total a liquidar, guardado por/cuándo, y un botón "Ver detalle" por fila.

**Modal de detalle** (al tocar "Ver detalle"): mismo contenido que las 3 hojas del Excel, condensado — bloque de totales (igual al resumen), tabla de tramos incluidos, tabla de vales incluidos. Datos leídos directo de `detalle` (sin recalcular nada).

Si no hay ninguna rendición guardada para el chofer elegido, un mensaje simple ("Sin rendiciones guardadas todavía.").

## Testing

Sin tests automatizados de frontend (patrón ya establecido) — cada tarea del plan de implementación termina con `cd web && npm run build` limpio + verificación manual paso a paso contra datos reales de staging.
