# Rediseño de íconos de camión/acoplado y burbuja de cluster — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar los íconos dibujados a mano de camión/acoplado en el Mapa en vivo por íconos reales de Font Awesome Free, y darle a la burbuja de cluster de Leaflet.markercluster un estilo propio (marrón/ámbar) en vez del celeste genérico por defecto.

**Architecture:** Cambio acotado a un solo archivo, `web/src/pages/flota/satelital/MapaTab.tsx`. Se reemplaza el contenido `html` de los `L.divIcon` existentes de `iconoCamion`/`iconoAcoplado` por un `<path>` SVG fijo (sin agregar dependencias), y se agrega una función `iconoCluster` + la opción `iconCreateFunction` al `L.markerClusterGroup()` ya existente.

**Tech Stack:** React + TypeScript + Vite, Leaflet + Leaflet.markercluster (ya instalados, sin nuevas dependencias).

## Global Constraints

- No se agrega ninguna librería/paquete npm nueva — los paths SVG se copian como string fijo dentro del archivo.
- La lógica de color de `iconoParaVehiculo` (verde/rojo para camión, celeste/rojo para acoplado) NO se toca — solo cambia la forma del dibujo.
- `iconSize`/`iconAnchor` de los íconos individuales se mantienen en `[44, 44]` / `[22, 22]`.
- Umbrales de tamaño de la burbuja de cluster: `childCount < 10` → 40×40px, `< 100` → 44×44px, si no → 52×52px. Color fijo (no depende del estado de las unidades agrupadas): fondo `var(--brand-dark)`, borde `var(--brand)`, texto blanco negrita.
- No hay tests automatizados para esta pantalla (mismo criterio que el resto de "Posición de Flota") — la verificación es `npm run lint` + `tsc -b` limpios, más una verificación manual visual en el navegador (`npm run dev`) de los 3 puntos del spec.

---

### Task 1: Reemplazar íconos individuales y agregar estilo propio al cluster

**Files:**
- Modify: `web/src/pages/flota/satelital/MapaTab.tsx:20-37` (funciones `iconoCamion`/`iconoAcoplado`)
- Modify: `web/src/pages/flota/satelital/MapaTab.tsx:39-53` (agregar función `iconoCluster` después de `iconoParaVehiculo`)
- Modify: `web/src/pages/flota/satelital/MapaTab.tsx:88` (pasar `iconCreateFunction` al `L.markerClusterGroup()`)

**Interfaces:**
- No se cambian firmas existentes: `iconoCamion(color: string): L.DivIcon` y `iconoAcoplado(color: string): L.DivIcon` mantienen la misma firma, solo cambia su cuerpo.
- Nueva función `iconoCluster(cluster: L.MarkerCluster): L.DivIcon` — firma exacta que espera la opción `iconCreateFunction` de `L.MarkerClusterGroupOptions` (ver `@types/leaflet.markercluster`, ya instalado como devDependency).

- [ ] **Step 1: Reemplazar `iconoCamion` y `iconoAcoplado`**

Reemplazar este bloque completo (líneas 20-37 actuales):

```typescript
function iconoCamion(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 64 64" width="44" height="44"><rect x="4" y="18" width="20" height="22" rx="2" fill="${color}" stroke="#000000" stroke-width="3"/><path d="M24 24h8l6 8v8h-14z" fill="${color}" stroke="#000000" stroke-width="3" stroke-linejoin="round"/><circle cx="12" cy="42" r="5" fill="#111822" stroke="#ffffff" stroke-width="2.5"/><circle cx="32" cy="42" r="5" fill="#111822" stroke="#ffffff" stroke-width="2.5"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function iconoAcoplado(color: string): L.DivIcon {
  const franja = `color-mix(in srgb, ${color} 65%, black)`;
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 64 64" width="44" height="44"><rect x="8" y="20" width="44" height="18" rx="2" fill="${color}" stroke="#000000" stroke-width="3"/><rect x="8" y="20" width="44" height="5" fill="${franja}"/><circle cx="18" cy="42" r="5" fill="#111822" stroke="#ffffff" stroke-width="2.5"/><circle cx="44" cy="42" r="5" fill="#111822" stroke="#ffffff" stroke-width="2.5"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}
```

Por este (íconos reales de Font Awesome Free 6.7.2, licencia CC BY 4.0, copiados como path fijo):

