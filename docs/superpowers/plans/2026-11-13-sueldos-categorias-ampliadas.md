# Sueldos: módulo nuevo + Categorías ampliadas + Tarifas de viaje — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear el módulo "Sueldos" (menú RRHH), mudar la pantalla "Categorías de convenio" desde Vacaciones, agregar ahí las categorías/variantes por especialidad que faltan, y sumar una pantalla nueva "Tarifas de viaje" con las tarifas que no dependen de la categoría del chofer (km, control carga y descarga, permanencia, cruce de frontera). Primer sub-proyecto de una automatización más grande de la liquidación de sueldos de choferes — ver `docs/superpowers/specs/2026-11-13-sueldos-categorias-ampliadas-design.md`.

**Architecture:** Mismo patrón que la separación de Personal/Vacaciones/Reportes ya hecha en este proyecto: un módulo nuevo en `MODULES`, una migración de PocketBase que corta permisos de create/update de `fichadas_categorias` desde `vacaciones` hacia `sueldos` (manteniendo lectura compartida), una colección nueva `sueldos_tarifas_viaje` con el mismo patrón simple nombre+valor, y páginas React que siguen el layout de pestañas ya usado en `VacacionesPage.tsx`.

**Tech Stack:** React 19 + TypeScript + Vite (sin tests automatizados de frontend — cada tarea termina con `npm run build` limpio + verificación manual). PocketBase 0.22–0.28, migraciones JS a mano con `Dao`/`Collection`/`SchemaField`/`Record`.

## Global Constraints

- Ningún usuario existente recibe el módulo `sueldos` automáticamente — hay que asignarlo a mano en Administración → Usuarios (mismo patrón que Personal/Vacaciones/Reportes). Mencionar esto al final, no es parte del código.
- `fichadas_categorias` no cambia de esquema — solo se agregan filas y cambian las reglas de acceso.
- `plus_vacacional` es **igual para todas las categorías**: `26753.19`.
- `divisor_mensual` y los 6 `pct_*` de descuento **no varían por categoría** (son del convenio/ley, no de la categoría) — confirmado por investigación: jubilación 11%, Ley 19032 (PAMI) 3% y obra social son aportes nacionales parejos para cualquier categoría; cuota sindical y seguro de sepelio son tasas fijas del gremio. Usar siempre: `divisor_mensual=24`, `pct_jubilacion=11`, `pct_ley19032=3`, `pct_obra_social=2.55`, `pct_ansal=0.45`, `pct_cuota_sindical=3`, `pct_seguro_sepelio=1.5` — son los mismos valores que ya trae precargados `FORM_VACIO` en `CategoriasSub.tsx`.
- La migración de datos debe ser segura de reaplicar: si una categoría con ese nombre exacto ya existe (por ejemplo, porque el usuario ya la cargó a mano en staging), no se duplica.
- No agregar tests automatizados nuevos (no hay vitest/jest en este proyecto). Verificación = `npm run build` + pasos manuales + prueba en vivo de permisos.

---

### Task 1: Migración de PocketBase — colección nueva, permisos, datos iniciales

**Files:**
- Create: `pb_migrations/1789480000_sueldos_categorias_tarifas.js`

**Interfaces:**
- Consumes: colección existente `fichadas_categorias` (id `fchd0categor01`, ver `pb_migrations/1789450000_fichadas_categorias.js`) y sus reglas actuales de `pb_migrations/1789470000_personal_modulo_propio.js` (listRule/viewRule = admin‖fichadas‖reportes‖vacaciones‖personal... — ojo, `fichadas_categorias` específicamente solo tiene admin‖vacaciones‖fichadas‖personal, sin `reportes`; ver abajo).
- Produces: colección `sueldos_tarifas_viaje` con campos `nombre` (text) y `valor` (number) — la usará `TarifasViajeSub.tsx` en la Task 3.

- [ ] **Step 1: Confirmar las reglas actuales de `fichadas_categorias`**

Abrí `pb_migrations/1789470000_personal_modulo_propio.js` y confirmá que la regla vigente de `fichadas_categorias` (al final del archivo, bloque `reglaCategoriasConPersonal`) es exactamente:

```
listRule/viewRule: '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "personal")'
createRule/updateRule (de 1789450000, sin cambios desde entonces): '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones")'
deleteRule: '@request.auth.rol = "admin"'
```

Si algo no coincide, pará y revisá qué migración posterior la tocó antes de seguir (no debería haber ninguna — `1789470000` es la última que toca `fichadas_categorias`).

- [ ] **Step 2: Escribir la migración completa**

Crear `pb_migrations/1789480000_sueldos_categorias_tarifas.js`:

