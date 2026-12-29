# Datos nocturnos propios de Posición de Flota + pantalla de Reportes

## Contexto

Hoy, todo el módulo de Posición de Flota (Mapa en vivo, Recorrido histórico, Km real) depende de pegarle en vivo a las APIs de Pressa y Megatrans/RedGPS cada vez que se necesita un dato: el Mapa en vivo consulta cada 60 segundos (con un cacheo de 30 segundos en `pressa_cache`), y Recorrido histórico pide el trazado en vivo cada vez que alguien lo consulta, incluso para días viejos.

El usuario pidió explorar una llamada nocturna (3-4 AM) que traiga los datos de todas las unidades y los guardemos nosotros, para:
1. Dejar de depender de pegarle a la API en vivo para consultar historia vieja (Recorrido histórico responde al instante).
2. Tener datos propios que sigan existiendo aunque el proveedor deje de guardarlos (Megatrans, por ejemplo, tiene un límite de 15 días por consulta de `history/get`).
3. Poder armar un reporte profesional por unidad (km, horas de uso, paradas, velocidades) que hoy no existe.

El Mapa en vivo (polling cada 60s) **no se toca** — sigue en vivo como está.

## Arquitectura general

- Un job nocturno nuevo (`cronAdd` de PocketBase) corre todos los días a las **4:00 AM hora Argentina**. Procesa el día de ayer completo (00:00 a 23:59 hora Argentina), por proveedor (Pressa, Megatrans), en bloques independientes — si uno falla esa noche, el otro se procesa igual (mismo criterio ya usado en `/monitor` y `/api/flota/km-real`).
- Un segundo cron a las **6:00 AM** reintenta, una sola vez, solo las unidades que no quedaron procesadas a las 4 AM (sin reintentar una tercera vez si vuelve a fallar).
- Dos colecciones nuevas en PocketBase: `flota_trazado_diario` (crudo, se purga a los 3 meses) y `flota_resumen_diario` (agregado, no se purga nunca).
- Una pestaña nueva **"Reportes"** en Posición de Flota, que lee `flota_resumen_diario` directo (sin pasar por ningún endpoint nuevo, mismo patrón que ya usa Cuadro Tarifario: una colección con su propia regla de acceso).
- Recorrido histórico pasa a leer `flota_trazado_diario` para los días ya guardados, y solo le pega en vivo al proveedor para el día de hoy o algún día puntual que falte.

La identidad de cada unidad en las dos colecciones nuevas es el **`alias`** (ej. "T136"), que ya es el identificador consistente entre Pressa, Megatrans y la UI — no hace falta ninguna relación nueva con la colección `vehiculos` (hoy esa colección no se cruza en ningún lado con los datos en vivo de los proveedores).

## Colecciones nuevas

### `flota_resumen_diario` (agregado — no se borra nunca)

Una fila por unidad + día. Es el dato que tiene que alcanzar por sí solo para armar reportes, incluso después de que se borre el crudo:

| Campo | Tipo | Descripción |
|---|---|---|
| `alias` | text | Unidad (ej. "T136") |
| `proveedor` | text | `pressa` / `megatrans` |
| `fecha` | text | Día, formato `YYYY-MM-DD` |
| `km` | number | Km recorridos ese día (vía odómetro — mismo método que usa hoy `/api/flota/km-real`) |
| `horas_uso` | number | Horas totales con velocidad > 0 |
| `hora_inicio_actividad` | text | Hora del primer punto con velocidad > 0 (`HH:mm`, o vacío si no hubo actividad) |
| `hora_fin_actividad` | text | Hora del último punto con velocidad > 0 |
| `paradas_cantidad` | number | Cantidad de paradas de 15+ minutos (mismo criterio que `detectarParadas` de Recorrido histórico) |
| `paradas_duracion_minutos` | number | Minutos totales detenido, sumando esas paradas |
| `velocidad_maxima` | number | Pico de velocidad del día (km/h) |
| `minutos_exceso_velocidad` | number | Minutos totales con velocidad > 100 km/h (umbral fijo por ahora) |
| `puntos_recibidos` | number | Cantidad de puntos GPS recibidos ese día (indicador de calidad de datos — un número muy bajo sugiere una falla de GPS/conectividad, no necesariamente que la unidad no se movió) |

