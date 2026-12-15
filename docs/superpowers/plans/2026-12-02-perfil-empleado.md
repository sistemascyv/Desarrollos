# Perfil de Empleado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al tocar el nombre de una persona en Personal → Empleados, abrir una página de perfil (`/rrhh/personal/:legajoId`) que junte historial de categoría/básico, historial de altas/bajas, vacaciones, liquidaciones guardadas y últimas fichadas — y agregar el guardado explícito de liquidaciones (hoy no se persiste nada) para que esa sección tenga datos.

**Architecture:** Colección nueva `sueldos_liquidaciones` (una fila = una liquidación confirmada de una persona para un período) alimentada por un botón "Guardar liquidación" nuevo en las dos pantallas de Sueldos → Liquidación existentes. La página de perfil es de solo lectura — lee de colecciones que ya existen (`fichadas_legajos`, `sueldos_basico_historial`, `fichadas_legajo_historial`, `fichadas_vacaciones`, `fichadas_marcas`) más la colección nueva. Para editar cualquier dato se sigue usando el popup "✎" que ya existe en Personal → Empleados — no se duplica esa lógica.

**Tech Stack:** PocketBase 0.28 (migraciones JS a mano), React 19 + TypeScript + Vite, react-router-dom 7.

## Global Constraints

- Sin tests automatizados de frontend — cada tarea termina con `cd web && npm run build` limpio + verificación manual paso a paso.
- Migraciones PocketBase a mano en `pb_migrations/*.js`, patrón Dao/Collection/Record.
- `detalle` en `sueldos_liquidaciones` es `type: "json"` sin tipar en `types.ts` (mismo patrón que `ReporteArchivo.datos: unknown` en `web/src/types.ts:257`) — se castea al tipo real (`LiquidacionSueldoMensual` o `ResultadoLiquidacionChofer`) solo donde se lee, según el campo `tipo`.
- El guardado de liquidación es upsert por `(legajo, periodo)` — nunca se versiona, siempre pisa.
- No se toca la lógica de edición de Personal → Empleados (`abrirEditor`/popup "✎") — el perfil es de solo lectura.
- Reusar clases CSS ya existentes (`card`, `table-wrap`, `summary-grid summary-grid-compact`, `stat`/`lbl`/`val`, `row`, `hint`, `small secondary`, `a.link`, `modal-bg`/`modal`) — no se agrega CSS nuevo.

---

### Task 1: Migración `sueldos_liquidaciones`

**Files:**
- Create: `pb_migrations/1789620000_sueldos_liquidaciones.js`

**Interfaces:**
- Produces: colección PocketBase `sueldos_liquidaciones` con campos `legajo` (relation → `fichadas_legajos`, id de colección `fchd0legajos001`), `tipo` (select: `administrativo`|`chofer`), `periodo` (text), `bruto`/`total_descuentos`/`neto` (number), `detalle` (json), `calculado_por` (text, opcional). Índice único compuesto `(legajo, periodo)`.

- [ ] **Step 1: Verificar que `1789620000` sigue siendo el próximo timestamp libre**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && ls pb_migrations/ | sort | tail -5
```

Expected: el último archivo listado es `1789610000_choferes_sin_horario.js` (o uno con timestamp menor a `1789620000`). Si ya existe un archivo `1789620000_*` u otro más nuevo, usar el siguiente múltiplo de 10000 libre en vez de `1789620000` en todo este task.

- [ ] **Step 2: Escribir la migración**

```js
/// <reference path="../pb_data/types.d.ts" />
// Historial de liquidaciones de sueldo -- hasta ahora Sueldos → Liquidación
// (Administrativos y Choferes) solo calculaba y mostraba, sin guardar nada.
// Esta colección guarda una "foto" de cada liquidación cuando se confirma
// con el botón "Guardar liquidación" de esas pantallas (ver
// docs/superpowers/specs/2026-12-02-perfil-empleado-design.md). Una fila =
// una persona + un período, con upsert: si ya había una guardada para esa
// combinación se pisa (es una corrección, nunca se versiona). "detalle"
// guarda el objeto de resultado completo tal como ya lo calculan
// calcularLiquidacionSueldoMensual (motor.ts, tipo "administrativo") o
// LiquidacionChoferesSub.tsx (tipo "chofer") -- mismo patrón que
// reportes_archivo.datos (json sin tipar en el front, se castea al leer).
migrate((db) => {
  const dao = new Dao(db);

  dao.saveCollection(new Collection({
    "id": "sld0liquida01",
    "name": "sueldos_liquidaciones",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "sdl0legajo001", "name": "legajo", "type": "relation",
        "required": true, "presentable": false, "unique": false,
        "options": {
          "collectionId": "fchd0legajos001", "cascadeDelete": false,
          "minSelect": null, "maxSelect": 1, "displayFields": ["nombre"]
        }
      },
      {
        "system": false, "id": "sdl0tipo00001", "name": "tipo", "type": "select",
        "required": true, "presentable": true, "unique": false,
        "options": { "maxSelect": 1, "values": ["administrativo", "chofer"] }
      },
      {
        "system": false, "id": "sdl0periodo01", "name": "periodo", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": 7, "max": 7, "pattern": "^[0-9]{4}-[0-9]{2}$" }
      },
      {
        "system": false, "id": "sdl0bruto0001", "name": "bruto", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0descue001", "name": "total_descuentos", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0neto00001", "name": "neto", "type": "number",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "noDecimal": false }
      },
      {
        "system": false, "id": "sdl0detalle01", "name": "detalle", "type": "json",
        "required": false, "presentable": false, "unique": false,
        "options": { "maxSize": 2000000 }
      },
      {
        "system": false, "id": "sdl0calcpor01", "name": "calculado_por", "type": "text",
        "required": false, "presentable": false, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX `idx_sueldos_liquidaciones_legajo_periodo` ON `sueldos_liquidaciones` (`legajo`, `periodo`)"
    ],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"personal\" || @request.auth.modulos ~ \"sueldos\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"personal\" || @request.auth.modulos ~ \"sueldos\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "updateRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  }));

  return null;
}, (db) => {
  const dao = new Dao(db);
  try { dao.deleteCollection(dao.findCollectionByNameOrId('sueldos_liquidaciones')); } catch (e) { /* no existía */ }
  return null;
})
```

- [ ] **Step 3: Verificar en vivo contra una instancia de PocketBase de prueba**

```bash
mkdir -p /tmp/pb-liquidaciones-verify && cp /tmp/pb-test/pocketbase.exe /tmp/pb-liquidaciones-verify/ \
  && cp -r "C:/Users/SISTEMAS/Desarrollos/pb_migrations" /tmp/pb-liquidaciones-verify/ \
  && cp -r "C:/Users/SISTEMAS/Desarrollos/pb_hooks" /tmp/pb-liquidaciones-verify/ \
  && cd /tmp/pb-liquidaciones-verify && ./pocketbase.exe migrate up