```javascript
/// <reference path="../pb_data/types.d.ts" />
// Primer sub-proyecto de la automatización de liquidación de sueldos de
// choferes (ver docs/superpowers/specs/2026-11-13-sueldos-categorias-ampliadas-design.md).
// Crea el módulo "Sueldos": colección nueva sueldos_tarifas_viaje (tarifas
// de viaje que NO dependen de la categoría del chofer: km, control carga y
// descarga, permanencia, cruce de frontera), corta el create/update de
// fichadas_categorias de "vacaciones" a "sueldos" (igual patrón que usó
// 1789470000 para pasar fichadas_legajos de "fichadas" a "personal"),
// agrega "sueldos" como alternativa de lectura, y carga las categorías/
// variantes por especialidad y las tarifas de viaje de la escala vigente
// desde el 1° de noviembre de 2026 (Planilla N° 248, CCT 40/89) que hoy
// faltan. plus_vacacional, divisor_mensual y los 6 pct_* son los mismos
// para todas las categorías (ver spec) -- no varían fila a fila.
migrate((db) => {
  const dao = new Dao(db);

  // --- 1) Colección nueva: sueldos_tarifas_viaje ---
  dao.saveCollection(new Collection({
    "id": "sld0tarifas01",
    "name": "sueldos_tarifas_viaje",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false, "id": "stv0nombre001", "name": "nombre", "type": "text",
        "required": true, "presentable": true, "unique": false,
        "options": { "min": null, "max": null, "pattern": "" }
      },
      {
        "system": false, "id": "stv0valor0001", "name": "valor", "type": "number",
        "required": false, "presentable": true, "unique": false,
        "options": { "min": 0, "max": null, "noDecimal": false }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "viewRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "createRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "updateRule": "@request.auth.id != \"\" && (@request.auth.rol = \"admin\" || @request.auth.modulos ~ \"sueldos\")",
    "deleteRule": "@request.auth.rol = \"admin\"",
    "options": {}
  }));

  // --- 2) fichadas_categorias: agregar "sueldos" a lectura, cortar create/update a "sueldos" ---
  const reglaLecturaConSueldos = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "personal" || @request.auth.modulos ~ "sueldos")';
  const reglaEscrituraSueldos = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "sueldos")';
  const categorias = dao.findCollectionByNameOrId('fichadas_categorias');
  categorias.listRule = reglaLecturaConSueldos;
  categorias.viewRule = reglaLecturaConSueldos;
  categorias.createRule = reglaEscrituraSueldos;
  categorias.updateRule = reglaEscrituraSueldos;
  dao.saveCollection(categorias);

  // --- 3) Datos iniciales: categorías/variantes que faltan ---
  // nombre + plus_vacacional + divisor_mensual + los 6 pct_* (constantes para todas).
  const categoriasNuevas = [
    "Conductor de Primera Categoria",
    "Conductor de Primera Categoria - Local",
    "Conductor de Primera Categoria - Pinturas y Mat. Peligro",
    "Conductor de Segunda Categoria",
    "Conductor de Tercera Categoria",
    "Encargado",
    "Recibidor y/o Clasificador de guias",
    "Recibidor y/o Clasificador en Camara de Frio",
    "Peones Especializados",
    "Peones Especializados Camara de Frio",
    "Peones de Carga y Descarga",
    "Peones de Carga y Descarga en Camara de Frio",
    "Operadores de Autoelevadores",
    "Oficial de Primera +25%",
    "Oficial de Taller +25%",
    "Oficial +25%",
    "Medio Oficial +18%",
    "Oficial Gomero +25%",
    "Medio Oficial Gomero +18%",
    "Lavadores, Engrasadores",
    "Administrativo Primera Categoria",
    "Administrativo Segunda Categoria",
    "Administrativo Tercera Categoria",
    "Administrativo Cuarta Categoria",
    "Maestranza y/o Serenos",
  ];
  for (const nombre of categoriasNuevas) {
    let yaExiste = null;
    try { yaExiste = dao.findFirstRecordByFilter(categorias.id, "nombre = {:nombre}", { nombre }); } catch (e) { /* no existe, seguimos */ }
    if (yaExiste) continue;
    const record = new Record(categorias, {
      nombre: nombre,
      plus_vacacional: 26753.19,
      divisor_mensual: 24,
      pct_jubilacion: 11,
      pct_ley19032: 3,
      pct_obra_social: 2.55,
      pct_ansal: 0.45,
      pct_cuota_sindical: 3,
      pct_seguro_sepelio: 1.5,
    });
    dao.saveRecord(record);
  }

  // --- 4) Datos iniciales: tarifas de viaje ---
  const tarifas = dao.findCollectionByNameOrId('sueldos_tarifas_viaje');
  const tarifasNuevas = [
    { nombre: "Control Carga y Descarga", valor: 47720.58 },
    { nombre: "Kilometros recorridos (por km)", valor: 91.625 },
    { nombre: "Kilometros zona 1,20 (por km)", valor: 109.951 },
    { nombre: "Permanencia remunerativa (por dia y persona)", valor: 32418.56 },
    { nombre: "Permanencia viaticos (por dia y persona)", valor: 61847.64 },
    { nombre: "Cruce de frontera (por cada cruce)", valor: 42592.11 },
    { nombre: "Aguas y Gaseosas (FALTA CONFIRMAR VALOR)", valor: 0 },
    { nombre: "Feriados (FALTA CONFIRMAR VALOR)", valor: 0 },
  ];
  for (const t of tarifasNuevas) {
    let yaExiste = null;
    try { yaExiste = dao.findFirstRecordByFilter(tarifas.id, "nombre = {:nombre}", { nombre: t.nombre }); } catch (e) { /* no existe, seguimos */ }
    if (yaExiste) continue;
    const record = new Record(tarifas, { nombre: t.nombre, valor: t.valor });
    dao.saveRecord(record);
  }

  return null;
}, (db) => {
  const dao = new Dao(db);

  const reglaLecturaOriginal = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones" || @request.auth.modulos ~ "fichadas" || @request.auth.modulos ~ "personal")';
  const reglaEscrituraOriginal = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "vacaciones")';
  const categorias = dao.findCollectionByNameOrId('fichadas_categorias');
  categorias.listRule = reglaLecturaOriginal;
  categorias.viewRule = reglaLecturaOriginal;
  categorias.createRule = reglaEscrituraOriginal;
  categorias.updateRule = reglaEscrituraOriginal;
  dao.saveCollection(categorias);

  const categoriasNuevas = [
    "Conductor de Primera Categoria", "Conductor de Primera Categoria - Local",
    "Conductor de Primera Categoria - Pinturas y Mat. Peligro", "Conductor de Segunda Categoria",
    "Conductor de Tercera Categoria", "Encargado", "Recibidor y/o Clasificador de guias",
    "Recibidor y/o Clasificador en Camara de Frio", "Peones Especializados",
    "Peones Especializados Camara de Frio", "Peones de Carga y Descarga",
    "Peones de Carga y Descarga en Camara de Frio", "Operadores de Autoelevadores",
    "Oficial de Primera +25%", "Oficial de Taller +25%", "Oficial +25%", "Medio Oficial +18%",
    "Oficial Gomero +25%", "Medio Oficial Gomero +18%", "Lavadores, Engrasadores",
    "Administrativo Primera Categoria", "Administrativo Segunda Categoria",
    "Administrativo Tercera Categoria", "Administrativo Cuarta Categoria", "Maestranza y/o Serenos",
  ];
  for (const nombre of categoriasNuevas) {
    try {
      const record = dao.findFirstRecordByFilter(categorias.id, "nombre = {:nombre}", { nombre });
      dao.deleteRecord(record);
    } catch (e) { /* ya no existía */ }
  }

  try { dao.deleteCollection(dao.findCollectionByNameOrId('sueldos_tarifas_viaje')); } catch (e) { /* no existía */ }

  return null;
})
```

