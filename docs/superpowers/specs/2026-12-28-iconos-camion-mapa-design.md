# Rediseño de íconos de camión/acoplado y burbuja de cluster en Mapa en vivo

## Contexto

El usuario comparó cómo se ven las unidades en el mapa propio de Pressa (pocas unidades, íconos de camión prolijos, sin agruparse) contra cómo se ven las 84 unidades de Megatrans en nuestro "Mapa en vivo" (`web/src/pages/flota/satelital/MapaTab.tsx`): la mayoría queda agrupada en burbujas celestes genéricas de Leaflet.markercluster, sin ninguna identidad visual del sistema, y pidió cambiar los íconos porque "se ven muy feos".

Se descartó la hipótesis de que el problema fuera la convención de código de Megatrans (el usuario confirmó que ya usa el mismo prefijo T/S que Pressa para elegir el tipo de ícono). El origen real son dos cosas distintas:

1. El ícono individual de camión/acoplado (`iconoCamion`/`iconoAcoplado`) está dibujado a mano con rectángulos y no tiene buena terminación visual.
2. `L.markerClusterGroup()` (línea 88) no tiene `iconCreateFunction` propio, así que cuando hay muchas unidades juntas (algo que casi nunca pasa con las 4-5 de Pressa pero sí con las 84 de Megatrans) se ve la burbuja celeste por defecto de la librería — esto ya estaba anotado como fuera de alcance en `docs/superpowers/specs/2026-11-04-cluster-mapa-flota-design.md`.

Se probaron varias direcciones de ícono individual en el navegador (Visual Companion) antes de llegar a la elegida: formas dibujadas a mano (silueta plana, círculo con silueta, caja isométrica) no convencieron al usuario. La solución fue dejar de dibujar a mano y usar un ícono ya diseñado y probado de una librería de íconos libre (Font Awesome Free, licencia CC BY 4.0), copiando solo el `<path>` como string fijo — sin agregar la librería como dependencia del proyecto.

## Decisiones

### Ícono de camión (prefijo "T")

`iconoCamion(color)` en `MapaTab.tsx` reemplaza su `html` SVG actual (rectángulos + círculos dibujados a mano) por el path real del ícono "truck" sólido de Font Awesome Free 6.7.2:

- `viewBox="0 0 640 512"`
- `<path d="M48 0C21.5 0 0 21.5 0 48L0 368c0 26.5 21.5 48 48 48l16 0c0 53 43 96 96 96s96-43 96-96l128 0c0 53 43 96 96 96s96-43 96-96l32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l0-64 0-32 0-18.7c0-17-6.7-33.3-18.7-45.3L512 114.7c-12-12-28.3-18.7-45.3-18.7L416 96l0-48c0-26.5-21.5-48-48-48L48 0zM416 160l50.7 0L544 237.3l0 18.7-128 0 0-96zM112 416a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zm368-48a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"/>`
- Relleno único con el `color` recibido (igual que hoy), sin stroke.
- Mantiene `iconSize: [44, 44]` y `iconAnchor: [22, 22]` (el path ya viene centrado razonablemente en su propio viewBox; se ajusta con `width`/`height` del SVG interno, no hace falta tocar el tamaño del divIcon).

### Ícono de acoplado (prefijo "S")

`iconoAcoplado(color)` reemplaza su SVG actual por el path del ícono "trailer" sólido de la misma librería/versión:

