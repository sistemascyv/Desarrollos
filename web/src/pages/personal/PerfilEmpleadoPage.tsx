import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import { fechaSola, monthLabel, isoDate } from '../../lib/format';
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
  const { canAccessModule } = useAuth();
  const puedeVerSueldos = canAccessModule('sueldos');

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
          puedeVerSueldos
            ? pb.collection('sueldos_liquidaciones').getFullList<SueldosLiquidacion>({
                filter: pb.filter('legajo = {:l}', { l: legajoId }), sort: '-periodo',
              })
            : Promise.resolve([]),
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
          const desde = isoDate(new Date(Date.now() - 15 * 24 * 60 * 60 * 1000));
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

        {puedeVerSueldos && (
          <>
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
          </>
        )}

        {!esChofer && (
          <>
            <h3 style={{ fontSize: 13, color: 'var(--accent)', marginTop: 18 }}>Últimas fichadas (últimos 15 días)</h3>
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
                  {!fichadas.length && <tr><td className="empty" colSpan={3}>Sin fichadas registradas en los últimos 15 días.</td></tr>}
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
