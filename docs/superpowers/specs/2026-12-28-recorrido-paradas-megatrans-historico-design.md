# Paradas en Recorrido histórico + trazado histórico de Megatrans — Diseño

## Contexto

`Recorrido histórico` (pestaña dentro de Posición de Flota, `web/src/pages/flota/satelital/RecorridoTab.tsx`) muestra el trayecto completo de una unidad en un rango de fechas como una sola línea continua en el mapa. Para rangos largos (semanas) esa línea mezcla visualmente varios viajes distintos — el usuario no puede distinguir dónde terminó un viaje y empezó el siguiente sin hacer zoom manual buscando dónde se "amontonan" los puntos.

Pedido del usuario: marcar en el mapa los puntos donde la unidad se detuvo, para poder leer los tramos de un recorrido largo como viajes separados.

Hoy esto solo es posible para unidades **Pressa**, que ya tienen trazado real (puntos GPS con velocidad) vía `GET /api/flota/pressa/historico/:vid/:desde/:hasta`. Las unidades **Megatrans** no tienen ningún trazado histórico todavía — se decidió en esta misma vuelta construirlo, en vez de dejarlo para después, para que la funcionalidad de paradas alcance a toda la flota.

### Investigación ya hecha contra la API real de Megatrans

Se probaron en vivo (con las credenciales reales, ver `megatrans_api_uso.txt`) los dos métodos candidatos para traer historial:

- **`getOnDrivingInfo`** (viajes ya calculados por el módulo "OnDriving" de la plataforma, con domicilio/duración/distancia por viaje): devuelve `{"data": []}` vacío incluso pidiendo un mes completo para una unidad que circuló activamente ese período. Conclusión: la cuenta no tiene ese módulo contratado — método descartado, no se usa.
- **`history/get`** (puntos GPS crudos de un equipo entre dos fechas): funciona. Confirmado contra datos reales:
  - Cada punto trae (entre otros campos): `latitud`, `longitud`, `velocidad` (string numérico, km/h), `fecha` ("aaaa-mm-dd"), `hora` ("hh:mm:ss"), `gmt` ("-3", confirma hora local Argentina), y **`domicilio`** (dirección ya resuelta por la plataforma, sin costo ni llamada extra).
  - Límite duro de **15 días por llamada**: pedir más devuelve `status: 200` pero `data` es un objeto `{"error": "Cannot query more than 15 days"}` en vez de un array — hay que detectar esta forma explícitamente, no asumir que `status:200` implica éxito.
  - Los puntos vienen ordenados del **más nuevo al más viejo** (al revés que el array con el que ya trabaja el frontend) — hay que reordenarlos antes de usarlos.
  - Volumen real observado: ~1284 puntos en un día para una unidad con reportes frecuentes — mismo orden de magnitud que Pressa, se aplica el mismo criterio de recorte que ya usa el hook de Pressa.
  - El identificador que pide este método (`equipo`) es el mismo `idgps` que ya se resuelve hoy para Megatrans en `/monitor` — y que el frontend ya guarda como `VehiculoPressa.id` para las unidades Megatrans (ver nota M3 de una revisión anterior: "`id` para unidades Megatrans es el `idgps` de Megatrans, no el id local de PocketBase"). No hace falta resolver nada nuevo: el `vid` que el selector de unidad de `RecorridoTab.tsx` ya tiene en memoria para una unidad Megatrans **es** el `idgps` a usar.

## Alcance

1. Backend: nueva ruta que trae el trazado histórico de Megatrans con la misma forma de respuesta que ya usa Pressa.
2. Frontend: `RecorridoTab.tsx` deja de saltear el trazado para Megatrans; lo pide igual que a Pressa.
3. Frontend: función de detección de paradas, compartida por los dos proveedores, aplicada sobre los puntos ya combinados.
4. Frontend: marcador de parada en el mapa + lista de paradas debajo, con click para centrar.
5. Fuera de alcance (sin cambios): Mapa en vivo, Km real, Cadena de frío/Eventos (ya dados de baja), cálculo de `distanciaKm` (sigue viniendo de `/api/flota/km-real`, no se toca).

