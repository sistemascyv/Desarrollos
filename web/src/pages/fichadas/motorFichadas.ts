import type { DiaHorario, FichadasFeriado, FichadasLegajo, FichadasMarca, FichadasNovedad, FichadasVacacion, HistorialLegajo } from '../../types';

// Motor de cálculo de fichadas — portado 1:1 de la lógica ya validada en
// el prototipo standalone (fichadas_prototipo.html). Misma fórmula de
// H N / H E, misma tolerancia de matching, mismo redondeo por depósito.
// Cualquier cambio acá debe revisarse contra ese prototipo.

export const DIAS_NOMBRE = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];
const TOLERANCIA_MIN = 180;
// tope de tramos reales por día que soportan las planillas (Parte Diario
// de CINTIA trae 4 pares Ent/Sal de "horarios trabajados")
const MAX_TRAMOS = 4;

export interface ResultadoDia {
  idLegajo: string;
  nroLegajo: string;
  identificador: string; // nro_tarjeta
  nombre: string;
  dni: string;
  area: string;
  deposito: string;
  fecha: string;
  dia: string;
  paresEsperados: [number, number][];
  paresReales: [number | null, number | null][];
  hN: number;
  hE: number;
  ausente: boolean;
  // true cuando hay una marca real sin su par (el reloj no registró la
  // entrada o la salida) -- no es ausencia (la persona sí fichó), pero
  // "worked" queda en 0 para ese tramo sin ningún aviso visible salvo una
  // celda vacía. Ver ResultadosTab.tsx.
  marcaIncompleta: boolean;
  novedad: string;
  causa: string; // '' (no es ausencia), 'Sin Justificar', o una de CAUSAS_AUSENTISMO
}

// Lista fija, igual a la que ya usaba el Excel de RRHH -- no agregar ni
// sacar ninguna sin actualizar también la migración del campo `causa`.
export const CAUSAS_AUSENTISMO: string[] = [
  'Enfermedad', 'Accidente', 'Examen', 'Permiso Gremial', 'Capacitación',
  'Casamiento', 'Nacimiento', 'Fallecimiento de Familiar', 'Donación de Sangre', 'Mudanza',
  'Fam. Enfermo', 'Razones Particulares', 'Maternidad', 'Suspendido',
];
export const CAUSA_SIN_JUSTIFICAR = 'Sin Justificar';

function jsDayToColumnDia(jsDay: number): number {
  return jsDay === 0 ? 7 : jsDay;
}

function fechaAMinutosAbsolutos(fechaStr: string): number {
  const [y, m, d] = fechaStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 60000;
}