- `viewBox="0 0 640 512"`
- `<path d="M48 32C21.5 32 0 53.5 0 80L0 336c0 26.5 21.5 48 48 48l17.1 0c7.8-54.3 54.4-96 110.9-96s103.1 41.7 110.9 96L488 384l8 0 112 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-64 0 0-240c0-26.5-21.5-48-48-48L48 32zM80 96c8.8 0 16 7.2 16 16l0 131.2c-11.4 5.9-22.2 12.9-32 21L64 112c0-8.8 7.2-16 16-16zm96 128c-5.4 0-10.7 .2-16 .7L160 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 112.7c-5.3-.5-10.6-.7-16-.7zm80 19.2L256 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 152.2c-9.8-8.1-20.6-15.2-32-21zM368 96c8.8 0 16 7.2 16 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16zm112 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16s16 7.2 16 16zM176 480a80 80 0 1 0 0-160 80 80 0 1 0 0 160zm0-112a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"/>`
- Elimina la "franja" oscura (`color-mix`) que tenía el SVG anterior — no hace falta, el nuevo ícono ya tiene su propio detalle visual.
- Mismo `color` único de relleno, mismo `iconSize`/`iconAnchor`.

### Lógica de color — sin cambios

`iconoParaVehiculo(v)` no se toca: camión sigue siendo `var(--ok)` (verde) en movimiento o `var(--err)` (rojo) detenido; acoplado sigue siendo `var(--frio)` (celeste) con cadena de frío activa o `var(--err)` sin ella. El fallback `iconoCirculo` tampoco cambia. El cambio es puramente de forma del dibujo, no de cuándo se usa cada color.

### Burbuja de cluster

Se agrega un `iconCreateFunction` al `L.markerClusterGroup()` (hoy sin ninguno, línea 88) para reemplazar la burbuja celeste por defecto por una con la paleta de marca del sistema:

- Círculo relleno en `var(--brand-dark)` (marrón, `#623c2e`), anillo/borde en `var(--brand)` (ámbar, `#fcb316`), número en blanco negrita.
- Color fijo — no cambia según el estado de las unidades agrupadas dentro (decisión ya confirmada con el usuario: más simple, sin lógica de "si hay alguna fantasma destacar el grupo").
- Se mantienen los mismos umbrales de tamaño que usa la librería por defecto: `childCount < 10` → círculo chico (40×40px), `< 100` → mediano (44×44px), si no → grande (52×52px). Solo cambia la paleta de colores, no estos umbrales ni los tamaños en px.
- Implementación vía `L.divIcon` con una clase CSS propia (`flota-cluster-icon`) en vez de depender de las clases `marker-cluster-small/medium/large` que trae `MarkerCluster.Default.css` (esas clases están pensadas para el estilo celeste por defecto; es más simple generar el estilo inline según el tamaño que pelear contra el CSS de la librería). El HTML del divIcon es un `<div>` con `border-radius:50%`, `width`/`height` según el tamaño elegido arriba, `background: var(--brand-dark)`, `border: 2px solid var(--brand)`, texto centrado en blanco negrita con el número de `cluster.getChildCount()`.

## Fuera de alcance

- El aviso "Recorrido en mapa no disponible todavía para unidades Megatrans" (`MapaTab.tsx`, función `mostrarRecorrido` y el texto de ayuda debajo del mapa) quedó desactualizado desde que se agregó el trazado histórico de Megatrans en `RecorridoTab.tsx` — es un bug de otra pantalla, no se toca en esta vuelta.
- No se cambia ningún otro ícono del sistema (solo camión/acoplado/cluster de este mapa puntual).
- No se agrega ninguna librería de íconos como dependencia — el path SVG se copia como string fijo dentro del archivo.

## Verificación

No hay tests automatizados para esta pantalla (mismo criterio que el resto de "Posición de Flota"). Verificación manual en staging ya desplegado:

1. Abrir Mapa en vivo con unidades Pressa y Megatrans mezcladas — confirmar que las unidades sueltas (camión y acoplado) muestran el nuevo ícono de Font Awesome, coloreado verde/rojo/celeste según corresponda.
2. Hacer zoom out hasta que las 84 unidades de Megatrans se agrupen — confirmar que la burbuja de cluster usa el círculo marrón con borde ámbar y número blanco, no el celeste por defecto.
3. Hacer zoom in hasta separar el cluster — confirmar que los íconos individuales se ven bien a 44px (legibles, sin recorte).
