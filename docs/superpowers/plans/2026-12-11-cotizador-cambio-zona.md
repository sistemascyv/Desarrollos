# Cotizador: cargo "Cambio de Zona" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar un cargo opcional "Cambio de Zona" al Cotizador, análogo a "Seguro" (checkbox + % editable), pero destildado por defecto, calculado sobre el Sub-Total, con 30% precargado.

**Architecture:** Migración PocketBase agrega 3 campos a `cotizaciones`. El motor de cálculo (`cotizadorMotor.ts`) gana un parámetro más. El formulario y la impresión lo muestran igual que los cargos existentes (Seguro/Contra Reembolso/Taxi-Flet). Spec completo en `docs/superpowers/specs/2026-12-11-cotizador-cambio-zona-design.md`.

**Tech Stack:** PocketBase (migraciones JS), React + TypeScript (web/src/pages/tarifas/).

## Global Constraints

- El cargo es 100% manual (no depende de tráfico/categoría/cliente) — un checkbox que el operador tilda caso por caso.
- Arranca **destildado** por defecto (a diferencia de Seguro, que arranca tildado).
- El % se calcula sobre el **Sub-Total** (no sobre el Valor Declarado total, que es lo que usa Seguro).
- % por defecto al tildar: **30**.
- El monto paga IVA 21% junto con el resto (se suma a `netoGravado`, mismo criterio que Seguro/Recargo/Contra Reembolso/Taxi-Flet).
- No hay tests automatizados de `cotizadorMotor.ts` hoy — no se agrega cobertura nueva; verificación visual.

---

### Task 1: Migración — campos nuevos en `cotizaciones`

**Files:**
- Create: `pb_migrations/1789720000_cotizaciones_cambio_zona.js`

**Interfaces:**
- Consumes: nada.
- Produce: 3 campos nuevos en la colección `cotizaciones` (id `cotizaciones01`) que la Task 2 va a leer/escribir vía la API REST de PocketBase: `cambio_zona_activo` (bool), `cambio_zona_porcentaje` (number), `cambio_zona` (number).

- [ ] **Step 1: Crear la migración**

Copiar el patrón ya usado en `pb_migrations/1789690000_clientes_cuit.js` (mismo repo, migración más reciente que agrega campos a una colección existente vía `Dao`/`SchemaField`). Contenido completo de `pb_migrations/1789720000_cotizaciones_cambio_zona.js`:

```js
/// <reference path="../pb_data/types.d.ts" />
// Cotizador: cargo opcional "Cambio de Zona" (checkbox + % editable,
// analogo a Seguro pero destildado por defecto y calculado sobre el
// Sub-Total en vez del Valor Declarado). Ver
// docs/superpowers/specs/2026-12-11-cotizador-cambio-zona-design.md.
migrate((db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cotizaciones01');
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzonact1', name: 'cambio_zona_activo', type: 'bool',
    required: false, presentable: false, unique: false, options: {},
  }));
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzonap01', name: 'cambio_zona_porcentaje', type: 'number',
    required: false, presentable: false, unique: false,
    options: { min: 0, max: null, noDecimal: false },
  }));
  collection.schema.addField(new SchemaField({
    system: false, id: 'cot0camzona001', name: 'cambio_zona', type: 'number',
    required: false, presentable: false, unique: false,
    options: { min: 0, max: null, noDecimal: false },
  }));
  return dao.saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId('cotizaciones01');
  collection.schema.removeField('cot0camzonact1');
  collection.schema.removeField('cot0camzonap01');
  collection.schema.removeField('cot0camzona001');
  return dao.saveCollection(collection);
})
```

- [ ] **Step 2: Verificar la migración offline**

Si el proyecto tiene un flujo documentado de probar migraciones con un PocketBase temporal + sqlite (buscar en reportes anteriores bajo `.superpowers/sdd/` o en `docs/superpowers/plans/` alguna tarea de migración previa, ej. las de la feature CUIT/ARCA, para repetir el mismo comando `migrate up` contra una copia temporal de la base). Si no se encuentra un binario de PocketBase disponible localmente, verificar al menos que el archivo es JS válido:

Run: `cd pb_migrations && node --check 1789720000_cotizaciones_cambio_zona.js`
Expected: sin salida (significa que el archivo parsea sin errores de sintaxis).

- [ ] **Step 3: Commit**

```bash
git add pb_migrations/1789720000_cotizaciones_cambio_zona.js
git commit -m "feat(cotizador): migracion para el cargo Cambio de Zona"
```

---

### Task 2: Motor de cálculo + formulario + impresión

**Files:**
- Modify: `web/src/types.ts` (interface `Cotizacion`)
- Modify: `web/src/pages/tarifas/cotizadorMotor.ts` (`TotalesCotizacion`, `calcularTotales`)
- Modify: `web/src/pages/tarifas/CotizadorPage.tsx`
- Modify: `web/src/pages/tarifas/CotizacionImprimirPage.tsx`

**Interfaces:**
- Consumes: los 3 campos de `cotizaciones` que produjo la Task 1 (`cambio_zona_activo`, `cambio_zona_porcentaje`, `cambio_zona`) — esta tarea asume que ya existen en el schema real contra el que corre `npm run dev`/`build` (si el entorno de desarrollo apunta a una base sin la migración de la Task 1 aplicada, los `create()`/lecturas van a fallar en runtime, no en build — avisar si pasa, no es un bug de esta tarea).
- Produce: nada que otra tarea consuma — es la última tarea del plan.

- [ ] **Step 1: `web/src/types.ts` — agregar los campos a `Cotizacion`**

Ubicar la interface `Cotizacion` (busca `seguro_activo: boolean;`). Justo después de esa línea y antes de `contra_reembolso: number;`, agregar:

```ts
  cambio_zona_activo: boolean;
  cambio_zona_porcentaje: number;
  cambio_zona: number;
```

Dejando el bloque así (antes/después, para ubicarlo exacto):

Antes:
```ts
  seguro_activo: boolean;
  seguro_porcentaje: number;
  contra_reembolso: number;
```

Después:
```ts
  seguro_activo: boolean;
  seguro_porcentaje: number;
  cambio_zona_activo: boolean;
  cambio_zona_porcentaje: number;
  cambio_zona: number;
  contra_reembolso: number;
```

- [ ] **Step 2: `cotizadorMotor.ts` — sumar `cambioZona` al cálculo**

Reemplazar (líneas 95-120 actuales):

```ts
export interface TotalesCotizacion {
  subTotal: number;
  recargo: number;
  seguro: number;
  netoGravado: number;
  iva: number;
  total: number;
}

export function calcularTotales(params: {
  totalesItems: number[];
  valorDeclaradoTotal: number;
  minimoAplicable: number;
  seguroActivo: boolean;
  seguroPorcentaje: number;
  contraReembolso: number;
  taxiFlet: number;
}): TotalesCotizacion {
  const subTotal = redondear2(params.totalesItems.reduce((a, b) => a + b, 0));
  const recargo = redondear2(Math.max(0, params.minimoAplicable - subTotal));
  const seguro = redondear2(params.seguroActivo ? params.valorDeclaradoTotal * (params.seguroPorcentaje / 100) : 0);
  const netoGravado = redondear2(subTotal + recargo + seguro + params.contraReembolso + params.taxiFlet);
  const iva = redondear2(netoGravado * 0.21);
  const total = redondear2(netoGravado + iva);
  return { subTotal, recargo, seguro, netoGravado, iva, total };
}
```

por:

```ts
export interface TotalesCotizacion {
  subTotal: number;
  recargo: number;
  seguro: number;
  cambioZona: number;
  netoGravado: number;
  iva: number;
  total: number;
}

export function calcularTotales(params: {
  totalesItems: number[];
  valorDeclaradoTotal: number;
  minimoAplicable: number;
  seguroActivo: boolean;
  seguroPorcentaje: number;
  cambioZonaActivo: boolean;
  cambioZonaPorcentaje: number;
  contraReembolso: number;
  taxiFlet: number;
}): TotalesCotizacion {
  const subTotal = redondear2(params.totalesItems.reduce((a, b) => a + b, 0));
  const recargo = redondear2(Math.max(0, params.minimoAplicable - subTotal));
  const seguro = redondear2(params.seguroActivo ? params.valorDeclaradoTotal * (params.seguroPorcentaje / 100) : 0);
  const cambioZona = redondear2(params.cambioZonaActivo ? subTotal * (params.cambioZonaPorcentaje / 100) : 0);
  const netoGravado = redondear2(subTotal + recargo + seguro + cambioZona + params.contraReembolso + params.taxiFlet);
  const iva = redondear2(netoGravado * 0.21);
  const total = redondear2(netoGravado + iva);
  return { subTotal, recargo, seguro, cambioZona, netoGravado, iva, total };
}
```

- [ ] **Step 3: `CotizadorPage.tsx` — nuevo estado**

Ubicar (cerca de la línea 122):

```ts
  const [seguroActivo, setSeguroActivo] = useState(true);
  const [seguroPorcentaje, setSeguroPorcentaje] = useState('0.7');
```

Agregar justo después:

```ts
  const [cambioZonaActivo, setCambioZonaActivo] = useState(false);
  const [cambioZonaPorcentaje, setCambioZonaPorcentaje] = useState('30');
```

- [ ] **Step 4: `CotizadorPage.tsx` — resetear el estado nuevo en `abrirNueva()`**

Reemplazar (dentro de `abrirNueva()`):

```ts
    setSeguroActivo(true); setSeguroPorcentaje('0.7'); setContraReembolso('0'); setTaxiFlet('0');
```

por:

```ts
    setSeguroActivo(true); setSeguroPorcentaje('0.7');
    setCambioZonaActivo(false); setCambioZonaPorcentaje('30');
    setContraReembolso('0'); setTaxiFlet('0');
```

- [ ] **Step 5: `CotizadorPage.tsx` — validación de número y payload**

Reemplazar:

```ts
  const seguroPorcentajeNum = parseNum(seguroPorcentaje);
  const contraReembolsoNum = parseNum(contraReembolso);
  const taxiFletNum = parseNum(taxiFlet);
  const hayNumeroInvalido = [seguroPorcentajeNum, contraReembolsoNum, taxiFletNum].some((n) => Number.isNaN(n));
```

por:

```ts
  const seguroPorcentajeNum = parseNum(seguroPorcentaje);
  const cambioZonaPorcentajeNum = parseNum(cambioZonaPorcentaje);
  const contraReembolsoNum = parseNum(contraReembolso);
  const taxiFletNum = parseNum(taxiFlet);
  const hayNumeroInvalido = [seguroPorcentajeNum, cambioZonaPorcentajeNum, contraReembolsoNum, taxiFletNum].some((n) => Number.isNaN(n));
```

Reemplazar el mensaje de validación:

```ts
    if (hayNumeroInvalido) { toast('Revisá que el % de Seguro, Contra Reembolso y Taxi-Flet sean números válidos.', 'warn'); return; }
```

por:

```ts
    if (hayNumeroInvalido) { toast('Revisá que el % de Seguro, Cambio de Zona, Contra Reembolso y Taxi-Flet sean números válidos.', 'warn'); return; }
```

Reemplazar la llamada a `calcularTotales`:

```ts
  const totales = minimos && !hayItemInvalido && !hayNumeroInvalido
    ? calcularTotales({
        totalesItems: itemsValidos.map(({ calc }) => calc.total),
        valorDeclaradoTotal,
        minimoAplicable: minimoDeSucursal(minimos, sucursalQuePaga),
        seguroActivo,
        seguroPorcentaje: seguroPorcentajeNum,
        contraReembolso: contraReembolsoNum,
        taxiFlet: taxiFletNum,
      })
    : null;
```

por:

```ts
  const totales = minimos && !hayItemInvalido && !hayNumeroInvalido
    ? calcularTotales({
        totalesItems: itemsValidos.map(({ calc }) => calc.total),
        valorDeclaradoTotal,
        minimoAplicable: minimoDeSucursal(minimos, sucursalQuePaga),
        seguroActivo,
        seguroPorcentaje: seguroPorcentajeNum,
        cambioZonaActivo,
        cambioZonaPorcentaje: cambioZonaPorcentajeNum,
        contraReembolso: contraReembolsoNum,
        taxiFlet: taxiFletNum,
      })
    : null;
```

