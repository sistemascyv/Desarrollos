# Megatrans en Mapa en vivo y Recorrido histórico, y baja de Cadena de frío / Eventos

## Contexto

`Posición de Flota` combina dos proveedores de GPS: Pressa (4 unidades) y
Megatrans/RedGPS (84 unidades, plataforma nueva tras el hackeo de la
plataforma vieja de Megatrans). Hoy solo la pestaña **Km real**
(`pb_hooks/km_real.pb.js`) combina los dos proveedores — el resto de las
pestañas (Mapa en vivo, Cadena de frío, Eventos, Recorrido histórico) solo
conocen a Pressa, vía `pb_hooks/pressa.pb.js` → `GET
/api/flota/pressa/monitor`, que alimenta con el mismo array plano
(`VehiculoPressa[]`, definido en `web/src/pages/flota/satelital/types.ts`)
a los cuatro tabs no-Km-real.

Qué vehículo usa qué proveedor ya está resuelto desde Km real:
`vehiculos.codigo_megatrans` no vacío = esa unidad está en Megatrans, y el
match contra la API de Megatrans es por patente normalizada.

Se probó `getData` (sensores=1) de Megatrans contra la cuenta real antes de
diseñar esto (mismo cuidado que ya hizo falta con `getOdometer`, donde la
documentación oficial tenía un bug de unidades real). Hallazgos:
- `BateriaGps`/`BateriaVeh` de primer nivel vienen casi siempre en `"-1"`
  (sin dato). La batería real, cuando existe, está escondida dentro del
  campo `Sensores` (un JSON-string), en los canales `"82"`
  (`Bateria_gps`) y `"83"` (`Bateria_veh`).
- Solo ~9% de las unidades probadas (6 de 68) devuelven algo en
  `Sensores`, y de esas, solo 2 traían temperatura real (canal `"8"`,
  `Temperatura_*`). Cadena de frío con Megatrans tendría cobertura muy
  parcial — motivo adicional (además de simplicidad) para no incluirla.
- `Odometer` de `getData` sí está correctamente documentado en metros (a
  diferencia de `getOdometer`, que decía "Kilómetros" y mentía).
- `IdEvento` es un código numérico sin color asociado. `getEventTypes`
  traduce el código a texto (`{"1": "Ubicación", ...}`) pero no da color.

## Alcance

**Entra en esta entrega:**
1. Mapa en vivo: mostrar también las unidades Megatrans (mezcladas con
   Pressa).
2. Baja completa de las pestañas Cadena de frío y Eventos (no solo "no
   sumarles Megatrans" — se eliminan del sistema, hoy no aportan valor
   suficiente para mantenerlas).
3. Recorrido histórico: el selector de unidad pasa a incluir Megatrans.
   El número de "Distancia" se calcula de forma confiable para cualquiera
   de los dos proveedores, en vez de sumar tramos frágiles.

**No entra en esta entrega (queda para después, si hace falta):**
- Trazado del recorrido en el mapa para unidades Megatrans en Recorrido
  histórico (necesita probar `history/get`, sin auditar todavía).
- Velocidad máxima/promedio de Recorrido histórico para unidades
  Megatrans (depende de lo anterior).
- Cadena de frío con datos reales de Megatrans, si alguna vez se decide
  retomarla (la cobertura de sensores de temperatura es baja hoy).

**Entorno:** esta entrega se implementa y verifica en `staging` (test).
No se promueve a producción como parte de este plan.

## Diseño

### 1. Backend: `pb_hooks/pressa.pb.js` — `GET /api/flota/pressa/monitor`

Se agrega, después de armar la lista de vehículos de Pressa, la misma
lógica de login/cacheo de Megatrans que ya existe en
`pb_hooks/km_real.pb.js` (mismas claves de `pressa_cache`:
`megatrans_token`, `megatrans_vehiculos_v2` — se reusan las cachés ya
existentes, no se duplican):

1. Si no hay credenciales de Megatrans (`MEGATRANS_APIKEY`/`_USERNAME`/`_PASSWORD`)
   o falla el login/flota, se degrada igual que Km real: se devuelven las
   unidades de Pressa igual, con un contador `megatransFallidos` en la
   respuesta (iguala la cantidad de vehículos con `codigo_megatrans` no
   resueltos).
2. Con token y flota de Megatrans disponibles, se arma la lista de
   `idgps` de los vehículos locales marcados con `codigo_megatrans`, y se
   llama **una vez** a `getData` con `sensores=1` (sin filtro `equipo` —
   el método no lo acepta — se descartan del resultado las unidades que
   no matcheen por patente contra nuestra flota local).
