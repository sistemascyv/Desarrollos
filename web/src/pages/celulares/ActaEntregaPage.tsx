import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { pb } from '../../lib/pb';
import { useToast } from '../../lib/ToastContext';
import { fechaSola } from '../../lib/format';
import type { CelularMovimiento, FichadasEmpresa, FichadasLegajo } from '../../types';

const CONDICIONES_USO = 'El equipo entregado es propiedad de la empresa y debe usarse exclusivamente para fines laborales. Ante pérdida, robo o rotura por mal uso, el costo de reposición o reparación puede ser descontado de haberes, según corresponda. El equipo debe devolverse al momento de desvincularse de la empresa o al ser reemplazado por otro.';

type PersonaConEmpresa = FichadasLegajo & { expand?: { empresa?: FichadasEmpresa } };

export function ActaEntregaPage() {
  const { movimientoId } = useParams<{ movimientoId: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [mov, setMov] = useState<CelularMovimiento | null>(null);
  const yaImprimio = useRef(false);

  useEffect(() => { cargar(); }, [movimientoId]);

  useEffect(() => {
    if (!mov || yaImprimio.current) return;
    yaImprimio.current = true;
    const estiloPagina = document.createElement('style');
    estiloPagina.textContent = '@media print { @page { size: A4 portrait; margin: 20mm; } }';
    document.head.appendChild(estiloPagina);
    setTimeout(() => {
      try {
        window.print();
      } finally {
        document.head.removeChild(estiloPagina);
        navigate('/rrhh/celulares/actas');
      }
    }, 50);
  }, [mov, navigate]);

  async function cargar() {
    if (!movimientoId) return;
    try {
      const m = await pb.collection('celulares_movimientos').getOne<CelularMovimiento>(movimientoId, {
        expand: 'equipo,persona,persona.empresa,linea,equipo_anterior',
      });
      setMov(m);
    } catch (e) {
      toast('No se pudo cargar el acta: ' + (e instanceof Error ? e.message : ''), 'err');
    }
  }

  if (!mov) return <main><div className="card">Cargando…</div></main>;

  const persona = mov.expand?.persona as PersonaConEmpresa | undefined;
  const empresa = persona?.expand?.empresa?.nombre || '—';

  return (
    <main>
      <div style={{ maxWidth: 650, margin: '0 auto' }}>
        <h2>Acta de entrega de celular</h2>
        <hr />
        <div>Fecha: {fechaSola(mov.fecha)}</div>
        <div>Nombre: {persona?.nombre || mov.responsable_externo || '—'}</div>
        <div>Legajo: {persona?.nro_legajo || '—'}</div>
        <div>DNI: {persona?.dni || '—'}</div>
        <div>Sucursal/Área: {empresa}</div>
        <hr />
        <div>Equipo: {mov.expand?.equipo?.codigo} — {mov.expand?.equipo?.marca_modelo} ({mov.expand?.equipo?.condicion})</div>
        <div>IMEI: {mov.expand?.equipo?.imei}</div>
        <div>Línea: {mov.expand?.linea?.numero || '—'}</div>
        {mov.equipo_anterior && (
          <div>Equipo anterior devuelto: {mov.expand?.equipo_anterior?.codigo} — {mov.expand?.equipo_anterior?.marca_modelo}</div>
        )}
        <div>Accesorios: {mov.accesorios || '—'}</div>
        <div>Observaciones: {mov.observaciones || '—'}</div>
        <hr />
        <p style={{ fontSize: 11, fontStyle: 'italic' }}>{CONDICIONES_USO}</p>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 60 }}>
          <div>_____________________<br />Firma del empleado</div>
          <div>_____________________<br />Firma de Sistemas</div>
        </div>
      </div>
    </main>
  );
}