## 1. Backend — nueva ruta de historial Megatrans

**Archivo:** `pb_hooks/pressa.pb.js` (mismo archivo donde ya vive toda la lógica de Megatrans de `/monitor`).

**Ruta:** `GET /api/flota/megatrans/historico/:idgps/:desde/:hasta` — mismo esquema de path params que la ruta equivalente de Pressa (`desde`/`hasta` en unix seconds, como segmento de path).

**Comportamiento:**
- Requiere el módulo `flota_posicion` (`$apis.requireRecordAuth` + `tieneModulo`, mismo patrón que toda ruta de este archivo).
- Valida `idgps`/`desde`/`hasta` presentes; valida que el rango pedido no supere 15 días (mismo tipo de guardia que ya tiene la ruta de Pressa para su propio límite de 5 días por llamada) — devuelve 400 con mensaje claro si se excede, en vez de dejar que la API externa lo rechace con su forma rara de error.
- Reusa el token cacheado de Megatrans (`pressa_cache`, clave `megatrans_token`) con el mismo patrón ya corregido (`JSON.parse(row.getString("datos"))`, invalidación de la fila si el token es rechazado) que ya usa el resto de este archivo — no se reinventa nada acá.
- Llama a `history/get` con `equipo=idgps`, `fechaIni`/`fechaFin` en formato `"aaaa-mm-dd hh:mm:ss"` (derivado de los unix seconds recibidos, reusando el helper de conversión ya existente en el archivo), `format=DateTime`.
- Detecta la respuesta de error "blanda" (`status:200` pero `data` no es array, o `data.error` presente) y la trata como fallo de este tramo (mismo tipo de respuesta de error que ya usa la ruta de Pressa — 502 con mensaje).
- Mapea cada punto a `{ lat, lng, timestamp, velocidad }` (incluyendo `domicilio` además, ver más abajo) y **ordena ascendente por timestamp** antes de devolver (la API los da al revés).
- Aplica el mismo recorte por volumen que ya usa la ruta de Pressa (`MAX_PUNTOS = 800`, conservando primero y último) si el tramo trae más puntos que eso.
- Calcula `velocidadMax`/`velocidadPromedio` agregando el campo `velocidad` de los puntos de esa ventana (Megatrans no da un resumen pre-calculado como Pressa, así que se arma acá). `distanciaKm` del resumen por tramo queda en `0` — el frontend no lo usa hoy para ningún proveedor (la distancia total siempre sale de `/api/flota/km-real`), así que no hace falta calcularlo con precisión.
- Respuesta: `{ total: puntos.length, puntos: [...], resumen: { distanciaKm: 0, velocidadMax, velocidadPromedio } }` — misma forma que la ruta de Pressa, para que el frontend no necesite casos especiales al combinar tramos.

**Campo extra `domicilio` en cada punto:** como Megatrans lo da gratis en la misma respuesta (sin geocodificación aparte), se incluye en el punto devuelto (`domicilio: string | null`). Pressa no tiene este campo — el tipo `PuntoRuta` lo agrega como opcional, y el frontend solo lo muestra en la lista de paradas cuando está presente.

## 2. Frontend — pedir el trazado también para Megatrans

**Archivo:** `web/src/pages/flota/satelital/RecorridoTab.tsx`.

- `pedidoTramos` dentro de `buscar()` deja de estar condicionado a `vSel.proveedor === 'pressa'`. Para ambos proveedores arma las mismas ventanas de `TAMANO_TRAMO_DIAS` (3 días) con la misma concurrencia limitada (`CONCURRENCIA_MAXIMA = 3`), pidiendo a `/api/flota/pressa/historico/:vid/...` o `/api/flota/megatrans/historico/:vid/...` según `vSel.proveedor` (mismo `vid` en los dos casos, ya resuelto correctamente para cada proveedor desde `/monitor`).
- Se elimina el branch especial que hoy corta temprano con `capa.clearLayers(); setResumen({...null...}); return;` para Megatrans — ahora sigue el mismo camino que Pressa (dibuja línea, calcula paradas, etc.).
- Se elimina el hint "El trazado del recorrido en el mapa para unidades Megatrans todavía no está disponible".
- El hint existente sobre tramos de 3 días/máximo 31 días se actualiza para no decir "(unidades Pressa)" ya que ahora aplica a ambos proveedores.