- [ ] **Step 2b: Chequeo de identación/sintaxis**

Revisá que el archivo quedó sin errores de sintaxis obvios (paréntesis/llaves balanceados). No hay linter de JS para `pb_migrations/` en este proyecto — la validación real es correr `migrate up` contra una instancia de prueba en el Step 3.

- [ ] **Step 3: Levantar una instancia de PocketBase de prueba y correr la migración**

Si no tenés ya `pocketbase.exe` descargado de una tarea anterior de esta sesión, bajalo (Windows, versión que ya usa este proyecto — revisar el `go.mod`/CHANGELOG del repo o reusar el que ya hayas usado en tareas anteriores de Personal/Liquidación de Vacaciones). Si ya tenés una carpeta de prueba de una tarea anterior, podés reusarla: copiá encima los `pb_migrations/*.js` y `pb_hooks/*.js` actuales (incluido este archivo nuevo) y corré:

```bash
./pocketbase.exe migrate up
```

Expected: la migración corre sin errores, termina con algo como `Applied 1789480000_sueldos_categorias_tarifas.js migration`.

- [ ] **Step 4: Confirmar en la base que la colección y los datos quedaron bien**

Con el servidor de prueba corriendo (`./pocketbase.exe serve`), entrá al Admin UI (`http://127.0.0.1:8090/_/`) o consultá directo con `sqlite3 pb_data/data.db`:

```bash
sqlite3 pb_data/data.db "SELECT name FROM sueldos_tarifas_viaje;"
```

Expected: 8 filas (Control Carga y Descarga, Kilometros recorridos, Kilometros zona 1,20, Permanencia remunerativa, Permanencia viaticos, Cruce de frontera, Aguas y Gaseosas, Feriados).

```bash
sqlite3 pb_data/data.db "SELECT count(*) FROM fichadas_categorias;"
```

Expected: al menos 25 (las nuevas — puede haber más si ya existían otras cargadas a mano en esa instancia de prueba).

- [ ] **Step 5: Probar en vivo el corte de permisos**

Creá (vía API, `POST /api/collections/usuarios/records`, con el admin recién creado) dos usuarios de prueba no-admin:
- `prueba_sueldos@test.local`, `modulos: ["sueldos"]`
- `prueba_vacaciones@test.local`, `modulos: ["vacaciones"]`

Autenticá cada uno (`POST /api/collections/usuarios/auth-with-password`) y con su token probá:

```bash
# prueba_sueldos: TIENE que poder crear una categoria
curl -s -X POST http://127.0.0.1:8090/api/collections/fichadas_categorias/records \
  -H "Authorization: Bearer <token_sueldos>" -H "Content-Type: application/json" \
  -d '{"nombre":"Test Sueldos","plus_vacacional":26753.19,"divisor_mensual":24,"pct_jubilacion":11,"pct_ley19032":3,"pct_obra_social":2.55,"pct_ansal":0.45,"pct_cuota_sindical":3,"pct_seguro_sepelio":1.5}'
```

Expected: `200`, registro creado.

```bash
# prueba_vacaciones: NO tiene que poder crear una categoria (solo leer)
curl -s -X POST http://127.0.0.1:8090/api/collections/fichadas_categorias/records \
  -H "Authorization: Bearer <token_vacaciones>" -H "Content-Type: application/json" \
  -d '{"nombre":"Test Vacaciones","plus_vacacional":26753.19,"divisor_mensual":24,"pct_jubilacion":11,"pct_ley19032":3,"pct_obra_social":2.55,"pct_ansal":0.45,"pct_cuota_sindical":3,"pct_seguro_sepelio":1.5}'
```

