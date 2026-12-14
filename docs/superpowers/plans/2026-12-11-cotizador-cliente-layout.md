# Cotizador: fila propia para Cliente + sacar "Atento" de la impresión Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Arreglar el bloque "Cliente" descuadrado en el formulario de Nueva Cotización, y sacar la línea "Atento" (redundante) de la cotización impresa.

**Architecture:** Dos cambios puros de JSX/layout, sin tocar lógica, tipos ni backend. Spec completo en `docs/superpowers/specs/2026-12-11-cotizador-cliente-layout-design.md`.

**Tech Stack:** React + TypeScript (web/src/pages/tarifas/).

## Global Constraints

- No se cambia ninguna lógica de negocio (cliente nuevo, CUIT, ARCA, dedup) — solo dónde vive el JSX dentro del formulario.
- No se agregan campos, tipos ni llamadas nuevas al backend.
- El bloque interno de "Cliente" (select vs. CUIT+Nombre+checkbox+avisos) se mueve de contenedor tal cual está, carácter por carácter — no se reescribe.

---

### Task 1: Fila propia para Cliente + sacar "Atento" de la impresión

**Files:**
- Modify: `web/src/pages/tarifas/CotizadorPage.tsx:402-441`
- Modify: `web/src/pages/tarifas/CotizacionImprimirPage.tsx:104-105`

**Interfaces:**
- Consumes: nada nuevo — usa exactamente los mismos estados/funciones ya existentes en `CotizadorPage.tsx` (`clienteEsNuevo`, `clienteNuevoCuit`, `clienteNombreNuevo`, `clienteNuevoCoincide`, `clienteNuevoBuscando`, `clienteNuevoAviso`, `buscarClienteNuevo`, `cliente`, `clientes`, `setCliente`, `setClienteEsNuevo`, `setClienteNuevoCuit`, `setClienteNombreNuevo`, `setClienteNuevoAviso`, `setClienteNuevoCoincide`, `solicitadoPor`, `setSolicitadoPor`, `telefono`, `setTelefono`, `email`, `setEmail`).
- Produce: nada que otras tareas consuman — es la única tarea del plan.

- [ ] **Step 1: Mover el bloque Cliente a su propia fila en `CotizadorPage.tsx`**

Reemplazar el bloque actual (líneas 402-441):

```tsx
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Cliente</label>
            {clienteEsNuevo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row" style={{ gap: 4 }}>
                  <input
                    value={clienteNuevoCuit}
                    onChange={(e) => setClienteNuevoCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    onBlur={buscarClienteNuevo}
                    placeholder="CUIT (sin guiones)"
                    style={{ width: 130 }}
                  />
                  <input
                    value={clienteNombreNuevo}
                    onChange={(e) => setClienteNombreNuevo(e.target.value)}
                    placeholder="Nombre del cliente nuevo"
                    style={{ flex: 1 }}
                    disabled={clienteNuevoCoincide}
                    title={clienteNuevoCoincide ? 'Se va a reutilizar el cliente existente -- el nombre no se puede editar desde aquí.' : undefined}
                  />
                </div>
                {clienteNuevoBuscando && <span className="hint">Buscando en ARCA...</span>}
                {clienteNuevoAviso && <div className="hint" style={{ color: 'var(--warn)' }}>{clienteNuevoAviso}</div>}
              </div>
            ) : (
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Seleccione…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <input type="checkbox" checked={clienteEsNuevo} onChange={(e) => { setClienteEsNuevo(e.target.checked); setCliente(''); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); setClienteNuevoCoincide(false); }} />
              {' '}Cliente nuevo (no está en la lista)
            </label>
          </div>
          <div className="field"><label>Solicitado Por</label><input value={solicitadoPor} onChange={(e) => setSolicitadoPor(e.target.value)} /></div>
          <div className="field"><label>Teléfono</label><input value={telefono} onChange={(e) => setTelefono(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        </div>
```