## 3. Frontend — detección de paradas

Función nueva (puede vivir en el mismo archivo o en `types.ts` si se prefiere compartir con otra pantalla más adelante — por ahora, local a `RecorridoTab.tsx` por YAGNI) que recibe el array ya combinado de `PuntoRuta` (de todos los tramos de la búsqueda, concatenados) y devuelve una lista de paradas.

**Algoritmo:**
1. Ordenar los puntos por `timestamp` ascendente (defensivo — ya deberían venir así, pero no cuesta nada garantizarlo acá y cubre el caso Megatrans sin acoplar este código a los detalles de cada proveedor).
2. Recorrer la lista agrupando corridas consecutivas de puntos con `velocidad <= 3` km/h (margen chico sobre 0 para no perder una parada real por ruido del GPS).
3. Para cada corrida, `duracionSeg = ultimoPunto.timestamp - primerPunto.timestamp`. Si `duracionSeg >= 15 * 60` (900 segundos — el umbral de 15 minutos ya confirmado), se registra como parada: `{ inicio: primerPunto.timestamp, fin: ultimoPunto.timestamp, duracionSeg, lat: primerPunto.lat, lng: primerPunto.lng, domicilio: primerPunto.domicilio ?? null }`.
4. Puntos que no forman parte de ninguna corrida que llegue al umbral se descartan (no se marcan).

**Limitación conocida (documentada, no resuelta en esta vuelta):** un corte largo de señal GPS (el equipo deja de reportar y retoma horas después en la misma posición) se cuenta igual que una parada real — no hay forma de distinguir ambos casos con los datos disponibles. Se puede revisar más adelante si en la práctica genera falsos positivos molestos.

## 4. Frontend — visualización

- **Mapa:** un `L.circleMarker` naranja (distinto del verde de "Inicio" y el rojo de "Fin" que ya existen) en la posición de cada parada, con `bindTooltip` mostrando hora de inicio – hora de fin y duración (ej. "14:32 – 16:05 · 1h 33min").
- **Lista debajo del mapa:** una tabla simple (mismo estilo que el resto de la pantalla) con una fila por parada: hora inicio, hora fin, duración, y — solo para Megatrans, cuando `domicilio` no es null — la dirección. Click en una fila centra el mapa en esa parada (`mapa.setView([lat,lng], algún zoom razonable como 15)`).
- Si no hay paradas en el rango buscado, no se muestra la lista (o se muestra un texto corto tipo "Sin paradas de 15+ minutos en este rango"), sin tratarlo como error.

## Manejo de errores

- Si la ruta nueva de Megatrans falla para algún tramo, se cuenta como tramo fallido exactamente igual que ya hace Pressa hoy (mismo contador `tramosFallidos`, mismo toast de aviso "Pressa no respondió para N tramos..." — ese texto pasa a decir el nombre del proveedor correspondiente en vez de siempre "Pressa").
- Si fallan todos los tramos de Megatrans, mismo comportamiento ya existente para ese caso (toast de error, stats en "—", `distanciaKm` igual se muestra porque viene de una fuente totalmente aparte).

## Testing / verificación

No hay tests automatizados para esta pantalla (igual que el resto de Posición de Flota) — verificación manual en staging:
- Buscar un rango largo (2-3 semanas) para una unidad Megatrans que se sepa que hizo más de un viaje, confirmar que aparecen paradas razonables en los destinos esperados.
- Confirmar que una unidad Pressa sigue funcionando igual que antes (no debería cambiar nada visible para Pressa salvo la aparición de los marcadores de parada).
- Probar un rango de exactamente 31 días para una unidad Megatrans y confirmar que las ventanas de 3 días no chocan con el límite de 15 días por llamada de `history/get` (no deberían, ya que 3 < 15).
- Confirmar que el click en una fila de la lista de paradas centra el mapa correctamente.