Expected: `403`.

```bash
# prueba_vacaciones: SI tiene que poder leer categorias
curl -s http://127.0.0.1:8090/api/collections/fichadas_categorias/records -H "Authorization: Bearer <token_vacaciones>"
```

Expected: `200`, lista con las categorías (incluida "Test Sueldos" creada arriba).

```bash
# prueba_vacaciones: NO tiene que poder leer/crear sueldos_tarifas_viaje
curl -s http://127.0.0.1:8090/api/collections/sueldos_tarifas_viaje/records -H "Authorization: Bearer <token_vacaciones>"
```

Expected: lista vacía (`items: []`, PocketBase filtra en vez de devolver error, igual que en los cortes de permisos anteriores de esta sesión).

- [ ] **Step 6: Commit**

```bash
git add pb_migrations/1789480000_sueldos_categorias_tarifas.js
git commit -m "feat(sueldos): modulo Sueldos - tarifas de viaje y categorias ampliadas (migracion)"
```

---

### Task 2: Módulo "Sueldos" en el menú y ruteo

**Files:**
- Modify: `web/src/types.ts` (agregar entrada a `MODULES`)
- Modify: `web/src/App.tsx` (lazy import + ruta)

**Interfaces:**
- Consumes: patrón `ModuleDef` existente en `web/src/types.ts:364-369`, patrón de ruta `RequireModule` visto en `web/src/App.tsx:152-175` (rutas de `personal`/`vacaciones`/`reportes`, todas flat sin `:tab`).
- Produces: módulo `sueldos` navegable desde el sidebar (sale solo de `MODULES`, `AppLayout.tsx` no se toca) y ruta `/rrhh/sueldos` que renderiza `SueldosPage` (creado en la Task 3 — hasta entonces el import apunta a un archivo que no existe todavía, así que esta tarea y la Task 3 tienen que ir en orden, no en paralelo).

- [ ] **Step 1: Agregar el módulo a `MODULES`**

En `web/src/types.ts`, dentro del array `MODULES` (línea 371 en adelante), agregar una entrada nueva entre `personal` y `vacaciones`:

```typescript
  { id: 'fichadas', label: 'Fichadas', group: 'RRHH', path: 'rrhh/fichadas' },
  { id: 'personal', label: 'Personal', group: 'RRHH', path: 'rrhh/personal' },
  { id: 'sueldos', label: 'Sueldos', group: 'RRHH', path: 'rrhh/sueldos' },
  { id: 'vacaciones', label: 'Vacaciones', group: 'RRHH', path: 'rrhh/vacaciones' },
```

(Solo se agrega la línea de `sueldos` — las de `fichadas`/`personal`/`vacaciones` ya existen, se muestran acá para ubicar dónde va.)

- [ ] **Step 2: Agregar el lazy import y la ruta en `App.tsx`**

En `web/src/App.tsx`, junto a los demás lazy imports de páginas RRHH (cerca de la línea 39-41):

```typescript
const SueldosPage = lazy(() =>
  import('./pages/sueldos/SueldosPage').then((m) => ({ default: m.SueldosPage }))
);
```

Y junto a las rutas de `personal`/`vacaciones`/`reportes` (cerca de la línea 160-167):

```tsx
        <Route
          path="/rrhh/sueldos"
          element={
            <RequireModule moduleId="sueldos">
              <SueldosPage />
            </RequireModule>
          }
        />
```

- [ ] **Step 3: Build**

```bash
cd web && npm run build
```

Expected: falla acá, porque `./pages/sueldos/SueldosPage` todavía no existe — **es esperado en este punto**, la Task 3 lo crea. Si el error es otro (no "Cannot find module"/"failed to resolve" apuntando a `sueldos/SueldosPage`), pará y revisá.

- [ ] **Step 4: Commit**

```bash
git add web/src/types.ts web/src/App.tsx
git commit -m "feat(sueldos): registrar modulo Sueldos en MODULES y rutear /rrhh/sueldos"
```

---

### Task 3: Páginas — mudar Categorías, sacar la pestaña de Vacaciones, crear SueldosPage

**Files:**
- Create: `web/src/pages/sueldos/SueldosPage.tsx`
- Move: `web/src/pages/vacaciones/CategoriasSub.tsx` → `web/src/pages/sueldos/CategoriasSub.tsx` (sin cambios de contenido)
- Modify: `web/src/pages/vacaciones/VacacionesPage.tsx` (sacar pestaña "Categorías")

**Interfaces:**
- Consumes: `CategoriasSub` tal como está hoy en `web/src/pages/vacaciones/CategoriasSub.tsx` (export `function CategoriasSub()`, sin props) — ver contenido completo más abajo.
- Produces: `export function SueldosPage()` en `web/src/pages/sueldos/SueldosPage.tsx`, consumido por la ruta de la Task 2. Pestaña "Tarifas de viaje" queda con un placeholder `<div className="card">Próximamente.</div>` hasta la Task 4, que la reemplaza por `TarifasViajeSub`.

- [ ] **Step 1: Mover `CategoriasSub.tsx`**