function fechaAUtcMs(fechaStr: string): number {
  const [y, m, d] = fechaStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function incrementoRedondeo(deposito: string | null): number {
  return deposito === 'CORDOBA' ? 15 : 30;
}

function horarioEsperado(legajo: FichadasLegajo, dia: number): { trabaja: boolean; pares: [number, number][] } {
  const diasFuente: DiaHorario[] = legajo.dias_personalizados ?? legajo.expand?.horario?.dias ?? [];
  const fila = diasFuente.find((d) => d.dia === dia);
  if (!fila || !fila.pares.length) return { trabaja: false, pares: [] };
  return { trabaja: true, pares: fila.pares };
}

export function procesarPeriodo(params: {
  legajos: FichadasLegajo[];
  marcas: FichadasMarca[];
  novedades: FichadasNovedad[];
  feriados: FichadasFeriado[];
  historial?: HistorialLegajo[]; // etapas laborales ya cerradas de cualquier legajo (reingresos)
  vacaciones?: FichadasVacacion[]; // períodos de vacaciones asignados (módulo Vacaciones)
  empresaNombrePorId: Map<string, string>;
  desde: string; // YYYY-MM-DD
  hasta: string; // YYYY-MM-DD
}): { resultados: ResultadoDia[]; tarjetasSinLegajo: string[] } {
  const { legajos, marcas, novedades, feriados, historial = [], vacaciones = [], empresaNombrePorId, desde, hasta } = params;
  const historialPorLegajo = new Map<string, HistorialLegajo[]>();
  historial.forEach((h) => {
    if (!historialPorLegajo.has(h.legajo)) historialPorLegajo.set(h.legajo, []);
    historialPorLegajo.get(h.legajo)!.push(h);
  });

  const legajoPorTarjeta = new Map<string, FichadasLegajo>();
  legajos.forEach((l) => legajoPorTarjeta.set(l.nro_tarjeta.trim(), l));

  const novedadPorLegajoFecha = new Map<string, { texto: string; causa: string }>();
  // Un período de vacaciones asignado cuenta como novedad "Vacaciones" para
  // cada día que cubre, sin causa (no es ausentismo -- calcularEstadisticaAusentismo
  // descarta cualquier causa vacía). Se cargan ANTES que fichadas_novedades
  // para que una novedad cargada a mano sobre ese mismo día gane (ej: una
  // corrección puntual).
  vacaciones.forEach((v) => {
    const vDesde = v.desde < desde ? desde : v.desde;
    const vHasta = v.hasta > hasta ? hasta : v.hasta;
    for (let cur = fechaAUtcMs(vDesde); cur <= fechaAUtcMs(vHasta); cur += 86400000) {
      novedadPorLegajoFecha.set(v.legajo + '|' + new Date(cur).toISOString().slice(0, 10), { texto: 'Vacaciones', causa: '' });
    }
  });
  novedades.forEach((n) => novedadPorLegajoFecha.set(n.legajo + '|' + n.fecha, { texto: n.texto, causa: n.causa || '' }));
  const feriadoPorFecha = new Map<string, string>();
  feriados.forEach((f) => feriadoPorFecha.set(f.fecha, f.nombre || 'Feriado'));

  function novedadManual(idLegajo: string, fecha: string): string {
    const m = novedadPorLegajoFecha.get(idLegajo + '|' + fecha);
    if (m) return m.texto;
    const f = feriadoPorFecha.get(fecha);
    if (f) return 'FERIADO — ' + f;
    return '';
  }

  const tarjetasSinLegajo = new Set<string>();
  const marcasPorLegajo = new Map<string, { abs: number; deposito: string }[]>();
  marcas.forEach((m) => {
    if (m.fecha < desde || m.fecha > hasta) return;
    const legajo = legajoPorTarjeta.get(m.tarjeta.trim());
    if (!legajo) {
      tarjetasSinLegajo.add(m.tarjeta);
      return;
    }
    const abs = fechaAMinutosAbsolutos(m.fecha) + m.minutos;
    if (!marcasPorLegajo.has(legajo.id)) marcasPorLegajo.set(legajo.id, []);
    marcasPorLegajo.get(legajo.id)!.push({ abs, deposito: m.deposito || '' });
  });
  marcasPorLegajo.forEach((arr) => arr.sort((a, b) => a.abs - b.abs));

  // Todo legajo activo tiene que evaluarse día por día aunque no tenga
  // ninguna fichada real en el período -- si alguien no vino nunca y nadie
  // cargó ninguna justificación, eso es exactamente "Sin Justificar", el
  // caso más claro de ausentismo sin justificar. Esto puede marcar de más
  // a alguien recién ingresado antes de su fecha_alta real -- si esa
  // fecha está cargada, la ventana de abajo ya lo corta; si no está
  // cargada (legajo de antes del sistema), sigue siendo una limitación
  // conocida y aceptada.
  // Un legajo dado de baja (estado=false) con fecha_baja cargada también se
  // siembra acá: el recorte de ventana de abajo lo acota a su [fecha_alta,
  // fecha_baja] real, así que si se fue mucho antes del período pedido
  // simplemente no entra en ningún día del loop -- sembrarlo no agrega nada
  // de más, y deja evaluar sus días sin fichar previos a su baja real.
  legajos.forEach((l) => {
    if ((l.estado || l.fecha_baja) && !marcasPorLegajo.has(l.id)) {
      marcasPorLegajo.set(l.id, []);
    }
  });

  const [yD, mD, dD] = desde.split('-').map(Number);
  const [yH, mH, dH] = hasta.split('-').map(Number);
  const utcDesde = Date.UTC(yD, mD - 1, dD);
  const utcHasta = Date.UTC(yH, mH - 1, dH);

  const resultados: ResultadoDia[] = [];

  for (const [idLegajo, marcasGlobal] of marcasPorLegajo.entries()) {
    const legajo = legajos.find((l) => l.id === idLegajo);
    if (!legajo) continue;
    const usados = new Array(marcasGlobal.length).fill(false);
    const areaNombre = legajo.empresa ? empresaNombrePorId.get(legajo.empresa) || '—' : '—';

    // Lista de ventanas de actividad real de este legajo dentro del período
    // pedido -- una por cada etapa laboral ya cerrada
    // (fichadas_legajo_historial) más la etapa actual (fecha_alta/fecha_baja
    // del propio legajo). Cada ventana se recorta al período pedido y se
    // descarta si queda vacía -- así el hueco entre una baja vieja y un
    // reingreso nunca se evalúa (no genera "Sin Justificar" donde la
    // persona no trabajaba ahí), y la primera etapa de alguien que se fue y
    // volvió sigue pudiendo consultarse en períodos pasados.
    const ventanas: [number, number][] = [];
    (historialPorLegajo.get(idLegajo) || []).forEach((h) => {
      const d = h.fecha_alta ? Math.max(utcDesde, fechaAUtcMs(h.fecha_alta)) : utcDesde;
      const hh = Math.min(utcHasta, fechaAUtcMs(h.fecha_baja));
      if (d <= hh) ventanas.push([d, hh]);
    });
    {
      const d = legajo.fecha_alta ? Math.max(utcDesde, fechaAUtcMs(legajo.fecha_alta)) : utcDesde;
      const hh = legajo.fecha_baja ? Math.min(utcHasta, fechaAUtcMs(legajo.fecha_baja)) : utcHasta;
      if (d <= hh) ventanas.push([d, hh]);
    }
    ventanas.sort((a, b) => a[0] - b[0]);

    for (const [ventanaDesde, ventanaHasta] of ventanas) {
    for (let cur = ventanaDesde; cur <= ventanaHasta; cur += 86400000) {
      const dt = new Date(cur);
      const fecha = dt.toISOString().slice(0, 10);
      const dia = jsDayToColumnDia(dt.getUTCDay());
      const nombreDia = DIAS_NOMBRE[dt.getUTCDay()];
      const { trabaja, pares } = horarioEsperado(legajo, dia);
      const anchorAbs = fechaAMinutosAbsolutos(fecha);
      const novedad = novedadManual(idLegajo, fecha);
      // Las horas fijas solo cuentan desde que el acuerdo está vigente --
      // sin horas_extra_fijas_desde cargado (cualquier legajo configurado
      // antes de este campo, o sin fecha puesta), se comporta igual que
      // siempre: se aplican sin ningún corte.
      const horaFijaBruta = (legajo.horas_extra_fijas || []).find((h) => h.dia === dia);
      const horaFijaDelDia = horaFijaBruta && (!legajo.horas_extra_fijas_desde || fecha >= legajo.horas_extra_fijas_desde)
        ? horaFijaBruta
        : undefined;

      if (!trabaja && !novedad && !horaFijaDelDia) continue; // día libre programado, sin novedad ni horas fijas vigentes: no se reporta

      const paresReales: [number | null, number | null][] = [];
      let worked = 0;
      let teoricoTotal = 0;
      let depositoDelDia: string | null = null;

      pares.forEach(([eEsp, sEsp]) => {
        const eEspAbs = anchorAbs + eEsp;
        const sEspAbs = anchorAbs + (sEsp >= eEsp ? sEsp : sEsp + 1440);
        teoricoTotal += sEspAbs - eEspAbs;

        let bestE = -1, bestEDiff = Infinity;
        marcasGlobal.forEach((m, idx) => {
          if (usados[idx]) return;
          const diff = Math.abs(m.abs - eEspAbs);
          if (diff < bestEDiff && diff <= TOLERANCIA_MIN) { bestEDiff = diff; bestE = idx; }
        });
        let bestS = -1, bestSDiff = Infinity;
        marcasGlobal.forEach((m, idx) => {
          if (usados[idx] || idx === bestE) return;
          const diff = Math.abs(m.abs - sEspAbs);
          if (diff < bestSDiff && diff <= TOLERANCIA_MIN) { bestSDiff = diff; bestS = idx; }
        });

        // solo consumimos las marcas si matcheó COMPLETO (entrada y salida)
        // contra este tramo esperado. Si solo matchea un lado (ej: alguien
        // que entra 3+hs antes de lo que dice su horario asignado, y esa
        // entrada temprana deja fuera de tolerancia a la salida real),
        // no la consumimos acá — queda libre para el paso de "tramos
        // extra" de abajo, que empareja entrada+salida reales aunque no
        // se parezcan al horario teórico.
        // También se descarta si la salida matcheada queda ANTES que la
        // entrada (una marca cargada/editada a mano fuera de orden) --
        // sin este chequeo "worked" daba negativo sin ningún aviso.
        if (bestE >= 0 && bestS >= 0 && marcasGlobal[bestS].abs > marcasGlobal[bestE].abs) {
          usados[bestE] = true; usados[bestS] = true;
          depositoDelDia = marcasGlobal[bestE].deposito;
          worked += marcasGlobal[bestS].abs - marcasGlobal[bestE].abs;
          paresReales.push([marcasGlobal[bestE].abs, marcasGlobal[bestS].abs]);
        }
      });

      // tramos extra: marcas sobrantes del mismo día calendario, no
      // matcheadas contra ningún par esperado (horario flexible / vueltas
      // a marcar fuera del turno teórico). Se emparejan de a 2 en orden
      // cronológico hasta completar el tope de tramos reales por día.
      if (paresReales.length < MAX_TRAMOS) {
        const diaIndexAnchor = Math.floor(anchorAbs / 1440);
        const sobrantes: number[] = [];
        marcasGlobal.forEach((m, idx) => {
          if (usados[idx]) return;
          if (Math.floor(m.abs / 1440) === diaIndexAnchor) sobrantes.push(idx);
        });
        sobrantes.sort((a, b) => marcasGlobal[a].abs - marcasGlobal[b].abs);
        let i = 0;
        while (i < sobrantes.length && paresReales.length < MAX_TRAMOS) {
          const idxE = sobrantes[i];
          const idxS = i + 1 < sobrantes.length ? sobrantes[i + 1] : null;
          usados[idxE] = true;
          depositoDelDia = depositoDelDia || marcasGlobal[idxE].deposito;
          if (idxS !== null) {
            usados[idxS] = true;
            depositoDelDia = depositoDelDia || marcasGlobal[idxS].deposito;
            worked += marcasGlobal[idxS].abs - marcasGlobal[idxE].abs;
            paresReales.push([marcasGlobal[idxE].abs, marcasGlobal[idxS].abs]);
            i += 2;
          } else {
            paresReales.push([marcasGlobal[idxE].abs, null]);
            i += 1;
          }
        }
      }

      const hN = teoricoTotal > 0 ? Math.min(worked, teoricoTotal) : worked;
      const hEcruda = Math.max(0, worked - teoricoTotal);
      const incremento = incrementoRedondeo(depositoDelDia);
      const hECalculada = Math.floor(hEcruda / incremento) * incremento;
      // Horas extra fijas por acuerdo (ej: Ludeña en Córdoba) -- se suman
      // siempre para el día de la semana configurado, haya fichado o no
      // ese día puntual, y sin pasar por el redondeo de arriba (no son
      // horas derivadas de fichadas reales).
      const hE = hECalculada + (horaFijaDelDia ? horaFijaDelDia.horas * 60 : 0);

      const sinNingunaMarca = paresReales.every((p) => p[0] === null && p[1] === null);
      const ausente = trabaja && sinNingunaMarca && !novedad;
      const marcaIncompleta = paresReales.some((p) => (p[0] === null) !== (p[1] === null));
      // Un feriado nunca puede aportar causa de ausentismo, aunque exista
      // una fichadas_novedades cargada para ese legajo+fecha (pasa seguido:
      // "Asignar novedad" carga un rango de fechas que puede pisar un
      // feriado sin que nadie lo note).
      const causaNovedad = feriadoPorFecha.has(fecha)
        ? ''
        : novedadPorLegajoFecha.get(idLegajo + '|' + fecha)?.causa || '';
      const causa = ausente ? CAUSA_SIN_JUSTIFICAR : causaNovedad;

      resultados.push({
        idLegajo, nroLegajo: legajo.nro_legajo || '', identificador: legajo.nro_tarjeta,
        nombre: legajo.nombre, dni: legajo.dni || '', area: areaNombre, deposito: depositoDelDia || '—',
        fecha, dia: nombreDia,
        paresEsperados: pares, paresReales,
        hN, hE, ausente, marcaIncompleta, novedad, causa,
      });
    }
    }
  }

  resultados.sort((a, b) => a.nombre.localeCompare(b.nombre) || a.fecha.localeCompare(b.fecha));
  return { resultados, tarjetasSinLegajo: Array.from(tarjetasSinLegajo) };
}

export function fmtAbsHora(abs: number | null | undefined): string {
  if (abs === null || abs === undefined) return '—';
  const mins = ((abs % 1440) + 1440) % 1440;
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function fmtDur(min: number | null | undefined): string {
  if (min === null || min === undefined || isNaN(min)) return '—';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmAMinutos(txt: string): number | null {
  const m = txt.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

// ---------- parseo de los .txt crudos del reloj ----------

export interface MarcaParseada {
  tarjeta: string;
  fecha: string; // YYYY-MM-DD
  hora: string; // HH:MM
  minutos: number;
  deposito: string;
  reloj: string;
  archivo: string;
}

export function detectarDeposito(nombreArchivo: string): string {
  const n = nombreArchivo.toLowerCase();
  if (n.includes('cordoba') || n.includes('córdoba') || n.includes('cba')) return 'CORDOBA';
  if (n.includes('rosario')) return 'ROSARIO';
  if (n.includes('buenos_aires') || n.includes('bsas') || n.includes('bs_as') || n.includes('buenos aires') || n.includes('cortejarena')) return 'BUENOS AIRES';
  if (n.includes('san_francisco') || n.includes('san francisco')) return 'SAN FRANCISCO';
  return 'DESCONOCIDO';
}

export function parsearTxtReloj(texto: string, nombreArchivo: string): MarcaParseada[] {
  const deposito = detectarDeposito(nombreArchivo);
  const lines = texto.split(/\r?\n/).filter((l) => l.trim());
  const out: MarcaParseada[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    // formato: TARJETA DD/MM/AA HH:MM RELOJ MODO
    const m = line.trim().match(/^(\S+)\s+(\d{2})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})\s+(\S+)\s+(\S+)$/);
    if (!m) continue;
    const [, tarjeta, dd, mm, aa, hh, mi, reloj] = m;
    const fecha = `20${aa}-${mm}-${dd}`;
    const hora = `${hh}:${mi}`;
    const key = tarjeta + '|' + fecha + '|' + hora;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      tarjeta, fecha, hora,
      minutos: parseInt(hh, 10) * 60 + parseInt(mi, 10),
      deposito, reloj, archivo: nombreArchivo,
    });
  }
  return out;
}

