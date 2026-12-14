# Cotizador: acomodo del bloque Cliente + línea "Atento" en la impresión — Diseño

## Contexto

El usuario pidió revisar el UI/UX del formulario "Nueva Cotización"
(`web/src/pages/tarifas/CotizadorPage.tsx`). Al mostrarle el formulario actual
señaló dos problemas puntuales (no un rediseño general):

1. El bloque "Cliente" se ve descentrado/feo dentro de la fila que comparte
   con Solicitado Por / Teléfono / Email.
2. En la cotización impresa (`CotizacionImprimirPage.tsx`), la línea "Atento"
   no se entiende.

## Problema 1 — Bloque Cliente descuadrado

Hoy "Cliente" es un `.field` más dentro de la misma fila flex que
Solicitado Por / Teléfono / Email (`CotizadorPage.tsx:399-441`). Eso funciona
mientras "Cliente" es un simple `<select>`, pero:

- Siempre lleva debajo un checkbox ("Cliente nuevo"), que ya lo hace más alto
  que sus vecinos de fila.
- Si "Cliente nuevo" está tildado, el campo se convierte en dos inputs
  (CUIT + Nombre) más una línea de aviso/hint condicional — mucho más alto
  que Solicitado Por/Teléfono/Email, que quedan como islas alineadas arriba
  con un hueco vacío debajo. Eso es lo que se ve "descentrado".

Se evaluaron 3 acomodos con el usuario (mockups visuales, companion de
brainstorming) y se eligió la **Opción A**: la más chica de las tres.

### Diseño elegido (Opción A)

Mover "Cliente" a su propia fila, de ancho completo, separada de la fila de
Solicitado Por/Teléfono/Email (que queda igual que hoy, sin Cliente adentro).
Nada más se reordena — no se agrega ningún campo, ni se cambian las reglas de
negocio del cliente nuevo/CUIT/ARCA (eso ya está implementado y funcionando).

Estructura nueva de filas dentro del formulario (desde donde hoy está la fila
de Fecha/Tráfico/Paga en/Categoría hacia abajo):

1. Fecha / Tráfico Origen / Tráfico Destino / Paga en / Categoría (sin cambios)
2. **Cliente** (fila propia, ancho completo) — select, o CUIT+Nombre+checkbox
   si es cliente nuevo, exactamente con la misma lógica/JSX interna que hoy
   tiene ese bloque, solo que ahora en su propia fila.
3. Solicitado Por / Teléfono / Email (sin cambios, menos "Cliente" adentro)
4. Lugar de Carga / Lugar de Descarga / Tipo de Mercadería (sin cambios)
5. Observación (sin cambios)

No se descartó la Opción B (secciones con título) ni la C (Cliente como
panel/paso aparte) por ser malas — son válidas si en el futuro el usuario
quiere ir más allá de este ajuste puntual, pero exceden lo que pidió ahora.

## Problema 2 — Línea "Atento" en la impresión

En `CotizacionImprimirPage.tsx:104-105`:

```tsx
<div>Señor(es): {clienteNombre || cot.cliente_nombre || '—'}</div>
<div>Atento: {clienteNombre || cot.cliente_nombre || '—'}</div>
```

Ambas líneas muestran el mismo valor (nombre del cliente). No existe en el
sistema ningún dato de "persona de contacto" distinto que debiera ir en
"Atento" — es un resabio sin contenido real detrás, por eso el usuario no
entendía qué significaba.

### Diseño elegido

Eliminar la línea "Atento" (`CotizacionImprimirPage.tsx:105`). Queda:

```tsx
<div>Señor(es): {clienteNombre || cot.cliente_nombre || '—'}</div>
```

"Remitente: {cot.solicitado_por}" (línea 107, sin cambios) ya cubre el "quién
pidió esto". No se agrega ningún campo nuevo de contacto — el usuario
confirmó que prefiere sacar la línea antes que inventar un dato que hoy no
se carga en ningún lado.

## Fuera de alcance

- Cualquier reordenamiento más amplio del formulario (Opciones B/C del
  companion visual).
- Agregar un campo real de "persona de contacto" al cliente o a la
  cotización.
- Cambios a la lógica de cliente nuevo/CUIT/ARCA (ya implementada).

## Testing

- Visual: cargar una cotización nueva con "Cliente nuevo" tildado y sin
  tildar, verificar que la fila de Solicitado Por/Teléfono/Email ya no se ve
  descuadrada en ningún caso.
- Imprimir (o abrir `CotizacionImprimirPage`) una cotización existente y
  confirmar que solo aparece la línea "Señor(es)", no "Atento".
- Suite existente (`npm run test`, `npm run lint`, `npm run build` en
  `web/`) debe seguir pasando — este cambio es solo de JSX/layout, no toca
  lógica ni tipos.