Crear `web/src/pages/sueldos/CategoriasSub.tsx` con exactamente este contenido (idéntico al archivo actual en `web/src/pages/vacaciones/CategoriasSub.tsx`, las rutas de import relativas no cambian porque la profundidad de carpeta es la misma: `web/src/pages/sueldos/` está al mismo nivel que `web/src/pages/vacaciones/`):

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import type { FichadasCategoria } from '../../types';

const CAMPOS_PCT: { key: keyof FormCategoria; label: string }[] = [
  { key: 'pct_jubilacion', label: 'Jubilación %' },
  { key: 'pct_ley19032', label: 'Ley 19032 %' },
  { key: 'pct_obra_social', label: 'Obra Social %' },
  { key: 'pct_ansal', label: 'ANSSAL %' },
  { key: 'pct_cuota_sindical', label: 'Cuota Sindical %' },
  { key: 'pct_seguro_sepelio', label: 'Seguro de Sepelio %' },
];

interface FormCategoria {
  nombre: string;
  plus_vacacional: string;
  divisor_mensual: string;
  pct_jubilacion: string;
  pct_ley19032: string;
  pct_obra_social: string;
  pct_ansal: string;
  pct_cuota_sindical: string;
  pct_seguro_sepelio: string;
}

const CAMPOS_NUMERICOS: (keyof FormCategoria)[] = [
  'plus_vacacional', 'divisor_mensual', 'pct_jubilacion', 'pct_ley19032',
  'pct_obra_social', 'pct_ansal', 'pct_cuota_sindical', 'pct_seguro_sepelio',
];

const FORM_VACIO: FormCategoria = {
  nombre: '', plus_vacacional: '', divisor_mensual: '24',
  pct_jubilacion: '11', pct_ley19032: '3', pct_obra_social: '2.55',
  pct_ansal: '0.45', pct_cuota_sindical: '3', pct_seguro_sepelio: '1.5',
};