```typescript
function iconoCamion(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 640 512" width="44" height="44"><path fill="${color}" d="M48 0C21.5 0 0 21.5 0 48L0 368c0 26.5 21.5 48 48 48l16 0c0 53 43 96 96 96s96-43 96-96l128 0c0 53 43 96 96 96s96-43 96-96l32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l0-64 0-32 0-18.7c0-17-6.7-33.3-18.7-45.3L512 114.7c-12-12-28.3-18.7-45.3-18.7L416 96l0-48c0-26.5-21.5-48-48-48L48 0zM416 160l50.7 0L544 237.3l0 18.7-128 0 0-96zM112 416a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zm368-48a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function iconoAcoplado(color: string): L.DivIcon {
  return L.divIcon({
    className: 'flota-icon',
    html: `<svg viewBox="0 0 640 512" width="44" height="44"><path fill="${color}" d="M48 32C21.5 32 0 53.5 0 80L0 336c0 26.5 21.5 48 48 48l17.1 0c7.8-54.3 54.4-96 110.9-96s103.1 41.7 110.9 96L488 384l8 0 112 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-64 0 0-240c0-26.5-21.5-48-48-48L48 32zM80 96c8.8 0 16 7.2 16 16l0 131.2c-11.4 5.9-22.2 12.9-32 21L64 112c0-8.8 7.2-16 16-16zm96 128c-5.4 0-10.7 .2-16 .7L160 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 112.7c-5.3-.5-10.6-.7-16-.7zm80 19.2L256 112c0-8.8 7.2-16 16-16s16 7.2 16 16l0 152.2c-9.8-8.1-20.6-15.2-32-21zM368 96c8.8 0 16 7.2 16 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16zm112 16l0 192c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-192c0-8.8 7.2-16 16-16s16 7.2 16 16zM176 480a80 80 0 1 0 0-160 80 80 0 1 0 0 160zm0-112a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"/></svg>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}
```

- [ ] **Step 2: Agregar `iconoCluster` después de `iconoParaVehiculo`**

Ubicar el final de la función `iconoParaVehiculo` (termina en la línea con `return iconoCirculo(...)` seguida de `}`), e insertar esta función nueva justo después, antes del comentario `// Pressa reenvía la ÚLTIMA posición...`:

```typescript
function iconoCluster(cluster: L.MarkerCluster): L.DivIcon {
  const cantidad = cluster.getChildCount();
  const tamano = cantidad < 10 ? 40 : cantidad < 100 ? 44 : 52;
  return L.divIcon({
    className: 'flota-cluster-icon',
    html: `<div style="width:${tamano}px;height:${tamano}px;border-radius:50%;background:var(--brand-dark);border:2px solid var(--brand);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:700;font-size:13px;">${cantidad}</div>`,
    iconSize: [tamano, tamano],
  });
}
```

- [ ] **Step 3: Pasar `iconCreateFunction` al `markerClusterGroup`**

Reemplazar:

```typescript
    const grupo = L.markerClusterGroup();
```

Por:

```typescript
    const grupo = L.markerClusterGroup({ iconCreateFunction: iconoCluster });
```

- [ ] **Step 4: Verificar tipos y lint**

Run: `cd web && npx tsc -b && npm run lint`
Expected: ambos comandos terminan sin errores. Si `tsc` marca un error de tipos en `iconCreateFunction`, revisar la firma esperada en `node_modules/@types/leaflet.markercluster/index.d.ts` (`MarkerClusterGroupOptions.iconCreateFunction`) y ajustar el tipo del parámetro `cluster` de `iconoCluster` para que coincida exactamente.

- [ ] **Step 5: Verificación manual visual**

Run: `cd web && npm run dev`, abrir la pantalla de Posición de Flota → Mapa en vivo (con datos reales o de staging, según lo que tengas disponible localmente).

Confirmar a ojo:
1. Una unidad suelta tipo camión (alias que arranca con "T") muestra el ícono nuevo de Font Awesome, en verde si está en movimiento o rojo si está detenida.
2. Una unidad suelta tipo acoplado (alias que arranca con "S") muestra el ícono de trailer, en celeste con cadena de frío o rojo sin ella.
3. Al hacer zoom out hasta que se agrupen varias unidades, la burbuja de cluster se ve marrón con borde ámbar y número blanco (no celeste).
4. Al hacer zoom in para separar el cluster, los íconos individuales se ven legibles y sin recorte a 44px.

Si no hay forma de probar esto visualmente en este entorno (sin navegador disponible), dejarlo documentado como pendiente de verificación manual — no bloquea el commit.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/flota/satelital/MapaTab.tsx
git commit -m "feat: iconos reales de camion/acoplado y burbuja de cluster con paleta de marca"
```