Índice único por (`alias`, `fecha`) para evitar duplicados si el job nocturno y el de las 6 AM llegaran a pisarse.

Si una unidad no tuvo ningún punto GPS ese día (sin actividad), igual se guarda una fila con todo en cero — así "sin actividad" se distingue de "no se pudo procesar" (fila ausente), que es justamente lo que usa el cron de las 6 AM para decidir qué reintentar.

### `flota_trazado_diario` (crudo — se purga a los 3 meses)

Una fila por unidad + día:

| Campo | Tipo | Descripción |
|---|---|---|
| `alias` | text | Unidad |
| `proveedor` | text | `pressa` / `megatrans` |
| `fecha` | text | Día, formato `YYYY-MM-DD` |
| `puntos` | json | Array completo de puntos del día: `{lat, lng, velocidad, timestamp, domicilio?}` (mismo shape que ya devuelven las rutas de historico hoy) |

Índice único por (`alias`, `fecha`). Un día de una unidad activa de Megatrans (~1284 puntos) pesa unos pocos cientos de KB en JSON — bien lejos del límite de 2MB por campo que ya usa `pressa_cache`.

## Job nocturno

**4:00 AM hora Argentina** (`cronAdd`, cron expression a confirmar contra la zona horaria real del servidor al implementar — si el servidor corre en UTC, sería `"0 7 * * *"` para pegarle a las 4 AM Argentina; hay que verificarlo, no asumirlo).

Por cada proveedor, en bloques `try/catch` independientes:

1. **Km de toda la flota del proveedor**: 2 llamadas bulk de odómetro (inicio/fin del día de ayer) — igual que hace `/api/flota/km-real` hoy, una sola vez para todas las unidades del proveedor, no por unidad.
2. **Por cada unidad activa del proveedor** (de la colección `vehiculos`, `activo = true`; se considera Megatrans si `codigo_megatrans` no está vacío, Pressa en caso contrario — mismo criterio ya usado para separar proveedores en `km_real.pb.js`; el `alias` a usar en las colecciones nuevas es `vehiculos.codigo`):
   - Pide el trazado crudo del día de ayer completo (mismo método que ya usan `/api/flota/pressa/historico` y `/api/flota/megatrans/historico`).
   - Si falla esa unidad puntual: se loguea (`console.log` o similar) y se sigue con la siguiente — no aborta el resto del proveedor.
   - Si trae puntos: guarda la fila en `flota_trazado_diario`; calcula los agregados (horas de uso, inicio/fin de actividad, paradas, velocidad máxima, minutos de exceso, puntos recibidos) y guarda la fila en `flota_resumen_diario`, cruzando el km ya obtenido en el paso 1.
   - Si no trae ningún punto (sin actividad ese día): guarda igual una fila de resumen en cero.
   - Megatrans en particular: el trazado se pide de a una unidad por vez (hasta 84 llamadas a `history/get`); se procesa secuencial con una pequeña pausa entre llamadas (no hay apuro a las 4 AM, aunque tarde 30-40 minutos).
3. **Purga**: al final (una sola vez, no por proveedor), borra de `flota_trazado_diario` las filas con `fecha` de hace más de 3 meses.

**6:00 AM hora Argentina**: segundo `cronAdd`. Para el día de ayer, busca qué unidades activas (de cualquier proveedor) **no tienen fila** en `flota_resumen_diario` todavía, y repite para esas nomás el mismo proceso de los pasos 1-2 de arriba (incluyendo las 2 llamadas de odómetro del proveedor correspondiente, aunque sea para una sola unidad). Si vuelve a fallar, queda como hueco real para ese día — no hay un tercer intento.

El algoritmo de detección de paradas, cálculo de horas de uso, velocidad máxima y minutos de exceso se porta al backend (duplicado dentro del archivo de hooks, ya que la convención del proyecto es que cada callback de `routerAdd`/`cronAdd` sea autocontenido, sin funciones compartidas arriba del archivo) a partir del mismo algoritmo ya implementado en `RecorridoTab.tsx` (`detectarParadas`, incluyendo el corte de corridas por huecos de datos >2h o >500m).