3. El texto de evento se resuelve con `getEventTypes`, cacheado en
   `pressa_cache` bajo la clave `megatrans_eventos` por 24 horas (el
   catálogo de eventos no cambia con esa frecuencia).
4. Cada unidad Megatrans resuelta se mapea a la misma forma
   `VehiculoPressa` que ya usan las de Pressa:

   | Campo `VehiculoPressa` | Origen Megatrans |
   |---|---|
   | `id` | id del registro local `vehiculos` (estable, no pide nada a Megatrans) |
   | `alias` | `vehiculos.codigo` |
   | `patente` | `vehiculos.patente` |
   | `marca`/`modelo` | de `vehicleGetAllComplete` (ya cacheado) si trae esos campos; si no, `""` |
   | `estado` | `getEventTypes[IdEvento]` si existe, si no `""` |
   | `estadoColor` | `null` (Megatrans no da color de evento) |
   | `velocidad` | `GpsSpeed` (número) |
   | `km` | `Odometer` / 1000 (confirmado en metros) |
   | `lat`/`lng` | `Latitude`/`Longitude` (parseFloat) |
   | `direccion` | `Domicilio` |
   | `actualizado` | `ReportDate` parseado como hora local Argentina → unix seconds (mismo criterio que ya usa `km_real.pb.js` con `fechaHoraArgentina`, pero en sentido inverso: de string a unix) |
   | `temperaturas` | parsear `Sensores` (JSON string), juntar los `valor` numéricos de entradas cuyo `nombre` contenga "Temperatura" (case-insensitive); `[]` si no hay o si `Sensores` no es JSON válido |
   | `bateriaAux` | parsear `Sensores`, canal `"82"` → `Bateria_gps.valor` (parseFloat); `null` si no está |
   | `bateriaPrincipal` | parsear `Sensores`, canal `"83"` → `Bateria_veh.valor` (parseFloat); `null` si no está |
   | `proveedor` (campo nuevo) | `"megatrans"` |

   Las unidades de Pressa se taguean `proveedor: "pressa"` (mismo patrón
   que ya se usa en `km_real.pb.js`).
5. Un vehículo Megatrans sin match en `getData` (nunca reportó, o la API
   no lo devolvió) cuenta como fallido en `megatransFallidos`, igual que
   hoy hace Km real — no rompe la respuesta.
6. El cacheo de 30 segundos de la respuesta completa (`pressa_cache`,
   clave `'monitor'`) se mantiene igual, ahora cachea el payload ya
   mezclado.

**Nada cambia** en `GET /api/flota/pressa/historico/:vid/:desde/:hasta`
(sigue siendo Pressa-only — lo siguen usando Mapa y Recorrido histórico,
pero nunca se lo va a llamar con el `id` de una unidad Megatrans, ver
abajo) ni en `km_real.pb.js` (se reusa tal cual desde el frontend, sin
tocarlo).

### 2. Frontend: tipos y página contenedora

- `web/src/pages/flota/satelital/types.ts`: agregar
  `proveedor: 'pressa' | 'megatrans'` a `VehiculoPressa`.
- `web/src/pages/flota/satelital/PosicionFlotaPage.tsx`:
  - Se eliminan `'frio'` y `'eventos'` de `TABS`, sus imports
    (`CadenaFrioTab`, `EventosTab`) y las dos líneas que los renderizan.
  - El efecto de auto-refresco cada 60s, que hoy corre para
    `tab === 'mapa' || tab === 'frio' || tab === 'eventos'`, pasa a correr
    solo para `tab === 'mapa'`.
  - El hint "Satelital Pressa — N unidades" pasa a "Satelital Pressa +
    Megatrans — N unidades" (ya no es Pressa-only en ninguna pestaña que
    quede, salvo que falle Megatrans — en ese caso ya se avisa aparte con
    el toast de `megatransFallidos`, no hace falta duplicarlo en el hint).
- Se eliminan los archivos
  `web/src/pages/flota/satelital/CadenaFrioTab.tsx` y
  `web/src/pages/flota/satelital/EventosTab.tsx`.
- `web/src/lib/ayudaContenido.ts`: el texto de ayuda de Posición de Flota
  (líneas 187-188 hoy) pasa de "5 pestañas: Mapa en vivo, Cadena de frío,
  Eventos, Recorrido histórico y Km real" a "3 pestañas: Mapa en vivo,
  Recorrido histórico y Km real", y la frase sobre auto-actualización cada
  1 minuto pasa a mencionar solo "Mapa en vivo".

### 3. Frontend: `MapaTab.tsx`