```

Expected: la salida lista todas las migraciones aplicadas sin error, terminando con algo como `Applied 1789620000_sueldos_liquidaciones.js`.

```bash
cd /tmp/pb-liquidaciones-verify && python3 -I -c "
import sqlite3
con = sqlite3.connect('pb_data/data.db')
cur = con.cursor()
cur.execute(\"SELECT id, name FROM _collections WHERE name = 'sueldos_liquidaciones'\")
print('coleccion:', cur.fetchall())
cur.execute(\"SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_sueldos_liquidaciones_legajo_periodo'\")
print('indice:', cur.fetchall())
cur.execute(\"PRAGMA table_info('sueldos_liquidaciones')\")
print('columnas:', [c[1] for c in cur.fetchall()])
con.close()
"
```

Expected: `coleccion:` muestra una fila con `id='sld0liquida01'`; `indice:` muestra el `CREATE UNIQUE INDEX` completo; `columnas:` incluye `id, created, updated, legajo, tipo, periodo, bruto, total_descuentos, neto, detalle, calculado_por`.

- [ ] **Step 4: Limpiar el directorio de verificación**

```bash
rm -rf /tmp/pb-liquidaciones-verify
```

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add pb_migrations/1789620000_sueldos_liquidaciones.js && git commit -m "$(cat <<'EOF'
feat(sueldos): coleccion sueldos_liquidaciones para guardar liquidaciones confirmadas

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Guardar liquidación — Administrativos

**Files:**
- Modify: `web/src/types.ts`
- Modify: `web/src/pages/sueldos/LiquidacionAdministrativosSub.tsx`

**Interfaces:**
- Consumes: colección `sueldos_liquidaciones` (Task 1).
- Produces: interfaz `SueldosLiquidacion` en `web/src/types.ts`, reusada por Task 3 y Task 4.

- [ ] **Step 1: Agregar la interfaz `SueldosLiquidacion` a `web/src/types.ts`**

Agregar inmediatamente después de la interfaz `SueldosBasicoHistorial` (la que termina en la línea 386 con `vigencia_hasta?: string;` seguido de `}`):

```ts
export interface SueldosLiquidacion extends BaseRecord {
  legajo: string;
  tipo: 'administrativo' | 'chofer';
  periodo: string; // "YYYY-MM"
  bruto: number;
  total_descuentos: number;
  neto: number;
  // LiquidacionSueldoMensual (motor.ts) si tipo="administrativo", o
  // ResultadoLiquidacionChofer (LiquidacionChoferesSub.tsx) si tipo="chofer"
  // -- mismo patrón que ReporteArchivo.datos, se castea al tipo real donde
  // se lee, según el campo "tipo".
  detalle: unknown;
  calculado_por?: string;
  expand?: { legajo?: FichadasLegajo };
}
```

- [ ] **Step 2: Build para confirmar que el tipo nuevo no rompe nada**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio, sin errores de TypeScript.

- [ ] **Step 3: Agregar `fechaHora` al import de `format` en `LiquidacionAdministrativosSub.tsx`**

Cambiar la línea 4:
```ts
import { NOMBRES_MESES } from '../../lib/format';
```
por:
```ts
import { NOMBRES_MESES, fechaHora } from '../../lib/format';
```

- [ ] **Step 4: Agregar `SueldosLiquidacion` al import de tipos**

Cambiar la línea 6:
```ts
import type { Chofer, FichadasEmpresa, FichadasFeriado, FichadasLegajo, FichadasMarca, FichadasNovedad, FichadasVacacion, HistorialLegajo, SueldosBasicoHistorial, SueldosTarifaViaje } from '../../types';
```
por:
```ts
import type { Chofer, FichadasEmpresa, FichadasFeriado, FichadasLegajo, FichadasMarca, FichadasNovedad, FichadasVacacion, HistorialLegajo, SueldosBasicoHistorial, SueldosLiquidacion, SueldosTarifaViaje } from '../../types';
```

- [ ] **Step 5: Agregar estado nuevo**

Después de la línea `const [aviso, setAviso] = useState('');` (línea 25), agregar:

```ts
  const [periodoCalculado, setPeriodoCalculado] = useState('');
  const [liquidacionGuardada, setLiquidacionGuardada] = useState<SueldosLiquidacion | null>(null);
  const [guardandoLiquidacion, setGuardandoLiquidacion] = useState(false);
```

- [ ] **Step 6: Resetear el estado nuevo al empezar a calcular**

En `calcular()`, la línea `setAviso('');` (línea 47) queda igual, pero inmediatamente después agregar:

```ts
      setPeriodoCalculado('');
      setLiquidacionGuardada(null);
```

- [ ] **Step 7: Buscar si ya existe una liquidación guardada, después de calcular**

Donde hoy dice `setResultado(calc);` (línea 98), dejar esa línea y agregar justo debajo, todavía dentro del mismo `try`:

```ts
      setResultado(calc);
      setPeriodoCalculado(anioMes);
      try {
        const existente = await pb.collection('sueldos_liquidaciones').getFirstListItem<SueldosLiquidacion>(
          pb.filter('legajo = {:l} && periodo = {:p}', { l: legajoId, p: anioMes })
        );
        setLiquidacionGuardada(existente);
      } catch {
        setLiquidacionGuardada(null);
      }
```

- [ ] **Step 8: Función `guardarLiquidacion`, después de `calcular()`**

Agregar esta función nueva inmediatamente después del cierre de `calcular()` (después de la línea `}` que cierra la función, línea 104):

```ts

  async function guardarLiquidacion() {
    if (!resultado || !periodoCalculado) return;
    setGuardandoLiquidacion(true);
    try {
      const datos = {
        legajo: legajoId,
        tipo: 'administrativo' as const,
        periodo: periodoCalculado,
        bruto: resultado.bruto,
        total_descuentos: resultado.totalDescuentos,
        neto: resultado.neto,
        detalle: resultado,
      };
      const guardada = liquidacionGuardada
        ? await pb.collection('sueldos_liquidaciones').update<SueldosLiquidacion>(liquidacionGuardada.id, datos)
        : await pb.collection('sueldos_liquidaciones').create<SueldosLiquidacion>(datos);
      setLiquidacionGuardada(guardada);
      toast('Liquidación guardada en el historial.', 'ok');
    } catch (e) {
      toast('No se pudo guardar la liquidación: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardandoLiquidacion(false);
    }
  }
```

- [ ] **Step 9: Botón "Guardar liquidación" en el JSX**

Hoy, después del cierre del `summary-grid` (línea 139, `</div>`) sigue directo la línea 141 (`<div className="hint" style={{ marginBottom: 6 }}>Días trabajados...`). Insertar entre esas dos líneas:

```tsx
          {liquidacionGuardada && (
            <div className="hint" style={{ marginBottom: 10 }}>
              Ya hay una liquidación guardada para este período (actualizada el {fechaHora(liquidacionGuardada.updated)}).
            </div>
          )}
          <div className="row" style={{ marginBottom: 10 }}>
            <button onClick={guardarLiquidacion} disabled={guardandoLiquidacion}>
              {guardandoLiquidacion ? 'Guardando…' : liquidacionGuardada ? 'Actualizar liquidación guardada' : 'Guardar liquidación'}
            </button>
          </div>
```

- [ ] **Step 10: Build**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio.

- [ ] **Step 11: Verificación manual (requiere staging con datos reales — avisar si no está disponible y describir qué se haría)**

1. Entrar a Sueldos → Liquidación → Administrativos, elegir un legajo y un mes con fichadas cargadas, tocar "Calcular".
2. Confirmar que aparece el botón "Guardar liquidación" (sin hint, primera vez).
3. Tocar "Guardar liquidación" → toast "Liquidación guardada en el historial."
4. Volver a tocar "Calcular" con el mismo legajo/mes → ahora debe aparecer el hint "Ya hay una liquidación guardada..." y el botón debe decir "Actualizar liquidación guardada".
5. En el admin de PocketBase (`/_/`), abrir la colección `sueldos_liquidaciones` y confirmar que hay una sola fila para ese legajo+período, con `bruto`/`neto`/`detalle` coherentes con lo que mostró la pantalla.

- [ ] **Step 12: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/types.ts web/src/pages/sueldos/LiquidacionAdministrativosSub.tsx && git commit -m "$(cat <<'EOF'
feat(sueldos): guardar liquidacion de administrativos en el historial

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Guardar liquidación — Choferes

**Files:**
- Modify: `web/src/pages/sueldos/LiquidacionChoferesSub.tsx`

**Interfaces:**
- Consumes: `SueldosLiquidacion` (Task 2).
- Produces: `ResultadoLiquidacionChofer` y `ItemVariable`, exportados desde este archivo — Task 4 los importa para tipar el detalle guardado de liquidaciones tipo "chofer".

- [ ] **Step 1: Exportar y renombrar la interfaz de resultado**

Cambiar (líneas 16-33):
```ts
interface ItemVariable {
  concepto: string;
  cantidad: number;
  tarifa: number | null; // null = tarifa no encontrada por nombre
  monto: number;
}

interface Resultado {
  basico: number;
  categoriaNombre: string;
  items: ItemVariable[];
  cydManual: number;
  variable: number;
  bruto: number;
  descuentos: { label: string; pct: number; monto: number }[];
  totalDescuentos: number;
  neto: number;
}
```
por:
```ts
export interface ItemVariable {
  concepto: string;
  cantidad: number;
  tarifa: number | null; // null = tarifa no encontrada por nombre
  monto: number;
}

export interface ResultadoLiquidacionChofer {
  basico: number;
  categoriaNombre: string;
  items: ItemVariable[];
  cydManual: number;
  variable: number;
  bruto: number;
  descuentos: { label: string; pct: number; monto: number }[];
  totalDescuentos: number;
  neto: number;
}
```

- [ ] **Step 2: Actualizar el único uso del nombre viejo**

Cambiar la línea `const [resultado, setResultado] = useState<Resultado | null>(null);` (línea 43) por:
```ts
  const [resultado, setResultado] = useState<ResultadoLiquidacionChofer | null>(null);
```

- [ ] **Step 3: Agregar `fechaHora` al import de `format`**

Cambiar la línea 4:
```ts
import { NOMBRES_MESES } from '../../lib/format';
```
por:
```ts
import { NOMBRES_MESES, fechaHora } from '../../lib/format';
```

- [ ] **Step 4: Agregar `SueldosLiquidacion` al import de tipos**

Cambiar la línea 6:
```ts
import type { Chofer, Tramo, SueldosBasicoHistorial, SueldosTarifaViaje, FichadasFeriado } from '../../types';
```
por:
```ts
import type { Chofer, Tramo, SueldosBasicoHistorial, SueldosTarifaViaje, FichadasFeriado, SueldosLiquidacion } from '../../types';
```

- [ ] **Step 5: Agregar estado nuevo**

Después de `const [aviso, setAviso] = useState('');` (línea 44), agregar:

```ts
  const [periodoCalculado, setPeriodoCalculado] = useState('');
  const [legajoIdCalculado, setLegajoIdCalculado] = useState('');
  const [liquidacionGuardada, setLiquidacionGuardada] = useState<SueldosLiquidacion | null>(null);
  const [guardandoLiquidacion, setGuardandoLiquidacion] = useState(false);
```

Nota: se guarda `legajoIdCalculado` (no `choferId`) porque la liquidación se guarda contra el legajo vinculado al chofer, no contra el id del chofer.

- [ ] **Step 6: Resetear el estado nuevo al empezar a calcular**

En `calcular()`, después de `setAviso('');` (línea 57), agregar:

```ts
      setPeriodoCalculado('');
      setLegajoIdCalculado('');
      setLiquidacionGuardada(null);
```

- [ ] **Step 7: Buscar si ya existe una liquidación guardada, después de calcular**

Donde hoy dice `setResultado({ basico, categoriaNombre: categoria.nombre, items, cydManual, variable, bruto, descuentos, totalDescuentos, neto });` (línea 125), dejar esa línea y agregar justo debajo, todavía dentro del mismo `try`:

```ts
      setResultado({ basico, categoriaNombre: categoria.nombre, items, cydManual, variable, bruto, descuentos, totalDescuentos, neto });
      setPeriodoCalculado(mesStr);
      setLegajoIdCalculado(legajo.id);
      try {
        const existente = await pb.collection('sueldos_liquidaciones').getFirstListItem<SueldosLiquidacion>(
          pb.filter('legajo = {:l} && periodo = {:p}', { l: legajo.id, p: mesStr })
        );
        setLiquidacionGuardada(existente);
      } catch {
        setLiquidacionGuardada(null);
      }
```

- [ ] **Step 8: Función `guardarLiquidacion`, después de `calcular()`**

Agregar inmediatamente después del cierre de `calcular()` (después de la línea `}` que cierra la función, línea 131):

```ts

  async function guardarLiquidacion() {
    if (!resultado || !periodoCalculado || !legajoIdCalculado) return;
    setGuardandoLiquidacion(true);
    try {
      const datos = {
        legajo: legajoIdCalculado,
        tipo: 'chofer' as const,
        periodo: periodoCalculado,
        bruto: resultado.bruto,
        total_descuentos: resultado.totalDescuentos,
        neto: resultado.neto,
        detalle: resultado,
      };
      const guardada = liquidacionGuardada
        ? await pb.collection('sueldos_liquidaciones').update<SueldosLiquidacion>(liquidacionGuardada.id, datos)
        : await pb.collection('sueldos_liquidaciones').create<SueldosLiquidacion>(datos);
      setLiquidacionGuardada(guardada);
      toast('Liquidación guardada en el historial.', 'ok');
    } catch (e) {
      toast('No se pudo guardar la liquidación: ' + (e instanceof Error ? e.message : ''), 'err');
    } finally {
      setGuardandoLiquidacion(false);
    }
  }
```

- [ ] **Step 9: Botón "Guardar liquidación" en el JSX**

Hoy, después del cierre del `summary-grid` (línea 169, `</div>`) sigue directo la línea 171 (`<h3 style={{ fontSize: 13, color: 'var(--accent)' }}>Variable del mes</h3>`). Insertar entre esas dos líneas:

```tsx
          {liquidacionGuardada && (
            <div className="hint" style={{ marginBottom: 10 }}>
              Ya hay una liquidación guardada para este período (actualizada el {fechaHora(liquidacionGuardada.updated)}).
            </div>
          )}
          <div className="row" style={{ marginBottom: 10 }}>
            <button onClick={guardarLiquidacion} disabled={guardandoLiquidacion}>
              {guardandoLiquidacion ? 'Guardando…' : liquidacionGuardada ? 'Actualizar liquidación guardada' : 'Guardar liquidación'}
            </button>
          </div>
```

- [ ] **Step 10: Build**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio.

- [ ] **Step 11: Verificación manual (requiere staging con datos reales)**

Mismos pasos que el Step 11 de Task 2, pero en Sueldos → Liquidación → Choferes, y confirmando en el admin de PocketBase que la fila guardada en `sueldos_liquidaciones` tiene `legajo` = el id del legajo vinculado al chofer (no un id de `choferes`) y `tipo = "chofer"`.

- [ ] **Step 12: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/pages/sueldos/LiquidacionChoferesSub.tsx && git commit -m "$(cat <<'EOF'
feat(sueldos): guardar liquidacion de choferes en el historial

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Página de Perfil de Empleado

**Files:**
- Create: `web/src/pages/personal/PerfilEmpleadoPage.tsx`
- Modify: `web/src/App.tsx`

**Interfaces:**
- Consumes: `SueldosLiquidacion` (Task 2), `ResultadoLiquidacionChofer`/`ItemVariable` (Task 3), `LiquidacionSueldoMensual` (ya existe en `web/src/pages/fichadas/motor.ts`).
- Produces: componente `PerfilEmpleadoPage`, ruta `/rrhh/personal/:legajoId` — Task 5 navega a esta ruta.

- [ ] **Step 1: Crear `web/src/pages/personal/PerfilEmpleadoPage.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { fechaSola, fechaHora, monthLabel, isoDate } from '../../lib/format';
import type {
  Chofer, FichadasCategoria, FichadasEmpresa, FichadasLegajo, FichadasMarca,
  FichadasVacacion, HistorialLegajo, SueldosBasicoHistorial, SueldosLiquidacion,
} from '../../types';
import type { LiquidacionSueldoMensual } from '../fichadas/motor';
import type { ResultadoLiquidacionChofer } from '../sueldos/LiquidacionChoferesSub';

function pctSobre(monto: number, base: number) {
  if (!base) return '';
  return (monto / base * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}

export function PerfilEmpleadoPage() {
  const { legajoId } = useParams<{ legajoId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [cargando, setCargando] = useState(true);
  const [legajo, setLegajo] = useState<FichadasLegajo | null>(null);
  const [esChofer, setEsChofer] = useState(false);
  const [empresas, setEmpresas] = useState<FichadasEmpresa[]>([]);
  const [categorias, setCategorias] = useState<FichadasCategoria[]>([]);
  const [historialBasico, setHistorialBasico] = useState<SueldosBasicoHistorial[]>([]);
  const [historialAltaBaja, setHistorialAltaBaja] = useState<HistorialLegajo[]>([]);
  const [vacaciones, setVacaciones] = useState<FichadasVacacion[]>([]);
  const [liquidaciones, setLiquidaciones] = useState<SueldosLiquidacion[]>([]);
  const [fichadas, setFichadas] = useState<FichadasMarca[]>([]);
  const [detalleAbierto, setDetalleAbierto] = useState<SueldosLiquidacion | null>(null);

  useEffect(() => {
    if (!legajoId) { setCargando(false); return; }
    (async () => {
      setCargando(true);
      try {
        const [l, emp, cat, basico, altasBajas, vac, liq] = await Promise.all([
          pb.collection('fichadas_legajos').getOne<FichadasLegajo>(legajoId),
          pb.collection('fichadas_empresas').getFullList<FichadasEmpresa>(),
          pb.collection('fichadas_categorias').getFullList<FichadasCategoria>(),
          pb.collection('sueldos_basico_historial').getFullList<SueldosBasicoHistorial>({
            filter: pb.filter('legajo = {:l}', { l: legajoId }), sort: '-vigencia_desde',
          }),
          pb.collection('fichadas_legajo_historial').getFullList<HistorialLegajo>({
            filter: pb.filter('legajo = {:l}', { l: legajoId }), sort: '-fecha_baja',
          }),
          pb.collection('fichadas_vacaciones').getFullList<FichadasVacacion>({
            filter: pb.filter('legajo = {:l}', { l: legajoId }), sort: '-desde',
          }),
          pb.collection('sueldos_liquidaciones').getFullList<SueldosLiquidacion>({
            filter: pb.filter('legajo = {:l}', { l: legajoId }), sort: '-periodo',
          }),
        ]);
        setLegajo(l);
        setEmpresas(emp);
        setCategorias(cat);
        setHistorialBasico(basico);
        setHistorialAltaBaja(altasBajas);
        setVacaciones(vac);
        setLiquidaciones(liq);

        let chofer: Chofer | null = null;
        try {
          chofer = await pb.collection('choferes').getFirstListItem<Chofer>(pb.filter('legajo = {:l}', { l: legajoId }));
        } catch { /* no es chofer */ }
        setEsChofer(!!chofer);

        if (!chofer) {
          const desde = isoDate(new Date(Date.now() - 60 * 24 * 60 * 60 * 1000));
          const marcas = await pb.collection('fichadas_marcas').getFullList<FichadasMarca>({
            filter: pb.filter('legajo = {:l} && fecha >= {:d}', { l: legajoId, d: desde }),
            sort: '-fecha,-hora',
          });
          setFichadas(marcas);
        }
      } catch (e) {
        toast('No se pudo cargar el perfil: ' + (e instanceof Error ? e.message : ''), 'err');
      } finally {
        setCargando(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legajoId]);

  if (cargando) return <main><div className="card">Cargando…</div></main>;
  if (!legajo) {
    return (
      <main>
        <div className="card">
          <div className="hint">Legajo no encontrado.</div>
          <button className="small secondary" onClick={() => navigate('/rrhh/personal')} style={{ marginTop: 10 }}>Volver a Empleados</button>
        </div>
      </main>
    );
  }

  return (
    <main>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h2>{legajo.nombre}</h2>
          <button className="small secondary" onClick={() => navigate('/rrhh/personal')}>Volver a Empleados</button>
        </div>

        <div className="summary-grid summary-grid-compact" style={{ marginTop: 10 }}>
          <div className="stat"><div className="lbl">N° Legajo</div><div className="val">{legajo.nro_legajo || '—'}</div></div>
          <div className="stat"><div className="lbl">Área</div><div className="val">{empresas.find((e) => e.id === legajo.empresa)?.nombre || 'Sin área'}</div></div>
          <div className="stat"><div className="lbl">Estado</div><div className="val">{legajo.estado ? 'Activo' : 'Inactivo'}</div></div>
          <div className="stat"><div className="lbl">Categoría</div><div className="val">{categorias.find((c) => c.id === legajo.categoria)?.nombre || 'Sin categoría'}</div></div>
          <div className="stat"><div className="lbl">Fecha de alta</div><div className="val">{legajo.fecha_alta ? fechaSola(legajo.fecha_alta) : '—'}</div></div>
        </div>

        <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Historial de categoría / básico</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Categoría</th><th className="num">Básico</th><th>Vigente desde</th><th>Vigente hasta</th></tr></thead>
            <tbody>
              {historialBasico.map((t) => (
                <tr key={t.id}>
                  <td>{categorias.find((c) => c.id === t.categoria)?.nombre || 'Sin categoría'}</td>
                  <td className="num">{t.basico.toLocaleString('es-AR')}</td>
                  <td>{fechaSola(t.vigencia_desde)}</td>
                  <td>{t.vigencia_hasta ? fechaSola(t.vigencia_hasta) : '—'}</td>
                </tr>
              ))}
              {!historialBasico.length && <tr><td className="empty" colSpan={4}>Sin historial de categoría/básico todavía.</td></tr>}
            </tbody>
          </table>
        </div>

        <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Historial de altas / bajas</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Fecha alta</th><th>Fecha baja</th><th>Motivo</th></tr></thead>
            <tbody>
              {historialAltaBaja.map((h) => (
                <tr key={h.id}>
                  <td>{h.fecha_alta ? fechaSola(h.fecha_alta) : '—'}</td>
                  <td>{fechaSola(h.fecha_baja)}</td>
                  <td>{h.motivo_baja}</td>
                </tr>
              ))}
              {!historialAltaBaja.length && <tr><td className="empty" colSpan={3}>Sin bajas registradas todavía.</td></tr>}
            </tbody>
          </table>
        </div>

        <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Vacaciones</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Año</th><th>Desde</th><th>Hasta</th><th>Comentario</th><th>Notificado</th></tr></thead>
            <tbody>
              {vacaciones.map((v) => (
                <tr key={v.id}>
                  <td>{v.anio}</td>
                  <td>{fechaSola(v.desde)}</td>
                  <td>{fechaSola(v.hasta)}</td>
                  <td>{v.comentario || '—'}</td>
                  <td>{v.notificado ? 'Sí' : 'No'}</td>
                </tr>
              ))}
              {!vacaciones.length && <tr><td className="empty" colSpan={5}>Sin vacaciones asignadas todavía.</td></tr>}
            </tbody>
          </table>
        </div>

        <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Liquidaciones</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Período</th><th className="num">Bruto</th><th className="num">Descuentos</th><th className="num">Neto</th><th></th></tr></thead>
            <tbody>
              {liquidaciones.map((l) => (
                <tr key={l.id}>
                  <td>{monthLabel(l.periodo)}</td>
                  <td className="num">{l.bruto.toLocaleString('es-AR')}</td>
                  <td className="num">{l.total_descuentos.toLocaleString('es-AR')}</td>
                  <td className="num">{l.neto.toLocaleString('es-AR')}</td>
                  <td><button className="small secondary" onClick={() => setDetalleAbierto(l)}>Ver detalle</button></td>
                </tr>
              ))}
              {!liquidaciones.length && <tr><td className="empty" colSpan={5}>Sin liquidaciones guardadas todavía.</td></tr>}
            </tbody>
          </table>
        </div>

        {!esChofer && (
          <>
            <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Últimas fichadas (últimos 60 días)</h3>
            <div className="table-wrap" style={{ maxHeight: 260 }}>
              <table>
                <thead><tr><th>Fecha</th><th>Hora</th><th>Reloj / Depósito</th></tr></thead>
                <tbody>
                  {fichadas.map((f) => (
                    <tr key={f.id}>
                      <td>{fechaSola(f.fecha)}</td>
                      <td>{f.hora}</td>
                      <td>{f.reloj || f.deposito || '—'}</td>
                    </tr>
                  ))}
                  {!fichadas.length && <tr><td className="empty" colSpan={3}>Sin fichadas registradas en los últimos 60 días.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {detalleAbierto && (
        <div className="modal-bg" onClick={() => setDetalleAbierto(null)}>
          <div className="modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px' }}>Liquidación — {monthLabel(detalleAbierto.periodo)}</h3>
            {detalleAbierto.tipo === 'administrativo'
              ? <DetalleAdministrativo d={detalleAbierto.detalle as LiquidacionSueldoMensual} />
              : <DetalleChofer d={detalleAbierto.detalle as ResultadoLiquidacionChofer} />}
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="secondary" onClick={() => setDetalleAbierto(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function DetalleAdministrativo({ d }: { d: LiquidacionSueldoMensual }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Descripción de conceptos</th>
            <th className="num">Unidades</th>
            <th className="num">Remuneraciones</th>
            <th className="num">Descuentos</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Sueldo básico</td><td className="num"></td><td className="num">{d.basico.toLocaleString('es-AR')}</td><td className="num"></td></tr>
          <tr><td>Horas extra</td><td className="num">{d.horasExtraMes.toFixed(1)}</td><td className="num">{d.montoHorasExtra.toLocaleString('es-AR')}</td><td className="num"></td></tr>
          <tr><td>Antigüedad</td><td className="num">{d.antiguedadPct.toLocaleString('es-AR')}%</td><td className="num">{d.montoAntiguedad.toLocaleString('es-AR')}</td><td className="num"></td></tr>
          <tr><td>Viáticos 4.1.12 (Comida)</td><td className="num">{d.diasTrabajados}</td><td className="num">{(d.diasTrabajados * d.tarifaComida).toLocaleString('es-AR')}</td><td className="num"></td></tr>
          <tr><td>Viáticos 4.1.13 (Especial)</td><td className="num">{d.diasTrabajados}</td><td className="num">{(d.diasTrabajados * d.tarifaEspecial).toLocaleString('es-AR')}</td><td className="num"></td></tr>
          <tr><td>Jubilación</td><td className="num">{pctSobre(d.descuentoJubilacion, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoJubilacion.toLocaleString('es-AR')}</td></tr>
          <tr><td>Ley 19032</td><td className="num">{pctSobre(d.descuentoLey19032, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoLey19032.toLocaleString('es-AR')}</td></tr>
          <tr><td>Obra Social</td><td className="num">{pctSobre(d.descuentoObraSocial, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoObraSocial.toLocaleString('es-AR')}</td></tr>
          <tr><td>A.N.S.S.A.L.</td><td className="num">{pctSobre(d.descuentoAnsal, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoAnsal.toLocaleString('es-AR')}</td></tr>
          <tr><td>Cuota Sindical</td><td className="num">{pctSobre(d.descuentoCuotaSindical, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoCuotaSindical.toLocaleString('es-AR')}</td></tr>
          <tr><td>Seguro de Sepelio</td><td className="num">{pctSobre(d.descuentoSeguroSepelio, d.brutoSujetoRetencion)}</td><td className="num"></td><td className="num">{d.descuentoSeguroSepelio.toLocaleString('es-AR')}</td></tr>
        </tbody>
        <tfoot>
          <tr>
            <td><strong>Totales</strong></td>
            <td></td>
            <td className="num"><strong>{d.bruto.toLocaleString('es-AR')}</strong></td>
            <td className="num"><strong>{d.totalDescuentos.toLocaleString('es-AR')}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function DetalleChofer({ d }: { d: ResultadoLiquidacionChofer }) {
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Concepto</th><th className="num">Cantidad</th><th className="num">Tarifa</th><th className="num">Monto</th></tr></thead>
          <tbody>
            {d.items.map((i) => (
              <tr key={i.concepto}>
                <td>{i.concepto}</td>
                <td className="num">{i.cantidad.toLocaleString('es-AR')}</td>
                <td className="num">{i.tarifa !== null ? i.tarifa.toLocaleString('es-AR') : 'Sin tarifa'}</td>
                <td className="num">{i.monto.toLocaleString('es-AR')}</td>
              </tr>
            ))}
            <tr><td>CyD manual (ya cargado por tramo)</td><td></td><td></td><td className="num">{d.cydManual.toLocaleString('es-AR')}</td></tr>
          </tbody>
        </table>
      </div>
      <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 14 }}>Descuentos</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Concepto</th><th className="num">%</th><th className="num">Monto</th></tr></thead>
          <tbody>
            {d.descuentos.map((desc) => (
              <tr key={desc.label}>
                <td>{desc.label}</td>
                <td className="num">{desc.pct}%</td>
                <td className="num">{desc.monto.toLocaleString('es-AR')}</td>
              </tr>
            ))}
            <tr><td><strong>Total descuentos</strong></td><td></td><td className="num"><strong>{d.totalDescuentos.toLocaleString('es-AR')}</strong></td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
```

- [ ] **Step 2: Agregar la ruta en `web/src/App.tsx`**

Agregar el lazy import, después de la línea del lazy import de `PersonalPage` (línea 44, `);`):

```ts
const PerfilEmpleadoPage = lazy(() =>
  import('./pages/personal/PerfilEmpleadoPage').then((m) => ({ default: m.PerfilEmpleadoPage }))
);
```

Agregar la ruta nueva, inmediatamente después del bloque de la ruta `/rrhh/personal` (después de su `</Route>` de cierre, línea 187):

```tsx
        <Route
          path="/rrhh/personal/:legajoId"
          element={
            <RequireModule moduleId="personal">
              <PerfilEmpleadoPage />
            </RequireModule>
          }
        />
```

- [ ] **Step 3: Build**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio.

- [ ] **Step 4: Verificación manual (requiere staging con datos reales)**

1. Tomar el id de un legajo real desde el admin de PocketBase (colección `fichadas_legajos`) o desde la URL después de la Task 5.
2. Navegar manualmente a `https://<host-de-staging>/rrhh/personal/<ese-id>` logueado como un usuario con el módulo `personal`.
3. Confirmar que se ven las 5 secciones (6 si no es chofer) con datos reales: encabezado correcto, historial de categoría/básico igual al que se ve hoy en el popup "✎" de Empleados, historial de altas/bajas, vacaciones (si tiene asignadas), liquidaciones (si ya se guardó alguna en las Tasks 2/3 — tocar "Ver detalle" y comparar contra lo que mostró Sueldos → Liquidación al guardarla), y últimas fichadas si no es chofer.
4. Probar también con un legajo de chofer: confirmar que la sección de fichadas NO aparece.
5. Probar con un id inexistente (ej. agregar una letra al final de un id real): debe mostrar "Legajo no encontrado." con el botón "Volver a Empleados".

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/pages/personal/PerfilEmpleadoPage.tsx web/src/App.tsx && git commit -m "$(cat <<'EOF'
feat(personal): pagina de perfil de empleado con historial completo

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Nombre clickeable en Personal → Empleados

**Files:**
- Modify: `web/src/pages/personal/PersonalPage.tsx`

**Interfaces:**
- Consumes: ruta `/rrhh/personal/:legajoId` (Task 4).

- [ ] **Step 1: Importar `useNavigate`**

Cambiar la línea 1:
```ts
import { useEffect, useState } from 'react';
```
por:
```ts
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
```

- [ ] **Step 2: Instanciar `navigate` en `EmpleadosSub`**

Después de la línea `const confirm = useConfirm();` (línea 90), agregar:
```ts
  const navigate = useNavigate();
```

- [ ] **Step 3: Nombre clickeable en `tablaEmpleados`**

Cambiar la línea 489:
```tsx
                <td className="admin-name">{l.nombre}</td>
```
por:
```tsx
                <td className="admin-name"><a className="link" onClick={() => navigate(`/rrhh/personal/${l.id}`)}>{l.nombre}</a></td>
```

- [ ] **Step 4: Build**

```bash
cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build
```

Expected: build limpio.

- [ ] **Step 5: Verificación manual (requiere staging)**

1. Entrar a Personal → Empleados.
2. Tocar el nombre de cualquier administrativo → debe navegar a `/rrhh/personal/<su id>` y mostrar su perfil.
3. Tocar "Volver a Empleados" en el perfil → debe volver a `/rrhh/personal` con la tabla de Empleados.
4. Repetir con un chofer → mismo comportamiento, sin sección de fichadas.

- [ ] **Step 6: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos" && git add web/src/pages/personal/PersonalPage.tsx && git commit -m "$(cat <<'EOF'
feat(personal): nombre clickeable en Empleados abre el perfil

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
EOF
)"
```

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-02-perfil-empleado.md`. Two execution options:

**1. Subagent-Driven (recommended)** - dispatco un subagente nuevo por tarea, con revisión entre tareas, iteración rápida.

**2. Inline Execution** - ejecuto las tareas en esta misma sesión con checkpoints de revisión por lote.

¿Cuál prefers?
