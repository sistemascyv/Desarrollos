# Fixes de Permisos (hallazgos del Megatest) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corregir 3 bugs de permisos ya diagnosticados en PocketBase (Cotizador sin acceso de lectura al Cuadro Tarifario; `usuarios.listRule` abierto a cualquier autenticado; `reportes_archivo` sin separación por `tipo` entre `panel_cubiertas` y `consumo_combustible`), cada uno vía una migración nueva que solo cambia reglas de colección.

**Architecture:** 3 migraciones independientes, cada una `dao.findCollectionByNameOrId(...)` + reasignar `listRule`/`viewRule`/`createRule` según el fix + `dao.saveCollection(...)`. Ningún cambio de schema, ningún cambio de `pb_hooks/`, ningún cambio de frontend.

**Tech Stack:** PocketBase (migraciones JS a mano, patrón `Dao`/`Collection`).

## Global Constraints

- Ninguna tarea toca `createRule`/`updateRule`/`deleteRule` salvo donde se indique explícitamente (Fix 3 sí toca `createRule`).
- Cada migración debe ser reversible al valor EXACTO que la colección tiene hoy (confirmado leyendo el código real, no supuesto) — las down-migrations de este plan ya están escritas con el texto real vigente, verificado línea por línea contra las migraciones existentes.
- Verificación de cada tarea: (1) offline con `migrate up` contra una copia temporal de `pb_migrations/` + sqlite, confirmando el texto exacto de la regla nueva; (2) en vivo contra staging real (ya usado extensamente en esta sesión), creando un usuario de prueba descartable con prefijo `test_fix_<n>_`, reproduciendo el caso que antes fallaba (ahora debe funcionar) y el caso que antes estaba mal expuesto (ahora debe ser rechazado), y borrando todo al final.
- Acceso a staging: credenciales SSH en `scripts/.env` (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` — si faltan, defaults `DEPLOY_USER=ubuntu`, `DEPLOY_SSH_KEY=$HOME/.ssh/cyv_deploy_new`). La instancia de test corre en el servidor remoto en `http://127.0.0.1:8091` (solo vía SSH). Base sqlite: `/home/ubuntu/pocketbase-test/pb_data/data.db`.
- **El SQL para crear/borrar usuarios de prueba en el sqlite remoto NUNCA va inline en el comando ssh** — los `$`/comillas/backslashes se corrompen al pasar por capas de shell anidadas (confirmado varias veces en esta sesión). Escribir el SQL a un archivo local, transferirlo con `scp -i "$KEY" archivo.sql "$USER@$HOST:/tmp/archivo.sql"`, ejecutarlo con `ssh ... "sudo sqlite3 /home/ubuntu/pocketbase-test/pb_data/data.db < /tmp/archivo.sql; rm -f /tmp/archivo.sql"`.
- Hash bcrypt ya generado para la contraseña de prueba `TestPass123!` (reusar siempre este mismo hash, no generar uno nuevo): `$2b$10$7MEmcSVEb9Gt2HjOdvEglO3SCFds1DIHlSsfLitrnZGyod8/tSqZq`. Tabla `usuarios`, columnas: `id, created, updated, email, emailVisibility, username, passwordHash, tokenKey, verified, activo, nombre, rol, modulos, sucursal, lastLoginAlertSentAt, lastResetSentAt, lastVerificationSentAt`. `modulos` es JSON (array de strings). `tokenKey`: cualquier string random de 40+ caracteres.
- Login real vía API: `POST http://127.0.0.1:8091/api/collections/usuarios/auth-with-password` con `{"identity":"...","password":"TestPass123!"}` → `{"token":"..."}`.
- Nunca modificar ni borrar un dato real preexistente (usuarios reales, filas reales del cuadro tarifario, reportes reales) — solo crear y borrar datos de prueba propios, con el prefijo indicado en cada tarea.

---

### Task 1: Cotizador puede leer el Cuadro Tarifario

**Files:**
- Create: `pb_migrations/1789660000_cotizador_lee_cuadro_tarifario.js`

**Interfaces:**
- Produces: `listRule`/`viewRule` nuevas en las colecciones `cuadro_tarifario` (id `cuadrotarifa01`, confirmado en `pb_migrations/1789230000_created_cuadro_tarifario.js:11`) y `cuadro_tarifario_minimos` (id `ctfminimos0001`, confirmado en `pb_migrations/1789260000_created_cuadro_tarifario_minimos.js:12`). El código usa `findCollectionByNameOrId` por nombre en ambos casos.

- [ ] **Step 1: Escribir la migración**

```javascript
/// <reference path="../pb_data/types.d.ts" />
// El Cotizador (modulo "cotizador") lee cuadro_tarifario y
// cuadro_tarifario_minimos directo desde el frontend
// (CotizadorPage.tsx) para calcular tarifas, pero el listRule/viewRule
// de ambas colecciones solo admitia el modulo "cuadro_tarifario" --
// nunca se actualizo cuando "cotizador" se separo como modulo propio
// (ver 1789300000_cotizador_modulo_propio.js, que actualizo
// cotizaciones/cotizacion_items pero no estas dos). Un usuario con
// SOLO "cotizador" (sin "cuadro_tarifario") recibia 200 OK + 0 filas
// en ambas, en silencio -- confirmado en vivo durante un audit de
// permisos de esta sesion. Ninguna de las dos colecciones tiene campo
// sucursal (son tablas globales), asi que no hace falta ningun filtro
// adicional. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cuadro_tarifario" || @request.auth.modulos ~ "cotizador")';

  const cuadro = dao.findCollectionByNameOrId('cuadro_tarifario');
  cuadro.listRule = regla;
  cuadro.viewRule = regla;
  dao.saveCollection(cuadro);

  const minimos = dao.findCollectionByNameOrId('cuadro_tarifario_minimos');
  minimos.listRule = regla;
  minimos.viewRule = regla;
  dao.saveCollection(minimos);

  return null;
}, (db) => {
  const dao = new Dao(db);
  const reglaVieja = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ~ "cuadro_tarifario")';

  const cuadro = dao.findCollectionByNameOrId('cuadro_tarifario');
  cuadro.listRule = reglaVieja;
  cuadro.viewRule = reglaVieja;
  dao.saveCollection(cuadro);

  const minimos = dao.findCollectionByNameOrId('cuadro_tarifario_minimos');
  minimos.listRule = reglaVieja;
  minimos.viewRule = reglaVieja;
  dao.saveCollection(minimos);

  return null;
})
```

- [ ] **Step 2: Verificar offline con `migrate up`**

```bash
mkdir -p /tmp/pb-verif-fix1/pb_migrations
cp pb_migrations/*.js /tmp/pb-verif-fix1/pb_migrations/
cp -r pb_hooks /tmp/pb-verif-fix1/pb_hooks
cd /tmp/pb-verif-fix1
./pocketbase.exe migrate up
```
Expected: todas las migraciones corren sin error, incluyendo `1789660000_cotizador_lee_cuadro_tarifario.js`.

```bash
python3 -I -c "
import sqlite3
con = sqlite3.connect('/tmp/pb-verif-fix1/pb_data/data.db')
for row in con.execute(\"select name, listRule, viewRule from _collections where name in ('cuadro_tarifario','cuadro_tarifario_minimos')\"):
    print(row)
"
```
Expected: ambas filas con la regla nueva exacta (con `cotizador` incluido).

- [ ] **Step 3: Verificar en vivo contra staging**

Crear un archivo local `fix1_setup.sql`:
```sql
INSERT INTO usuarios (id, created, updated, email, emailVisibility, username, passwordHash, tokenKey, verified, activo, nombre, rol, modulos, sucursal, lastLoginAlertSentAt, lastResetSentAt, lastVerificationSentAt)
VALUES ('test_fix_1_cotiz_01', datetime('now'), datetime('now'), '', 0, 'test_fix_1_cotiz', '$2b$10$7MEmcSVEb9Gt2HjOdvEglO3SCFds1DIHlSsfLitrnZGyod8/tSqZq', 'tkfix1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 1, 'Test Fix1 Cotizador', '', '["cotizador"]', 'san_francisco', '', '', '');
```
Transferirlo y ejecutarlo contra `pocketbase-test/pb_data/data.db` (ver Global Constraints para el patrón scp+ssh exacto).

Luego, desde el servidor remoto (vía ssh):
```bash
TOKEN=$(curl -s -X POST "http://127.0.0.1:8091/api/collections/usuarios/auth-with-password" -H "Content-Type: application/json" -d '{"identity":"test_fix_1_cotiz","password":"TestPass123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
curl -s "http://127.0.0.1:8091/api/collections/cuadro_tarifario/records?perPage=1" -H "Authorization: Bearer $TOKEN"
curl -s "http://127.0.0.1:8091/api/collections/cuadro_tarifario_minimos/records?perPage=1" -H "Authorization: Bearer $TOKEN"
```
Expected: ambas responden `totalItems` > 0 (antes del fix, daban 0). Confirmar además que el despliegue de esta migración a staging ya ocurrió antes de probar (la migración no se aplica sola, necesita el ciclo normal de deploy -- si todavía no se desplegó, documentarlo en el reporte y limitarse a la verificación offline del Step 2, dejando la verificación en vivo pendiente del deploy).

Limpiar: borrar `test_fix_1_cotiz` de `usuarios` (archivo `fix1_cleanup.sql` con `DELETE FROM usuarios WHERE username = 'test_fix_1_cotiz';`), transferir y ejecutar igual que el setup. Confirmar con un `SELECT count(*)` que quedó en 0.

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789660000_cotizador_lee_cuadro_tarifario.js
git commit -m "fix(cotizador): permitir lectura de cuadro_tarifario al modulo cotizador

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 2: `usuarios.listRule` acotado a admin

**Files:**
- Create: `pb_migrations/1789670000_usuarios_listrule_admin.js`

**Interfaces:**
- Produces: `listRule` nueva en la colección `usuarios` (id `tjsyat03iwz89tz`, confirmado en `pb_migrations/1787937728_created_usuarios.js:4`).
- Consumes (solo para confirmar que el fix no rompe nada — no se modifica código): `web/src/pages/admin/UsuariosTab.tsx:36` (`pb.collection('usuarios').getFullList(...)`, la única pantalla que lista usuarios, vive dentro de `AdminPage` gateada por `<RequireAdmin>` en `web/src/App.tsx:266-268`) y `web/src/lib/AuthContext.tsx:72` (`pb.collection('usuarios').getOne(id)`, usa `viewRule` no `listRule` — no se ve afectado por este fix).

- [ ] **Step 1: Escribir la migración**

El `listRule` real vigente hoy (confirmado en `pb_migrations/1787937728_created_usuarios.js:53`, nunca modificado por ninguna migración posterior) es `@request.auth.id != ""` — cualquier usuario autenticado, sin ninguna restricción de rol ni módulo. Esto permite a cualquier usuario logueado listar nombre+rol+módulos+email de los 18 usuarios reales — confirmado en vivo durante un audit de permisos de esta sesión. La única pantalla que lista usuarios (`UsuariosTab.tsx`) ya está gateada por `RequireAdmin` en el router, así que acotar el `listRule` a admin-only no rompe ninguna pantalla existente.

```javascript
/// <reference path="../pb_data/types.d.ts" />
// usuarios.listRule dejaba que cualquier usuario autenticado, sin
// ningun modulo ni rol, listara nombre+rol+modulos+email de los 18
// usuarios reales via GET /api/collections/usuarios/records --
// confirmado en vivo durante un audit de permisos de esta sesion.
// viewRule/createRule/updateRule/deleteRule ya estaban bien acotados
// (self-or-admin / admin-only); solo listRule quedaba abierto. La
// unica pantalla que lista usuarios (UsuariosTab.tsx) ya esta gateada
// por RequireAdmin en App.tsx, asi que ningun flujo real depende de
// que un no-admin pueda listar usuarios. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('usuarios');
  collection.listRule = '@request.auth.rol = "admin"';
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('usuarios');
  collection.listRule = '@request.auth.id != ""';
  return dao.saveCollection(collection);
})
```

- [ ] **Step 2: Verificar offline con `migrate up`**

```bash
mkdir -p /tmp/pb-verif-fix2/pb_migrations
cp pb_migrations/*.js /tmp/pb-verif-fix2/pb_migrations/
cp -r pb_hooks /tmp/pb-verif-fix2/pb_hooks
cd /tmp/pb-verif-fix2
./pocketbase.exe migrate up
```
Expected: todas las migraciones corren sin error.

```bash
python3 -I -c "
import sqlite3
con = sqlite3.connect('/tmp/pb-verif-fix2/pb_data/data.db')
print(con.execute(\"select listRule, viewRule from _collections where name='usuarios'\").fetchone())
"
```
Expected: `listRule` = `'@request.auth.rol = \"admin\"'`, `viewRule` sin cambios (`@request.auth.id != "" && (@request.auth.id = id || @request.auth.rol = "admin")`).

- [ ] **Step 3: Verificar en vivo contra staging**

Archivo local `fix2_setup.sql`:
```sql
INSERT INTO usuarios (id, created, updated, email, emailVisibility, username, passwordHash, tokenKey, verified, activo, nombre, rol, modulos, sucursal, lastLoginAlertSentAt, lastResetSentAt, lastVerificationSentAt)
VALUES ('test_fix_2_noadm01', datetime('now'), datetime('now'), '', 0, 'test_fix_2_noadm', '$2b$10$7MEmcSVEb9Gt2HjOdvEglO3SCFds1DIHlSsfLitrnZGyod8/tSqZq', 'tkfix2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 1, 'Test Fix2 No Admin', '', '[]', 'san_francisco', '', '', '');
```
Transferir y ejecutar.

Desde el servidor remoto:
```bash
TOKEN=$(curl -s -X POST "http://127.0.0.1:8091/api/collections/usuarios/auth-with-password" -H "Content-Type: application/json" -d '{"identity":"test_fix_2_noadm","password":"TestPass123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
curl -s -o /dev/null -w "list status=%{http_code}\n" "http://127.0.0.1:8091/api/collections/usuarios/records" -H "Authorization: Bearer $TOKEN"
curl -s "http://127.0.0.1:8091/api/collections/usuarios/records/test_fix_2_noadm01" -H "Authorization: Bearer $TOKEN"
```
Expected: el primer `curl` (list) da 400 (regla no cumplida — comportamiento estándar de PocketBase al denegar por `listRule` no satisfecho) en vez del 200+18 filas de antes del fix; el segundo (`getOne` sobre sí mismo, usa `viewRule`) sigue devolviendo 200 con su propio registro, confirmando que el self-view no se rompió.

Limpiar: `DELETE FROM usuarios WHERE username = 'test_fix_2_noadm';` vía archivo + scp + ssh, confirmar con `SELECT count(*)` = 0.

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789670000_usuarios_listrule_admin.js
git commit -m "fix(usuarios): acotar listRule a admin, evita listado abierto de cuentas

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```

---

### Task 3: `reportes_archivo` separado por `tipo` según módulo

**Files:**
- Create: `pb_migrations/1789680000_reportes_archivo_tipo_por_modulo.js`

**Interfaces:**
- Produces: `listRule`/`viewRule`/`createRule` nuevas en la colección `reportes_archivo` (id `repflota0001hist`, confirmado en `pb_migrations/1788700000_created_reportes_archivo.js:4`). Campo `tipo` (select, valores exactos `"combustible"` | `"cubiertas"`, confirmado en esa misma migración, líneas 13-22).

- [ ] **Step 1: Escribir la migración**

El criterio actual (confirmado en `pb_migrations/1788700000_created_reportes_archivo.js:68-70`, nunca modificado por ninguna migración posterior) usa el operador `?=` sobre el campo JSON `modulos` en vez de `~` (el patrón ya establecido y probado en el resto del proyecto para ese tipo de campo — `control_cheques` tuvo este mismo bug de operador hace tiempo y se corrigió a `~`). Además, ninguna de las tres reglas filtra por `tipo`, así que un usuario con cualquiera de los dos módulos (`consumo_combustible` o `panel_cubiertas`) puede leer y crear registros del OTRO tipo también — confirmado en vivo durante un audit de permisos de esta sesión.

```javascript
/// <reference path="../pb_data/types.d.ts" />
// reportes_archivo es compartida por dos modulos distintos via el
// campo "tipo" ("combustible" | "cubiertas"), pero listRule/viewRule/
// createRule dejaban que un usuario con CUALQUIERA de los dos modulos
// leyera/creara registros de AMBOS tipos -- el filtro por tipo era
// solo de la UI, no de la regla de PocketBase. Confirmado en vivo
// durante un audit de permisos de esta sesion. Se aprovecha este fix
// para pasar el operador sobre el campo JSON modulos de "?=" a "~"
// (patron ya establecido en el resto del proyecto -- control_cheques
// tuvo este mismo bug de operador hace tiempo). updateRule (ya null)
// y deleteRule (ya admin-only) no se tocan. Ver
// docs/superpowers/specs/2026-12-04-fixes-permisos-megatest-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('reportes_archivo');
  const regla = '@request.auth.id != "" && (@request.auth.rol = "admin" || (@request.auth.modulos ~ "consumo_combustible" && tipo = "combustible") || (@request.auth.modulos ~ "panel_cubiertas" && tipo = "cubiertas"))';
  collection.listRule = regla;
  collection.viewRule = regla;
  collection.createRule = regla;
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('reportes_archivo');
  const reglaVieja = '@request.auth.id != "" && (@request.auth.rol = "admin" || @request.auth.modulos ?= "consumo_combustible" || @request.auth.modulos ?= "panel_cubiertas")';
  collection.listRule = reglaVieja;
  collection.viewRule = reglaVieja;
  collection.createRule = reglaVieja;
  return dao.saveCollection(collection);
})
```

- [ ] **Step 2: Verificar offline con `migrate up`**

```bash
mkdir -p /tmp/pb-verif-fix3/pb_migrations
cp pb_migrations/*.js /tmp/pb-verif-fix3/pb_migrations/
cp -r pb_hooks /tmp/pb-verif-fix3/pb_hooks
cd /tmp/pb-verif-fix3
./pocketbase.exe migrate up
```
Expected: todas las migraciones corren sin error.

```bash
python3 -I -c "
import sqlite3
con = sqlite3.connect('/tmp/pb-verif-fix3/pb_data/data.db')
print(con.execute(\"select listRule, viewRule, createRule, updateRule, deleteRule from _collections where name='reportes_archivo'\").fetchone())
"
```
Expected: `listRule`/`viewRule`/`createRule` idénticas, con `~` y la condición de `tipo`; `updateRule` sigue `None`; `deleteRule` sigue `'@request.auth.rol = "admin"'`.

- [ ] **Step 3: Verificar en vivo contra staging**

Archivo local `fix3_setup.sql` (dos usuarios de prueba, uno por módulo):
```sql
INSERT INTO usuarios (id, created, updated, email, emailVisibility, username, passwordHash, tokenKey, verified, activo, nombre, rol, modulos, sucursal, lastLoginAlertSentAt, lastResetSentAt, lastVerificationSentAt)
VALUES ('test_fix_3_comb001', datetime('now'), datetime('now'), '', 0, 'test_fix_3_comb', '$2b$10$7MEmcSVEb9Gt2HjOdvEglO3SCFds1DIHlSsfLitrnZGyod8/tSqZq', 'tkfix3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 1, 'Test Fix3 Combustible', '', '["consumo_combustible"]', 'san_francisco', '', '', '');

INSERT INTO usuarios (id, created, updated, email, emailVisibility, username, passwordHash, tokenKey, verified, activo, nombre, rol, modulos, sucursal, lastLoginAlertSentAt, lastResetSentAt, lastVerificationSentAt)
VALUES ('test_fix_3_cub0001', datetime('now'), datetime('now'), '', 0, 'test_fix_3_cub', '$2b$10$7MEmcSVEb9Gt2HjOdvEglO3SCFds1DIHlSsfLitrnZGyod8/tSqZq', 'tkfix3bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 1, 1, 'Test Fix3 Cubiertas', '', '["panel_cubiertas"]', 'san_francisco', '', '', '');
```
Transferir y ejecutar.

Desde el servidor remoto:
```bash
TOKEN_COMB=$(curl -s -X POST "http://127.0.0.1:8091/api/collections/usuarios/auth-with-password" -H "Content-Type: application/json" -d '{"identity":"test_fix_3_comb","password":"TestPass123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
TOKEN_CUB=$(curl -s -X POST "http://127.0.0.1:8091/api/collections/usuarios/auth-with-password" -H "Content-Type: application/json" -d '{"identity":"test_fix_3_cub","password":"TestPass123!"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")

echo "--- combustible lee solo combustible ---"
curl -s -G "http://127.0.0.1:8091/api/collections/reportes_archivo/records" -H "Authorization: Bearer $TOKEN_COMB" --data-urlencode 'filter=tipo="cubiertas"'
echo "--- cubiertas lee solo cubiertas ---"
curl -s -G "http://127.0.0.1:8091/api/collections/reportes_archivo/records" -H "Authorization: Bearer $TOKEN_CUB" --data-urlencode 'filter=tipo="combustible"'
```
Expected: ambas respuestas dan `totalItems: 0` (antes del fix, el usuario de `consumo_combustible` veía los reportes `tipo=cubiertas` reales y viceversa). Confirmar también el caso positivo (cada usuario SÍ ve los reportes de su propio tipo, si existen datos reales de ese tipo en staging) con el mismo patrón de `curl` sin el filtro cruzado.

Limpiar: `DELETE FROM usuarios WHERE username IN ('test_fix_3_comb', 'test_fix_3_cub');` vía archivo + scp + ssh, confirmar con `SELECT count(*)` = 0.

- [ ] **Step 4: Commit**

```bash
git add pb_migrations/1789680000_reportes_archivo_tipo_por_modulo.js
git commit -m "fix(reportes-archivo): separar lectura/creacion por tipo segun modulo

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
```