- Se agrega una columna "Satelital" a la tabla (mismo patrón ya usado en
  `KmRealTab.tsx`: `M` con `title="Megatrans"` o `P` con
  `title="Pressa"`).
- En `mostrarRecorrido(v)` (el click en un marcador que dibuja el
  recorrido de hoy), se agrega una guarda al principio: si
  `v.proveedor === 'megatrans'`, en vez de llamar a
  `/api/flota/pressa/historico/...` (que no va a entender el `id` de una
  unidad Megatrans), se muestra un toast "Recorrido en mapa no disponible
  todavía para unidades Megatrans." y se corta ahí.
- El resto de `MapaTab` (ícono por alias, color por velocidad/temperatura,
  popup, fantasma por antigüedad del reporte) no cambia — ya funciona de
  forma genérica sobre cualquier `VehiculoPressa`, venga de donde venga.

### 4. Frontend: `RecorridoTab.tsx`

- El selector de unidad (`ordenados`) ya incluye Megatrans
  automáticamente, porque recibe el `vehiculos` ya mezclado desde
  `PosicionFlotaPage`. Se le agrega el proveedor a la etiqueta de cada
  opción: `${v.alias} (${v.patente}) · ${v.proveedor === 'megatrans' ? 'M' : 'P'}`.
- `buscar()` cambia así:
  - El cálculo de "Distancia" deja de sumar `resumen.distanciaKm` de los
    tramos. En su lugar, se hace **una llamada aparte** a
    `GET /api/flota/km-real/${desdeUnix}/${hastaUnix}` (el mismo endpoint
    que ya usa la pestaña Km real, sin cambios ahí) y se busca en
    `unidades` la que matchee por `patente` con la unidad elegida. Si se
    encuentra, `distanciaKm` sale de ahí. Si no se encuentra (falló para
    esa unidad puntual, o la patente no matchea), se muestra `—` en el
    stat de Distancia con un toast de aviso, en vez de un número
    potencialmente incorrecto.
  - Si `v.proveedor === 'pressa'`: además de lo anterior, se sigue
    pidiendo el recorrido por tramos de 3 días contra
    `/api/flota/pressa/historico/...` igual que hoy, para dibujar la
    línea en el mapa y calcular velocidad máxima/promedio y cantidad de
    puntos — esta parte no cambia.
  - Si `v.proveedor === 'megatrans'`: se **saltea** el pedido de tramos
    por completo (no hay endpoint todavía). El mapa no dibuja línea, y
    los stats de velocidad máxima/promedio/puntos GPS se muestran como
    `—`. Se agrega un hint visible: "El trazado del recorrido en el mapa
    para unidades Megatrans todavía no está disponible — por ahora se
    muestra solo el total de km."
  - Ambas llamadas (Km real para la distancia, tramos de Pressa para el
    mapa cuando aplica) se piden en paralelo, no una atrás de la otra —
    no hay dependencia entre ellas.

### 5. Manejo de errores

Mismo criterio que ya rige todo el sistema de Posición de Flota: un
proveedor caído nunca rompe la respuesta del otro. Si Megatrans falla en
`/monitor`, se siguen mostrando las unidades de Pressa en Mapa en vivo y
Recorrido histórico, con el aviso ya existente (`megatransFallidos`). Si
falla puntualmente el cálculo de distancia de Recorrido histórico para la
unidad elegida, se avisa con un toast y se muestra `—` en vez de cortar
toda la pantalla.

## Testing

No hay tests automatizados de estos componentes hoy (son todos de
integración visual contra proveedores externos reales) — se sigue el
mismo criterio que ya se usó para Km real: verificación manual con
Playwright contra `staging` después de cada paso, más
`npm run lint`/`test`/`build` para no introducir regresiones de tipos en
el resto del código.

Casos a verificar a mano en `staging`:
- Mapa en vivo muestra unidades de ambos proveedores, con M/P correcto,
  e íconos/colores razonables para las Megatrans.
- Click en un marcador Megatrans muestra el aviso en vez de romper o
  quedarse colgado.
- Cadena de frío y Eventos ya no aparecen como pestañas (ni en las rutas
  ni en el texto de ayuda).
- Recorrido histórico: elegir una unidad Pressa y una Megatrans, cada una
  con un rango de ~20-30 días, y confirmar que el total de km de
  Recorrido histórico coincide con el total que muestra Km real para esa
  misma unidad y mismo rango.
- Recorrido histórico con una unidad Megatrans no intenta dibujar línea y
  muestra el hint correspondiente; con una unidad Pressa, el mapa y las
  velocidades siguen funcionando como hoy.