Reemplazar el payload de creación:

```ts
          cot = await pb.collection('cotizaciones').create<Cotizacion>({
            fecha, categoria, trafico_origen: traficoOrigen, trafico_destino: traficoDestino, paga_en: pagaEn,
            cliente: clienteIdFinal,
            cliente_nombre: '',
            solicitado_por: solicitadoPor.trim(), telefono: telefono.trim(), email: email.trim(),
            lugar_carga: lugarCarga.trim(), lugar_descarga: lugarDescarga.trim(),
            tipo_mercaderia: tipoMercaderia.trim(), observacion: observacion.trim(),
            seguro_activo: seguroActivo, seguro_porcentaje: seguroPorcentajeNum,
            contra_reembolso: contraReembolsoNum, taxi_flet: taxiFletNum,
            sub_total: totales.subTotal, recargo: totales.recargo, seguro: totales.seguro,
            neto_gravado: totales.netoGravado, iva: totales.iva, total: totales.total,
          });
```

por:

```ts
          cot = await pb.collection('cotizaciones').create<Cotizacion>({
            fecha, categoria, trafico_origen: traficoOrigen, trafico_destino: traficoDestino, paga_en: pagaEn,
            cliente: clienteIdFinal,
            cliente_nombre: '',
            solicitado_por: solicitadoPor.trim(), telefono: telefono.trim(), email: email.trim(),
            lugar_carga: lugarCarga.trim(), lugar_descarga: lugarDescarga.trim(),
            tipo_mercaderia: tipoMercaderia.trim(), observacion: observacion.trim(),
            seguro_activo: seguroActivo, seguro_porcentaje: seguroPorcentajeNum,
            cambio_zona_activo: cambioZonaActivo, cambio_zona_porcentaje: cambioZonaPorcentajeNum,
            contra_reembolso: contraReembolsoNum, taxi_flet: taxiFletNum,
            sub_total: totales.subTotal, recargo: totales.recargo, seguro: totales.seguro,
            cambio_zona: totales.cambioZona,
            neto_gravado: totales.netoGravado, iva: totales.iva, total: totales.total,
          });
```

- [ ] **Step 6: `CotizadorPage.tsx` — checkbox + input y fila de total**

Reemplazar:

```tsx
          <div>
            <label><input type="checkbox" checked={seguroActivo} onChange={(e) => setSeguroActivo(e.target.checked)} /> Seguro</label>
            {' '}
            <input inputMode="decimal" value={seguroPorcentaje} onChange={(e) => setSeguroPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!seguroActivo} /> %
          </div>

          {totales && (
            <div style={{ minWidth: 320 }}>
              <FilaTotal label="Sub-Total" valor={money(totales.subTotal)} />
              <FilaTotal label="Seguro" valor={money(totales.seguro)} />
              <FilaTotalEditable label="Contra Reembolso" value={contraReembolso} onChange={setContraReembolso} />
              <FilaTotalEditable label="Taxi-Flet" value={taxiFlet} onChange={setTaxiFlet} />
              <FilaTotal label="Recargo" valor={money(totales.recargo)} info="Se suma cuando el flete queda por debajo del mínimo de la sucursal que paga." />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Neto Gravado" valor={money(totales.netoGravado)} />
              <FilaTotal label="IVA 21%" valor={money(totales.iva)} />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Total" valor={money(totales.total)} grande />
            </div>
          )}
```

por:

```tsx
          <div>
            <label><input type="checkbox" checked={seguroActivo} onChange={(e) => setSeguroActivo(e.target.checked)} /> Seguro</label>
            {' '}
            <input inputMode="decimal" value={seguroPorcentaje} onChange={(e) => setSeguroPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!seguroActivo} /> %
            <br />
            <label><input type="checkbox" checked={cambioZonaActivo} onChange={(e) => setCambioZonaActivo(e.target.checked)} /> Cambio de Zona</label>
            {' '}
            <input inputMode="decimal" value={cambioZonaPorcentaje} onChange={(e) => setCambioZonaPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!cambioZonaActivo} /> %
          </div>

          {totales && (
            <div style={{ minWidth: 320 }}>
              <FilaTotal label="Sub-Total" valor={money(totales.subTotal)} />
              <FilaTotal label="Seguro" valor={money(totales.seguro)} />
              <FilaTotal label="Cambio de Zona" valor={money(totales.cambioZona)} />
              <FilaTotalEditable label="Contra Reembolso" value={contraReembolso} onChange={setContraReembolso} />
              <FilaTotalEditable label="Taxi-Flet" value={taxiFlet} onChange={setTaxiFlet} />
              <FilaTotal label="Recargo" valor={money(totales.recargo)} info="Se suma cuando el flete queda por debajo del mínimo de la sucursal que paga." />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Neto Gravado" valor={money(totales.netoGravado)} />
              <FilaTotal label="IVA 21%" valor={money(totales.iva)} />
              <hr style={{ margin: '8px 0', border: 0, borderTop: '1px solid var(--border)' }} />
              <FilaTotal label="Total" valor={money(totales.total)} grande />
            </div>
          )}
```

- [ ] **Step 7: `CotizacionImprimirPage.tsx` — línea en la impresión**

Reemplazar:

```tsx
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Seguro:</span><span>{money(cot.seguro)}</span></div>
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Taxi-Flet:</span><span>{money(cot.taxi_flet)}</span></div>
          {cot.contra_reembolso > 0 && <div className="row" style={{ justifyContent: 'space-between' }}><span>Contra Reembolso:</span><span>{money(cot.contra_reembolso)}</span></div>}
```

por:

```tsx
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Seguro:</span><span>{money(cot.seguro)}</span></div>
          {cot.cambio_zona > 0 && <div className="row" style={{ justifyContent: 'space-between' }}><span>Cambio de Zona:</span><span>{money(cot.cambio_zona)}</span></div>}
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Taxi-Flet:</span><span>{money(cot.taxi_flet)}</span></div>
          {cot.contra_reembolso > 0 && <div className="row" style={{ justifyContent: 'space-between' }}><span>Contra Reembolso:</span><span>{money(cot.contra_reembolso)}</span></div>}
```

- [ ] **Step 8: Lint, test y build**

Run: `cd web && npm run lint && npm run test && npm run build`
Expected: lint sin errores nuevos (los warnings preexistentes ajenos a este cambio son esperables), tests pasando (no hay tests de `cotizadorMotor.ts` hoy, no se agregan en esta tarea), build OK. Si TypeScript marca error de tipo por algún campo faltante en un objeto `Cotizacion` creado en otro archivo (ej. algún mock o fixture), reportarlo como concern en vez de inventar un valor — son 3 campos nuevos obligatorios en el tipo (no en la base, que los admite opcionales a nivel de schema, pero si quedaron como requeridos en la interface TypeScript hay que revisar si corresponde marcarlos opcionales con `?`).

- [ ] **Step 9: Verificación visual**

Correr `npm run dev` en `web/` (requiere que la migración de la Task 1 ya esté aplicada contra el PocketBase usado en desarrollo) y en el Cotizador:
- Confirmar que "Cambio de Zona" aparece destildado por defecto, con "30" precargado en el % (deshabilitado hasta tildar).
- Tildarlo con algún ítem cargado, confirmar que el monto en la fila "Cambio de Zona" del total es `Sub-Total * (% / 100)`, y que se refleja en Neto Gravado/IVA/Total.
- Guardar esa cotización e imprimirla: confirmar que aparece la línea "Cambio de Zona: $X". Guardar otra sin tildarlo e imprimirla: confirmar que la línea no aparece.

- [ ] **Step 10: Commit**

```bash
git add web/src/types.ts web/src/pages/tarifas/cotizadorMotor.ts web/src/pages/tarifas/CotizadorPage.tsx web/src/pages/tarifas/CotizacionImprimirPage.tsx
git commit -m "feat(cotizador): cargo opcional Cambio de Zona (checkbox + % sobre el Sub-Total)"
```