export function CategoriasSub() {
  const toast = useToast();
  const confirm = useConfirm();
  const [categorias, setCategorias] = useState<FichadasCategoria[]>([]);
  const [form, setForm] = useState<FormCategoria>(FORM_VACIO);
  const [editandoId, setEditandoId] = useState<string | null>(null);

  async function cargar() {
    try {
      const c = await pb.collection('fichadas_categorias').getFullList<FichadasCategoria>({ sort: 'nombre' });
      setCategorias(c);
    } catch (e) {
      toast('No se pudieron cargar las categorías: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }
  useEffect(() => { cargar(); }, []);

  function construirPayload(): Record<string, number | string> | null {
    const nombre = form.nombre.trim();
    if (!nombre) { toast('Ponele un nombre a la categoría.', 'warn'); return null; }
    const numericos: Record<string, number> = {};
    for (const campo of CAMPOS_NUMERICOS) {
      const txt = form[campo].trim();
      if (!txt) { toast(`Completá el valor de "${campo}".`, 'warn'); return null; }
      const n = Number(txt.replace(',', '.'));
      if (!isFinite(n)) { toast(`Revisá el valor de "${campo}".`, 'warn'); return null; }
      if (campo === 'divisor_mensual' ? n <= 0 : n < 0) { toast(`Revisá el valor de "${campo}".`, 'warn'); return null; }
      numericos[campo] = n;
    }
    return { nombre, ...numericos };
  }

  async function crear() {
    const payload = construirPayload();
    if (!payload) return;
    try {
      await pb.collection('fichadas_categorias').create(payload);
      setForm(FORM_VACIO);
      cargar();
      toast('Categoría creada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  function abrirEdicion(c: FichadasCategoria) {
    setEditandoId(c.id);
    setForm({
      nombre: c.nombre,
      plus_vacacional: String(c.plus_vacacional),
      divisor_mensual: String(c.divisor_mensual),
      pct_jubilacion: String(c.pct_jubilacion),
      pct_ley19032: String(c.pct_ley19032),
      pct_obra_social: String(c.pct_obra_social),
      pct_ansal: String(c.pct_ansal),
      pct_cuota_sindical: String(c.pct_cuota_sindical),
      pct_seguro_sepelio: String(c.pct_seguro_sepelio),
    });
  }

  async function guardarEdicion() {
    if (!editandoId) return;
    const payload = construirPayload();
    if (!payload) return;
    try {
      await pb.collection('fichadas_categorias').update(editandoId, payload);
      setEditandoId(null);
      setForm(FORM_VACIO);
      cargar();
      toast('Categoría actualizada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  function cancelarEdicion() {
    setEditandoId(null);
    setForm(FORM_VACIO);
  }

  async function eliminar(id: string) {
    if (!(await confirm('¿Eliminar esta categoría? Los legajos que la tengan asignada quedan sin categoría.', 'Eliminar categoría'))) return;
    try {
      await pb.collection('fichadas_categorias').delete(id);
      cargar();
      toast('Eliminada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <div className="card">
      <div className="hint">Categorías de convenio — cada una con su Plus Vacacional, divisor y % de descuentos, usados al liquidar vacaciones.</div>
      <h3 style={{ fontSize: 13, color: 'var(--navy)', margin: '14px 0 8px' }}>{editandoId ? 'Editar categoría' : 'Nueva categoría'}</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <div className="field"><label>Nombre</label><input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: Administ 2da" /></div>
        <div className="field"><label>Plus Vacacional ($/día)</label><input value={form.plus_vacacional} onChange={(e) => setForm({ ...form, plus_vacacional: e.target.value })} style={{ width: 110 }} /></div>
        <div className="field"><label>Divisor mensual</label><input value={form.divisor_mensual} onChange={(e) => setForm({ ...form, divisor_mensual: e.target.value })} style={{ width: 90 }} /></div>
        {CAMPOS_PCT.map((c) => (
          <div className="field" key={c.key}>
            <label>{c.label}</label>
            <input value={form[c.key]} onChange={(e) => setForm({ ...form, [c.key]: e.target.value })} style={{ width: 90 }} />
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {editandoId ? (
          <>
            <button onClick={guardarEdicion}>Guardar</button>
            <button className="secondary" onClick={cancelarEdicion}>Cancelar</button>
          </>
        ) : (
          <button onClick={crear}>Crear categoría</button>
        )}
      </div>

      <h3 style={{ fontSize: 13, color: 'var(--navy)', margin: '18px 0 8px' }}>Categorías ({categorias.length})</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Plus Vac.</th><th>Divisor</th><th>Jubil.</th><th>Ley 19032</th><th>Obra Soc.</th><th>ANSSAL</th><th>Sindical</th><th>Sepelio</th><th></th></tr></thead>
          <tbody>
            {categorias.map((c) => (
              <tr key={c.id}>
                <td className="admin-name">{c.nombre}</td>
                <td className="num">{c.plus_vacacional}</td>
                <td className="num">{c.divisor_mensual}</td>
                <td className="num">{c.pct_jubilacion}%</td>
                <td className="num">{c.pct_ley19032}%</td>
                <td className="num">{c.pct_obra_social}%</td>
                <td className="num">{c.pct_ansal}%</td>
                <td className="num">{c.pct_cuota_sindical}%</td>
                <td className="num">{c.pct_seguro_sepelio}%</td>
                <td>
                  <button className="small secondary" onClick={() => abrirEdicion(c)}>Editar</button>
                  <button className="small danger" onClick={() => eliminar(c.id)}>Eliminar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {categorias.length === 0 && <div className="empty" style={{ marginTop: 16 }}>Sin categorías cargadas.</div>}
    </div>
  );
}
```

Después, borrar el archivo viejo:

```bash
git rm web/src/pages/vacaciones/CategoriasSub.tsx
```

- [ ] **Step 2: Sacar la pestaña "Categorías" de `VacacionesPage.tsx`**

Editar `web/src/pages/vacaciones/VacacionesPage.tsx` para que quede así (se saca el import de `CategoriasSub`, el valor `'categorias'` del tipo `Vista`, el botón de esa pestaña, y la rama de render):

```tsx
import { useState } from 'react';
import { AsignarVacacionesSub } from './AsignarVacacionesSub';
import { GruposRestriccionSub } from './GruposRestriccionSub';

type Vista = 'vacaciones' | 'grupos';

export function VacacionesPage() {
  const [vista, setVista] = useState<Vista>('vacaciones');

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Vacaciones</h2>
        <div className="hint">Días por antigüedad, asignación de períodos, liquidación y grupos de restricción — reemplaza los Excel de licencias que arma RRHH a mano.</div>
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className={vista === 'vacaciones' ? 'small' : 'small secondary'} onClick={() => setVista('vacaciones')}>Vacaciones</button>
          <button type="button" className={vista === 'grupos' ? 'small' : 'small secondary'} onClick={() => setVista('grupos')}>Grupos de restricción</button>
        </div>
      </div>

      {vista === 'vacaciones' && <AsignarVacacionesSub />}
      {vista === 'grupos' && <GruposRestriccionSub />}
    </main>
  );
}
```

- [ ] **Step 3: Crear `SueldosPage.tsx`**

Crear `web/src/pages/sueldos/SueldosPage.tsx` (mismo patrón visual que `VacacionesPage.tsx` — pestaña de Tarifas de viaje queda con un placeholder hasta la Task 4):

```tsx
import { useState } from 'react';
import { CategoriasSub } from './CategoriasSub';

type Vista = 'categorias' | 'tarifas';

export function SueldosPage() {
  const [vista, setVista] = useState<Vista>('categorias');

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Sueldos</h2>
        <div className="hint">Categorías de convenio y tarifas de viaje — base para calcular la liquidación mensual de sueldos.</div>
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className={vista === 'categorias' ? 'small' : 'small secondary'} onClick={() => setVista('categorias')}>Categorías de convenio</button>
          <button type="button" className={vista === 'tarifas' ? 'small' : 'small secondary'} onClick={() => setVista('tarifas')}>Tarifas de viaje</button>
        </div>
      </div>

      {vista === 'categorias' && <CategoriasSub />}
      {vista === 'tarifas' && <div className="card">Próximamente.</div>}
    </main>
  );
}
```

- [ ] **Step 4: Build**

```bash
cd web && npm run build
```

Expected: `tsc -b && vite build` limpio, sin errores. Si falla por un import de `CategoriasSub` que quedó apuntando a la ruta vieja en algún otro archivo, buscalo con `grep -rn "vacaciones/CategoriasSub" web/src` y corregilo (no debería haber ninguno — solo `VacacionesPage.tsx` lo importaba, y ya se le sacó el import en el Step 2).

- [ ] **Step 5: Verificación manual**

Con el frontend corriendo contra la instancia de PocketBase de prueba de la Task 1 (`npm run dev` en `web/`, logueado como el admin de prueba):
1. Entrar a Vacaciones → confirmar que ya NO aparece la pestaña "Categorías" (solo "Vacaciones" y "Grupos de restricción").
2. Entrar a Sueldos (nueva entrada del menú, grupo RRHH) → confirmar que aparece con las pestañas "Categorías de convenio" y "Tarifas de viaje".
3. En "Categorías de convenio" confirmar que aparecen las ~25 categorías cargadas por la migración (Conductor de Primera Categoria, etc.), y que se puede editar/crear/borrar una (mismo comportamiento que tenía antes en Vacaciones).
4. "Tarifas de viaje" debe mostrar el placeholder "Próximamente." — se reemplaza en la Task 4.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/sueldos/CategoriasSub.tsx web/src/pages/vacaciones/CategoriasSub.tsx web/src/pages/vacaciones/VacacionesPage.tsx web/src/pages/sueldos/SueldosPage.tsx
git commit -m "feat(sueldos): mudar Categorias de convenio a Sueldos, crear SueldosPage"
```

---

### Task 4: Pantalla "Tarifas de viaje"

**Files:**
- Create: `web/src/pages/sueldos/TarifasViajeSub.tsx`
- Modify: `web/src/types.ts` (agregar tipo `SueldosTarifaViaje`)
- Modify: `web/src/pages/sueldos/SueldosPage.tsx` (reemplazar el placeholder por `<TarifasViajeSub />`)

**Interfaces:**
- Consumes: colección `sueldos_tarifas_viaje` creada en la Task 1 (campos `nombre: string`, `valor: number`).
- Produces: `export function TarifasViajeSub()` sin props, mismo patrón de componente que `CategoriasSub`.

- [ ] **Step 1: Agregar el tipo `SueldosTarifaViaje`**

En `web/src/types.ts`, cerca de `FichadasCategoria` (línea 352-362), agregar:

```typescript
export interface SueldosTarifaViaje extends BaseRecord {
  nombre: string;
  valor: number;
}
```

- [ ] **Step 2: Crear `TarifasViajeSub.tsx`**

Crear `web/src/pages/sueldos/TarifasViajeSub.tsx` — mismo patrón de `CategoriasSub.tsx` pero con 2 campos en vez de 8 (nombre + valor), sin alta de categorías nuevas más allá de lo que ya cargó la migración (el admin puede agregar más filas si hace falta, igual que con Categorías):

```tsx
import { useEffect, useState } from 'react';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { useConfirm } from '../../lib/ConfirmContext';
import type { SueldosTarifaViaje } from '../../types';

interface FormTarifa {
  nombre: string;
  valor: string;
}

const FORM_VACIO: FormTarifa = { nombre: '', valor: '' };

export function TarifasViajeSub() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tarifas, setTarifas] = useState<SueldosTarifaViaje[]>([]);
  const [form, setForm] = useState<FormTarifa>(FORM_VACIO);
  const [editandoId, setEditandoId] = useState<string | null>(null);

  async function cargar() {
    try {
      const t = await pb.collection('sueldos_tarifas_viaje').getFullList<SueldosTarifaViaje>({ sort: 'nombre' });
      setTarifas(t);
    } catch (e) {
      toast('No se pudieron cargar las tarifas de viaje: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }
  useEffect(() => { cargar(); }, []);

  function construirPayload(): Record<string, number | string> | null {
    const nombre = form.nombre.trim();
    if (!nombre) { toast('Ponele un nombre a la tarifa.', 'warn'); return null; }
    const txt = form.valor.trim();
    if (!txt) { toast('Completá el valor.', 'warn'); return null; }
    const n = Number(txt.replace(',', '.'));
    if (!isFinite(n) || n < 0) { toast('Revisá el valor.', 'warn'); return null; }
    return { nombre, valor: n };
  }

  async function crear() {
    const payload = construirPayload();
    if (!payload) return;
    try {
      await pb.collection('sueldos_tarifas_viaje').create(payload);
      setForm(FORM_VACIO);
      cargar();
      toast('Tarifa creada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  function abrirEdicion(t: SueldosTarifaViaje) {
    setEditandoId(t.id);
    setForm({ nombre: t.nombre, valor: String(t.valor) });
  }

  async function guardarEdicion() {
    if (!editandoId) return;
    const payload = construirPayload();
    if (!payload) return;
    try {
      await pb.collection('sueldos_tarifas_viaje').update(editandoId, payload);
      setEditandoId(null);
      setForm(FORM_VACIO);
      cargar();
      toast('Tarifa actualizada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  function cancelarEdicion() {
    setEditandoId(null);
    setForm(FORM_VACIO);
  }

  async function eliminar(id: string) {
    if (!(await confirm('¿Eliminar esta tarifa de viaje?', 'Eliminar tarifa'))) return;
    try {
      await pb.collection('sueldos_tarifas_viaje').delete(id);
      cargar();
      toast('Eliminada.', 'ok');
    } catch (e) {
      toast('Error: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  return (
    <div className="card">
      <div className="hint">Tarifas de viaje — valores que no dependen de la categoría del chofer (se actualizan con cada aumento de la escala).</div>
      <h3 style={{ fontSize: 13, color: 'var(--navy)', margin: '14px 0 8px' }}>{editandoId ? 'Editar tarifa' : 'Nueva tarifa'}</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <div className="field"><label>Nombre</label><input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: Cruce de frontera" style={{ width: 280 }} /></div>
        <div className="field"><label>Valor ($)</label><input value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} style={{ width: 110 }} /></div>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {editandoId ? (
          <>
            <button onClick={guardarEdicion}>Guardar</button>
            <button className="secondary" onClick={cancelarEdicion}>Cancelar</button>
          </>
        ) : (
          <button onClick={crear}>Crear tarifa</button>
        )}
      </div>

      <h3 style={{ fontSize: 13, color: 'var(--navy)', margin: '18px 0 8px' }}>Tarifas ({tarifas.length})</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Valor</th><th></th></tr></thead>
          <tbody>
            {tarifas.map((t) => (
              <tr key={t.id}>
                <td className="admin-name">{t.nombre}</td>
                <td className="num">{t.valor}</td>
                <td>
                  <button className="small secondary" onClick={() => abrirEdicion(t)}>Editar</button>
                  <button className="small danger" onClick={() => eliminar(t.id)}>Eliminar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tarifas.length === 0 && <div className="empty" style={{ marginTop: 16 }}>Sin tarifas cargadas.</div>}
    </div>
  );
}
```

- [ ] **Step 3: Conectar la pestaña en `SueldosPage.tsx`**

En `web/src/pages/sueldos/SueldosPage.tsx`, agregar el import y reemplazar el placeholder:

```tsx
import { useState } from 'react';
import { CategoriasSub } from './CategoriasSub';
import { TarifasViajeSub } from './TarifasViajeSub';

type Vista = 'categorias' | 'tarifas';

export function SueldosPage() {
  const [vista, setVista] = useState<Vista>('categorias');

  return (
    <main>
      <div className="card">
        <h2 style={{ margin: 0 }}>Sueldos</h2>
        <div className="hint">Categorías de convenio y tarifas de viaje — base para calcular la liquidación mensual de sueldos.</div>
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className={vista === 'categorias' ? 'small' : 'small secondary'} onClick={() => setVista('categorias')}>Categorías de convenio</button>
          <button type="button" className={vista === 'tarifas' ? 'small' : 'small secondary'} onClick={() => setVista('tarifas')}>Tarifas de viaje</button>
        </div>
      </div>

      {vista === 'categorias' && <CategoriasSub />}
      {vista === 'tarifas' && <TarifasViajeSub />}
    </main>
  );
}
```

- [ ] **Step 4: Build**

```bash
cd web && npm run build
```

Expected: limpio, sin errores de TypeScript.

- [ ] **Step 5: Verificación manual**

Con el frontend corriendo contra la instancia de prueba:
1. Entrar a Sueldos → "Tarifas de viaje" → confirmar que aparecen las 8 filas cargadas por la migración (Control Carga y Descarga $47.720,58, Kilometros recorridos $91,625, etc., y las 2 de "FALTA CONFIRMAR VALOR" en $0).
2. Crear una tarifa nueva de prueba, editarla, borrarla — confirmar que cada paso funciona y refresca la tabla.
3. Deslogueate y entrá con el usuario de prueba `prueba_vacaciones@test.local` (`modulos: ["vacaciones"]`, de la Task 1) → confirmar que el módulo "Sueldos" NO aparece en el menú lateral.
4. Entrá con el usuario de prueba `prueba_sueldos@test.local` (`modulos: ["sueldos"]`) → confirmar que SÍ aparece "Sueldos" en el menú, que puede editar Categorías y Tarifas de viaje, y que los demás módulos RRHH (Fichadas, Personal, Vacaciones, Reportes) NO aparecen para este usuario (porque no tiene esos módulos asignados).

- [ ] **Step 6: Commit**

```bash
git add web/src/types.ts web/src/pages/sueldos/TarifasViajeSub.tsx web/src/pages/sueldos/SueldosPage.tsx
git commit -m "feat(sueldos): pantalla Tarifas de viaje"
```

---

## Cierre

Después de la Task 4: build final (`cd web && npm run build`) limpio, revisar que no quedó nada sin commitear (`git status`), y ofrecer el push a staging siguiendo el mismo patrón de confirmación explícita usado en el resto de esta sesión. Recordar mencionar al usuario:
- Que nadie recibe el módulo `sueldos` automáticamente — hay que asignarlo a mano en Administración → Usuarios.
- Que las tarifas "Aguas y Gaseosas" y "Feriados" quedaron en $0 a propósito, pendientes de confirmar.
- Que este es el sub-proyecto 1 de 4 (quedan: cruce con satelital, conectar con Planilla Choferes para la carga de novedades, y el cálculo de liquidación mensual).

## Ejecución

Plan completo y guardado en `docs/superpowers/plans/2026-11-13-sueldos-categorias-ampliadas.md`. Dos opciones de ejecución:

**1. Subagent-Driven (recomendado)** - despacho un subagente nuevo por tarea, reviso entre tareas, iteración rápida.

**2. Inline Execution** - ejecuto las tareas en esta misma sesión con executing-plans, por lotes con checkpoints.

¿Cuál preferís?