## Pantalla "Reportes"

Cuarta pestaña en Posición de Flota, junto a Mapa en vivo / Recorrido histórico / Km real.

- **Selector de unidad** (igual que en Recorrido histórico).
- **Agrupar por: Día / Semana / Mes** (3 botones tipo toggle).
- **Rango de fechas** (desde/hasta).
- **5 tarjetas KPI** con el total del período elegido: Km totales, Horas de uso, Paradas, Velocidad máxima, Minutos excedido.
- **Tabla de detalle**, una fila por período (día/semana/mes según el agrupado elegido): Período, Km, Horas de uso, Paradas, Minutos parado, Velocidad máxima, Minutos excedido. La fila se resalta si hubo exceso de velocidad ese período.

Todo sale de `flota_resumen_diario` leído directo desde el frontend vía PocketBase SDK (`pb.collection('flota_resumen_diario').getFullList(...)`), con una regla de acceso (`listRule`/`viewRule`) que exige el módulo `flota_posicion`, mismo patrón que ya usa `cuadro_tarifario`. El agrupado por semana/mes se hace en el frontend a partir de las filas diarias: Km / Horas de uso / Paradas / Minutos parado / Minutos excedido se **suman** entre los días de ese período, y Velocidad máxima se queda con el **pico** más alto de esos días.

Sin gráficos en esta primera versión (se descartó a favor de tarjetas KPI + tabla, más simple y igual de claro).

## Recorrido histórico lee de lo guardado

Cambio en `/api/flota/pressa/historico/:vid/:desde/:hasta` y `/api/flota/megatrans/historico/:idgps/:desde/:hasta`: reciben un parámetro adicional `alias` (el frontend ya lo tiene disponible de la unidad seleccionada).

Por cada día dentro del rango pedido:
- Si existe una fila en `flota_trazado_diario` para ese `alias` + día, se usan esos puntos guardados.
- Si no existe (típicamente el día de hoy, o algún hueco puntual), se pide ese tramo en vivo al proveedor, igual que hoy.

Los puntos de todos los días (guardados + en vivo) se combinan en un solo array, igual que ya se hace hoy entre "tramos" de varios días. El resto del flujo (paradas, resumen, visualización) no cambia.

## Retención

- `flota_trazado_diario`: se purga automáticamente a los **3 meses** (parte del job nocturno de las 4 AM).
- `flota_resumen_diario`: no se purga nunca.

## Fuera de alcance

- Gráficos en la pantalla de Reportes.
- Umbral de velocidad configurable por unidad/ruta (queda fijo en 100 km/h).
- Exportar el reporte a Excel/PDF.
- Tocar Mapa en vivo o la mecánica de "Km real" tal como existe hoy (solo se reutiliza su lógica de odómetro, no se modifica esa pantalla).

## Verificación manual

No hay tests automatizados para pb_hooks en este proyecto (JSVM de PocketBase, sin test runner) — la verificación es manual en staging:

1. Confirmar que el cron de las 4 AM corrió (revisar logs del servidor, o ejecutar el job manualmente contra staging) y que aparecieron filas nuevas en `flota_trazado_diario` y `flota_resumen_diario` para el día anterior, para unidades de los dos proveedores.
2. Apagar/simular la falla de una unidad puntual (o esperar una falla real) y confirmar que a las 6 AM esa unidad queda con su fila de resumen completada, sin que el resto se haya vuelto a procesar.
3. Abrir la pestaña Reportes, elegir una unidad con datos ya guardados, cambiar entre Día/Semana/Mes y confirmar que los números y el agrupado tienen sentido.
4. Abrir Recorrido histórico para un rango que incluya días ya guardados + el día de hoy, y confirmar que responde rápido para los días guardados y que el trazado combinado (guardado + en vivo) se ve continuo en el mapa, sin cortes.
5. Pasados los 3 meses (o simulando una fecha vieja a mano en la base de test), confirmar que `flota_trazado_diario` se purga pero `flota_resumen_diario` sigue intacto.
