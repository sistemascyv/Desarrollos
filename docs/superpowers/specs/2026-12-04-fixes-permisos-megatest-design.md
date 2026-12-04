# Fixes de Permisos (hallazgos del Megatest) — Design Spec

## Contexto

Un audit funcional en profundidad contra staging real (una ronda de subagentes ejercitando la API real con usuarios de prueba descartables, "megatest") encontró 3 bugs de permisos ya diagnosticados con causa raíz y fix exactos. No hay nada que explorar: esta spec documenta los 3 fixes antes de pasar a `writing-plans`.

Todos los fixes son cambios de 1-2 líneas en reglas de colección PocketBase, vía migraciones nuevas. Ninguno toca `pb_hooks/` ni frontend.

## Fix 1 (Critical) — Cotizador no puede leer el Cuadro Tarifario

Las colecciones `cuadro_tarifario` y `cuadro_tarifario_minimos` tienen `listRule`/`viewRule` que exige el módulo `cuadro_tarifario`, pero nunca se actualizó cuando el módulo `cotizador` se separó como módulo propio (`pb_migrations/1789300000_cotizador_modulo_propio.js`, que sí actualizó `cotizaciones`/`cotizacion_items` pero no estas dos). `web/src/pages/tarifas/CotizadorPage.tsx:126-129` lee ambas colecciones directo con el token del usuario — un usuario con *solo* `cotizador` (sin `cuadro_tarifario`) recibe 200 OK + 0 filas en ambas, silenciosamente, y el Cotizador le queda con la tabla de precios vacía.

Ninguna de las dos colecciones tiene campo `sucursal` (son tablas globales — `cuadro_tarifario_minimos` guarda un valor por sucursal como columna, no como fila), así que el fix no necesita ningún filtro adicional.

`listRule`/`viewRule` de ambas colecciones pasan a:
```
@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cuadro_tarifario" || @request.auth.modulos ~ "cotizador")
```

`createRule`/`updateRule`/`deleteRule` no se tocan (siguen como están hoy — `cuadro_tarifario` las tiene con otro criterio y `cuadro_tarifario_minimos` las tiene en `null`, ninguna relacionada con este bug de lectura).

## Fix 2 (Important) — `usuarios.listRule` deja listar los 18 usuarios reales a cualquier autenticado

La colección `usuarios` tiene `viewRule`/`createRule`/`updateRule`/`deleteRule` correctamente acotados a `@request.auth.rol = "admin"`, pero `listRule` no tiene ninguna restricción — cualquier usuario logueado, sin ningún módulo, puede listar nombre+rol+módulos+email de todos.

Confirmado que la única pantalla que lista usuarios es `UsuariosTab.tsx` (`pb.collection('usuarios').getFullList(...)`, línea 36), y vive dentro de `AdminPage`, gateada por `<RequireAdmin>` en `App.tsx:266-268` — ninguna pantalla no-admin depende de listar usuarios. Acotar `listRule` a admin-only no rompe nada existente.

`listRule` pasa a:
```
@request.auth.rol = "admin"
```
(idéntico al `viewRule` actual de la colección).

## Fix 3 (Important) — `reportes_archivo` no separa `panel_cubiertas` de `consumo_combustible`

Esta colección es compartida por dos módulos distintos vía el campo `tipo` (select, valores exactos `"combustible"` | `"cubiertas"`, confirmado en `pb_migrations/1788700000_created_reportes_archivo.js`). El filtro por `tipo` según el módulo del usuario es solo de la UI — la regla de PocketBase deja que un usuario con cualquiera de los dos módulos lea TODOS los reportes de ambos tipos.

Además, la regla actual usa el operador `?=` sobre el campo JSON `modulos`, en vez de `~` — el patrón ya establecido (y con un precedente de bug ya corregido en `control_cheques` por este mismo motivo) en el resto del proyecto. Se aprovecha este fix para unificar al operador `~`.

`listRule`/`viewRule`/`createRule` pasan a:
```
@request.auth.id != "" && (@request.auth.rol = "admin" || (@request.auth.modulos ~ "consumo_combustible" && tipo = "combustible") || (@request.auth.modulos ~ "panel_cubiertas" && tipo = "cubiertas"))
```

Se aplica también a `createRule` (no solo lectura): un usuario de `panel_cubiertas` no debería poder crear un registro `tipo="combustible"` (ni viceversa), aunque hoy la UI no da esa opción — cerrar el mismo criterio en los tres evita que alguien lo haga a mano contra la API.

`updateRule` (ya en `null`) y `deleteRule` (ya admin-only) no se tocan.

## Fuera de alcance

- No se cambia ninguna lógica de negocio, ningún hook, ningún componente de frontend.
- No se revisan otros hallazgos Minor del megatest (quedaron documentados como comportamiento esperado o cosméticos en los reportes de cada módulo, no en esta spec).
- No se audita ningún otro módulo más allá de los 3 ya diagnosticados.

## Testing

Sin tests automatizados de backend en este proyecto (patrón ya establecido) — cada fix se verifica en vivo contra una copia temporal de PocketBase con `migrate up` + sqlite para confirmar que la regla quedó exacta, y además (dado que ya existe un `pocketbase.exe` real funcionando en staging con datos reales desde el megatest de esta misma sesión) con una verificación en vivo contra staging usando usuarios de prueba descartables, igual que se hizo para diagnosticar cada bug: confirmar que el caso que antes fallaba ahora funciona, y que el caso que antes estaba mal expuesto ahora es rechazado.
