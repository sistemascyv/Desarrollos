# Historial de Uso de Vales de Caja — Design Spec

## Contexto

En Tesorería → Vale de Caja, un vale se puede marcar como "usado" (al tildarlo en Liquidación → Planilla Choferes, o desde cualquier otra pantalla que llame a `/api/vales-caja/:id/usar`) y "liberar" después (botón "Liberar" en Vale de Caja, o `/api/vales-caja/:id/liberar`). Ambas rutas (`pb_hooks/vales_caja.pb.js`) pisan los campos `usado`/`periodo_desde`/`periodo_hasta` del mismo registro cada vez.

El problema: si un vale se usó para un período, se liberó, y se volvió a usar para otro período distinto, no queda ningún rastro de ese recorrido — ni quién hizo cada paso, ni cuándo, ni para qué rango. Ni siquiera `rendiciones_choferes` (recién implementado) lo resuelve: esa colección guarda qué vales incluyó cada rendición guardada, pero no al revés — un vale no tiene ninguna lista de las rendiciones en las que apareció a lo largo del tiempo.

## Alcance

Una colección nueva `vales_caja_historial` que guarda una fila por cada evento de "usar" o "liberar" sobre un vale (nunca se edita un registro para esto, se agrega uno nuevo), escrita automáticamente por las rutas que ya existen — sin botón de guardado nuevo, porque el evento a registrar ya tiene un gatillo natural (tildar el vale, o tocar "Liberar"). Una sección nueva en Vale de Caja permite consultar ese historial por vale.

Fuera de alcance:
- Registrar la creación o la eliminación de un vale — la tabla de Vale de Caja ya muestra la fecha de alta, y el borrado es poco frecuente y solo de admin.
- Tocar la lógica de negocio de `usar`/`liberar` en sí (qué campos se pisan en `vales_caja`, quién tiene permiso) — sigue exactamente igual que hoy. Esta colección es puramente aditiva.
- Cualquier cambio en `rendiciones_choferes` o en cómo esa colección guarda sus propios vales incluidos — no se cruzan ambos historiales en esta vuelta.

## Datos: colección nueva `vales_caja_historial`

Una fila = un evento de uso o liberación de un vale.

| Campo | Tipo | Notas |
|---|---|---|
| `vale` | relation → `vales_caja` | requerido |
| `accion` | select: `usar` \| `liberar` | requerido |
| `periodo_desde` | text, `"YYYY-MM-DD"`, opcional | solo se completa cuando `accion = "usar"` |
| `periodo_hasta` | text, `"YYYY-MM-DD"`, opcional | idem |
| `usuario` | text, opcional | nombre o username de quien hizo la acción |

La fecha/hora del evento es el `created` que PocketBase ya pone en cada registro — no hace falta un campo propio.

Permisos: lectura para quien ya puede ver vales (mismo criterio que `vales_caja` hoy: módulo `vale_caja` o `planilla_choferes`, o admin). Escritura cerrada por API (`createRule`/`updateRule`/`deleteRule` = `null`) — solo las rutas del servidor (que usan `$app.dao()`, no pasan por las reglas de colección) escriben filas; nadie puede crear, editar ni borrar una fila de historial a mano vía la API.

## Cambios en `pb_hooks/vales_caja.pb.js`

En `/api/vales-caja/:id/usar`, inmediatamente después de `dao.saveRecord(record)`: crear una fila en `vales_caja_historial` con `vale = id`, `accion = "usar"`, `periodo_desde = body.desde || ""`, `periodo_hasta = body.hasta || ""`, `usuario = auth.get("nombre") || auth.get("username") || auth.id` (mismo criterio exacto que `creado_por` en el hook de creación de vales, línea 26 de este mismo archivo).

En `/api/vales-caja/:id/liberar`, inmediatamente después de `dao.saveRecord(record)`: crear una fila en `vales_caja_historial` con `vale = id`, `accion = "liberar"`, `periodo_desde`/`periodo_hasta` vacíos, `usuario = auth.get("nombre") || auth.get("username") || auth.id`.

Si guardar la fila de historial fallara por algún motivo, no debe impedir que la acción principal (usar/liberar el vale) ya completada quede guardada — el historial es un registro secundario, no debe poder bloquear la operación de la que depende Planilla Choferes.

## Cambios en `ValeCajaPage.tsx`

En la tabla de "Historial" que ya existe (la lista de vales), al lado de los botones "Reimprimir"/"Liberar"/"Eliminar" de cada fila: un botón nuevo **"Ver historial"**.

Al tocarlo, abre un modal con la lista de eventos de `vales_caja_historial` para ese vale, ordenados por fecha descendente: acción ("Usado" / "Liberado"), fecha y hora, quién lo hizo, y — solo para "Usado" — el rango de fechas asignado. Si el vale no tiene ningún evento todavía: "Sin uso registrado todavía."

## Testing

Sin tests automatizados de frontend (patrón ya establecido) — cada tarea del plan de implementación termina con `cd web && npm run build` limpio + verificación manual paso a paso contra datos reales de staging.