con dos filas separadas — la primera solo con Cliente (ancho completo), la segunda con Solicitado Por/Teléfono/Email tal como estaban (sin el div de Cliente adentro):

```tsx
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field" style={{ flex: 1 }}>
            <label>Cliente</label>
            {clienteEsNuevo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="row" style={{ gap: 4 }}>
                  <input
                    value={clienteNuevoCuit}
                    onChange={(e) => setClienteNuevoCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    onBlur={buscarClienteNuevo}
                    placeholder="CUIT (sin guiones)"
                    style={{ width: 130 }}
                  />
                  <input
                    value={clienteNombreNuevo}
                    onChange={(e) => setClienteNombreNuevo(e.target.value)}
                    placeholder="Nombre del cliente nuevo"
                    style={{ flex: 1 }}
                    disabled={clienteNuevoCoincide}
                    title={clienteNuevoCoincide ? 'Se va a reutilizar el cliente existente -- el nombre no se puede editar desde aquí.' : undefined}
                  />
                </div>
                {clienteNuevoBuscando && <span className="hint">Buscando en ARCA...</span>}
                {clienteNuevoAviso && <div className="hint" style={{ color: 'var(--warn)' }}>{clienteNuevoAviso}</div>}
              </div>
            ) : (
              <select value={cliente} onChange={(e) => setCliente(e.target.value)}>
                <option value="">Seleccione…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <input type="checkbox" checked={clienteEsNuevo} onChange={(e) => { setClienteEsNuevo(e.target.checked); setCliente(''); setClienteNuevoCuit(''); setClienteNombreNuevo(''); setClienteNuevoAviso(''); setClienteNuevoCoincide(false); }} />
              {' '}Cliente nuevo (no está en la lista)
            </label>
          </div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field"><label>Solicitado Por</label><input value={solicitadoPor} onChange={(e) => setSolicitadoPor(e.target.value)} /></div>
          <div className="field"><label>Teléfono</label><input value={telefono} onChange={(e) => setTelefono(e.target.value)} /></div>
          <div className="field" style={{ flex: 1 }}><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        </div>
```

- [ ] **Step 2: Sacar la línea "Atento" de `CotizacionImprimirPage.tsx`**

Reemplazar (líneas 102-108):

```tsx
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div>Señor(es): {clienteNombre || cot.cliente_nombre || '—'}</div>
            <div>Atento: {clienteNombre || cot.cliente_nombre || '—'}</div>
          </div>
          <div>Remitente: {cot.solicitado_por || '—'}</div>
        </div>
```

por:

```tsx
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div>Señor(es): {clienteNombre || cot.cliente_nombre || '—'}</div>
          </div>
          <div>Remitente: {cot.solicitado_por || '—'}</div>
        </div>
```

- [ ] **Step 3: Lint, test y build**

Run: `cd web && npm run lint && npm run test && npm run build`
Expected: lint sin errores nuevos (los warnings preexistentes no tocados por este cambio son esperables), 48 tests pasando, build OK.

- [ ] **Step 4: Verificación visual**

Correr el dev server (`npm run dev` en `web/`) y abrir el Cotizador:
- "+ Nueva Cotización" sin tildar "Cliente nuevo": confirmar que Cliente ocupa su propia fila completa y que Solicitado Por/Teléfono/Email quedan alineados en la fila de abajo, sin huecos.
- Tildar "Cliente nuevo": confirmar que la fila de Cliente crece hacia abajo (CUIT+Nombre+avisos) sin descuadrar la fila de Solicitado Por/Teléfono/Email.
- Abrir la impresión de una cotización existente (botón imprimir / ruta de `CotizacionImprimirPage`): confirmar que aparece "Señor(es)" y "Remitente", y que no aparece "Atento" en ningún lado.

- [ ] **Step 5: Commit**

```bash
git add web/src/pages/tarifas/CotizadorPage.tsx web/src/pages/tarifas/CotizacionImprimirPage.tsx
git commit -m "fix(cotizador): fila propia para Cliente y sacar 'Atento' de la impresión"
```
