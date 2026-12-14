# Cotizador: cargo "Cambio de Zona" — Diseño

## Contexto

El Cotizador original (`docs/superpowers/specs/2026-10-22-cotizador-design.md`,
líneas 135 y 205) dejó explícitamente fuera de alcance un cargo por "Cambio
de Zona", sin checkbox ni campo, por falta de datos en ese momento. El
usuario ahora pidió agregarlo, análogo a como ya funciona "Seguro".

Relevado con el usuario (no había ninguna definición en el repo):

- Es una opción libre: el operador decide caso por caso si aplica, no
  depende de ningún dato automático (tráfico, categoría, etc.).
- Se calcula como un porcentaje editable, igual mecánica que Seguro.
- El porcentaje se aplica sobre el **Sub-Total** (el total de los ítems,
  antes de Recargo) — a diferencia de Seguro, que se calcula sobre el
  Valor Declarado total.
- Valor por defecto del porcentaje cuando se tilda: **30%** (editable).
- El checkbox arranca **destildado** por defecto (a diferencia de Seguro,
  que arranca tildado) — coherente con que es una excepción caso por caso,
  no algo que aplique siempre.
- El monto paga IVA 21% junto con el resto del total (se suma al Neto
  Gravado, igual criterio que Seguro/Recargo/Contra Reembolso/Taxi-Flet).

## Modelo de datos

Nueva migración PocketBase, agrega 3 campos a `cotizaciones` (mismo patrón
que los 2 campos existentes de Seguro: `seguro_activo`, `seguro_porcentaje`,
más el monto calculado `seguro`):

- `cambio_zona_activo` (bool, default `false`)
- `cambio_zona_porcentaje` (number)
- `cambio_zona` (number) — el monto ya calculado y redondeado, se guarda
  igual que `seguro`/`recargo`/etc., no se recalcula al leer.

`web/src/types.ts`, interface `Cotizacion`: agregar los 3 campos en el mismo
lugar donde están `seguro_activo`/`seguro_porcentaje`/`seguro`.

## Cálculo (`web/src/pages/tarifas/cotizadorMotor.ts`)

`calcularTotales` hoy (líneas 104-120):

```ts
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

Pasa a:

- `TotalesCotizacion` suma el campo `cambioZona: number`.
- `calcularTotales` recibe dos parámetros más: `cambioZonaActivo: boolean`,
  `cambioZonaPorcentaje: number`.
- `cambioZona = redondear2(params.cambioZonaActivo ? subTotal * (params.cambioZonaPorcentaje / 100) : 0)`
  — nótese que usa `subTotal` (ya redondeado, calculado arriba en la misma
  función), no `valorDeclaradoTotal` como Seguro.
- `netoGravado` suma también `cambioZona`: `subTotal + recargo + seguro + cambioZona + params.contraReembolso + params.taxiFlet`.

## Formulario (`web/src/pages/tarifas/CotizadorPage.tsx`)

Nuevo estado, junto a `seguroActivo`/`seguroPorcentaje` (línea ~121-122):

```ts
const [cambioZonaActivo, setCambioZonaActivo] = useState(false);
const [cambioZonaPorcentaje, setCambioZonaPorcentaje] = useState('30');
```

En el bloque de totales (línea ~479-484), junto al checkbox de Seguro, un
checkbox + input análogo para Cambio de Zona (mismo estilo, `disabled` del
input cuando no está tildado, igual que Seguro):

```tsx
<label><input type="checkbox" checked={cambioZonaActivo} onChange={(e) => setCambioZonaActivo(e.target.checked)} /> Cambio de Zona</label>
{' '}
<input inputMode="decimal" value={cambioZonaPorcentaje} onChange={(e) => setCambioZonaPorcentaje(e.target.value)} style={{ width: 70 }} disabled={!cambioZonaActivo} /> %
```

`cambioZonaPorcentajeNum = parseNum(cambioZonaPorcentaje)` se agrega al
array de `hayNumeroInvalido` (línea ~221-224, junto a
`seguroPorcentajeNum`/`contraReembolsoNum`/`taxiFletNum`).

Se pasa a `calcularTotales` (línea ~231-232) y al payload de
`pb.collection('cotizaciones').create` (línea ~285) igual que
`seguroActivo`/`seguroPorcentaje`.

Nueva fila en el bloque de totales mostrado en pantalla (entre `FilaTotal`
de Seguro y la de Contra Reembolso, línea ~489-490):

```tsx
<FilaTotal label="Cambio de Zona" valor={money(totales.cambioZona)} />
```

## Impresión (`web/src/pages/tarifas/CotizacionImprimirPage.tsx`)

Nueva línea junto a las de Seguro/Taxi-Flet/Contra Reembolso (línea ~127-130),
mostrada solo si el monto es mayor a 0 (mismo criterio que Recargo y Contra
Reembolso, no como Seguro/Taxi-Flet que siempre se muestran):

```tsx
{cot.cambio_zona > 0 && <div className="row" style={{ justifyContent: 'space-between' }}><span>Cambio de Zona:</span><span>{money(cot.cambio_zona)}</span></div>}
```

## Fuera de alcance

- No depende de tráfico/categoría/cliente — es decisión manual del
  operador en cada cotización, sin ninguna regla automática.
- No se agrega a Cuadro Tarifario ni a ninguna tabla de referencia — el
  30% por defecto es solo el valor inicial del input, totalmente editable.
- No se migra nada de cotizaciones existentes (quedan con `cambio_zona=0`,
  `cambio_zona_activo=false` por default de la migración).

## Testing

- Visual: tildar/destildar Cambio de Zona en una cotización nueva,
  confirmar que el monto se calcula sobre el Sub-Total y se refleja en el
  Total final con IVA incluido.
- Imprimir una cotización con Cambio de Zona > 0 y otra sin tildar,
  confirmar que la línea aparece solo en la primera.
- `npm run test`/`lint`/`build` en `web/` deben seguir pasando. No existe
  hoy ningún archivo de test para `cotizadorMotor.ts` (los 3 `*.test.ts`
  actuales del proyecto son `cuit.test.ts`, `format.test.ts` y
  `numeroEnLetras.test.ts` — ninguno toca este motor), así que no se agrega
  cobertura nueva fuera de lo que ya existe; la verificación de este
  cálculo queda visual, igual que ya es hoy para Seguro/Recargo/Contra
  Reembolso/Taxi-Flet.