// Dotación por área DURANTE un mes dado (no "hoy"): un reporte de un año
// pasado tiene que usar la plantilla de personal de ESE mes para calcular
// los % de horas extra/ausentismo, no la de hoy -- si la empresa creció o
// achicó desde entonces, el % queda distorsionado para cualquier período
// que no sea el actual. "Activo durante el mes" = tuvo al menos un día de
// esa etapa dentro de [inicioMes, finMes], para no perder del denominador
// a quien entró o se fue a mitad de mes.
export function dotacionPorAreaEnMes(
  legajos: FichadasLegajo[],
  historial: HistorialLegajo[],
  inicioMes: string,
  finMes: string,
  empresaNombrePorId: Map<string, string>,
): Map<string, number> {
  const historialPorLegajo = new Map<string, HistorialLegajo[]>();
  historial.forEach((h) => {
    if (!historialPorLegajo.has(h.legajo)) historialPorLegajo.set(h.legajo, []);
    historialPorLegajo.get(h.legajo)!.push(h);
  });
  function activoEnElMes(legajo: FichadasLegajo): boolean {
    const historialDeEste = historialPorLegajo.get(legajo.id) || [];
    const activoEnAlgunaEtapaVieja = historialDeEste.some((h) => {
      const alta = h.fecha_alta || '0000-01-01';
      return alta <= finMes && h.fecha_baja >= inicioMes;
    });
    if (activoEnAlgunaEtapaVieja) return true;
    const alta = legajo.fecha_alta || '0000-01-01';
    return alta <= finMes && (!legajo.fecha_baja || legajo.fecha_baja >= inicioMes);
  }
  const mapa = new Map<string, number>();
  legajos.filter(activoEnElMes).forEach((l) => {
    const nombreArea = l.empresa ? empresaNombrePorId.get(l.empresa) : undefined;
    if (!nombreArea) return;
    mapa.set(nombreArea, (mapa.get(nombreArea) || 0) + 1);
  });
  return mapa;
}
