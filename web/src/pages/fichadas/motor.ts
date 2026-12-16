import type { DiaHorario, FichadasCategoria, FichadasFeriado, FichadasGrupoRestriccion, FichadasLegajo, FichadasMarca, FichadasNovedad, FichadasVacacion, HistorialLegajo, SueldosBasicoHistorial } from '../../types';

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

// ---------- Estadística de Horas Extras (agrupado por área y mes) ----------

export interface EstadisticaAreaMes {
  dotacion: number;
  hs: number; // horas (no minutos)
  hsTotalMes: number; // horas de TODAS las áreas ese mismo mes
  porcentaje: number; // hs / (dotacion * horasPosiblesMensuales), 0 si dotacion=0
  hsPorPersona: number; // hs / dotacion, 0 si dotacion=0
}

export interface FilaEstadisticaArea {
  area: string;
  meses: EstadisticaAreaMes[]; // 12 posiciones, índice 0=enero .. 11=diciembre
  promedioHs: number;
  totalHs: number;
}

export function calcularEstadisticaHorasExtras(params: {
  resultados: ResultadoDia[];
  areas: string[]; // nombres de área a incluir, en el orden a mostrar
  legajos: FichadasLegajo[];
  historial: HistorialLegajo[];
  empresaNombrePorId: Map<string, string>;
  anio: number;
  horasPosiblesMensuales: number;
  mesesTranscurridos?: number; // 1-12, cantidad de meses sobre los que promediar; default 12 (año completo)
}): { filas: FilaEstadisticaArea[]; total: FilaEstadisticaArea } {
  const { resultados, areas, legajos, historial, empresaNombrePorId, anio, horasPosiblesMensuales, mesesTranscurridos = 12 } = params;

  const hsPorAreaMes = new Map<string, number[]>(); // minutos acumulados
  areas.forEach((a) => hsPorAreaMes.set(a, new Array(12).fill(0)));
  const hsTotalPorMesMin = new Array(12).fill(0);

  resultados.forEach((r) => {
    const mesIndex = Number(r.fecha.slice(5, 7)) - 1;
    if (mesIndex < 0 || mesIndex > 11) return;
    hsTotalPorMesMin[mesIndex] += r.hE;
    if (!hsPorAreaMes.has(r.area)) hsPorAreaMes.set(r.area, new Array(12).fill(0));
    hsPorAreaMes.get(r.area)![mesIndex] += r.hE;
  });

  // Dotación de CADA mes del año consultado, no la de hoy (ver
  // dotacionPorAreaEnMes). Meses futuros (año en curso todavía no
  // transcurrido) quedan en 0, igual que ya hace calcularEstadisticaRotacion.
  const dotacionPorAreaPorMes: Map<string, number>[] = [];
  for (let m = 0; m < 12; m++) {
    if (m >= mesesTranscurridos) { dotacionPorAreaPorMes.push(new Map()); continue; }
    const inicioMes = `${anio}-${String(m + 1).padStart(2, '0')}-01`;
    const ultimoDia = new Date(Date.UTC(anio, m + 1, 0)).getUTCDate();
    const finMes = `${anio}-${String(m + 1).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;
    dotacionPorAreaPorMes.push(dotacionPorAreaEnMes(legajos, historial, inicioMes, finMes, empresaNombrePorId));
  }

  function calcularFila(area: string, dotacionPorMes: number[], minutosPorMes: number[]): FilaEstadisticaArea {
    const meses: EstadisticaAreaMes[] = minutosPorMes.map((min, i) => {
      const dotacion = dotacionPorMes[i] || 0;
      const hs = min / 60;
      const hsTotalMes = hsTotalPorMesMin[i] / 60;
      const porcentaje = dotacion > 0 ? hs / (dotacion * horasPosiblesMensuales) : 0;
      const hsPorPersona = dotacion > 0 ? hs / dotacion : 0;
      return { dotacion, hs, hsTotalMes, porcentaje, hsPorPersona };
    });
    const totalHs = meses.reduce((a, m) => a + m.hs, 0);
    const promedioHs = totalHs / mesesTranscurridos;
    return { area, meses, promedioHs, totalHs };
  }

  const filas = areas.map((area) =>
    calcularFila(area, dotacionPorAreaPorMes.map((m) => m.get(area) || 0), hsPorAreaMes.get(area) || new Array(12).fill(0))
  );

  const minutosPorMesTotal = new Array(12).fill(0);
  areas.forEach((area) => {
    const arr = hsPorAreaMes.get(area) || [];
    arr.forEach((min, i) => { minutosPorMesTotal[i] += min; });
  });
  const dotacionTotalPorMes = dotacionPorAreaPorMes.map((m) => Array.from(m.values()).reduce((a, b) => a + b, 0));
  const total = calcularFila('TOTAL', dotacionTotalPorMes, minutosPorMesTotal);

  return { filas, total };
}

// ---------- Estadística de Ausentismo (agrupado por causa y mes) ----------

export interface EstadisticaCausaMes {
  horas: number;
  porcentaje: number; // horas / (dotacionTotal * horasPosiblesMensuales)
}

export interface FilaEstadisticaCausa {
  causa: string;
  meses: EstadisticaCausaMes[]; // 12 posiciones, índice 0=enero .. 11=diciembre
  promedioHoras: number;
  totalHoras: number;
}

function horasEsperadasDelDia(r: ResultadoDia): number {
  const minutos = r.paresEsperados.reduce((acc, [e, s]) => acc + (s >= e ? s - e : s + 1440 - e), 0);
  return minutos / 60;
}

export function calcularEstadisticaAusentismo(params: {
  resultados: ResultadoDia[];
  // Dotación total DE CADA MES (12 posiciones, no un número fijo) -- un
  // reporte de un año pasado se mide contra la plantilla de ESE mes, no la
  // de hoy. Ver dotacionPorAreaEnMes / el total que arma
  // calcularEstadisticaHorasExtras.
  dotacionTotalPorMes: number[];
  horasPosiblesMensuales: number;
  mesesTranscurridos?: number;
  // Última fecha con fichadas reales importadas (el .txt del reloj se sube
  // a mano, no en tiempo real). Sin esto, cada día entre la última subida
  // y hoy se contaría como "Sin Justificar" para todo el mundo -- no es
  // ausentismo, es que todavía no se cargó el archivo del reloj.
  ultimaFechaConDatos?: string;
}): { filas: FilaEstadisticaCausa[]; total: FilaEstadisticaCausa } {
  const { resultados, dotacionTotalPorMes, horasPosiblesMensuales, mesesTranscurridos = 12, ultimaFechaConDatos } = params;
  const causas = [...CAUSAS_AUSENTISMO, CAUSA_SIN_JUSTIFICAR];

  const horasPorCausaMes = new Map<string, number[]>();
  causas.forEach((c) => horasPorCausaMes.set(c, new Array(12).fill(0)));

  resultados.forEach((r) => {
    if (!r.causa || !horasPorCausaMes.has(r.causa)) return;
    if (r.causa === CAUSA_SIN_JUSTIFICAR && ultimaFechaConDatos && r.fecha > ultimaFechaConDatos) return;
    const mesIndex = Number(r.fecha.slice(5, 7)) - 1;
    if (mesIndex < 0 || mesIndex > 11) return;
    horasPorCausaMes.get(r.causa)![mesIndex] += horasEsperadasDelDia(r);
  });

  function calcularFila(causa: string, horasPorMes: number[]): FilaEstadisticaCausa {
    const meses: EstadisticaCausaMes[] = horasPorMes.map((horas, i) => {
      const dotacion = dotacionTotalPorMes[i] || 0;
      const porcentaje = dotacion > 0 ? horas / (dotacion * horasPosiblesMensuales) : 0;
      return { horas, porcentaje };
    });
    const totalHoras = meses.reduce((a, m) => a + m.horas, 0);
    const promedioHoras = totalHoras / mesesTranscurridos;
    return { causa, meses, promedioHoras, totalHoras };
  }

  const filas = causas.map((c) => calcularFila(c, horasPorCausaMes.get(c)!));

  const horasPorMesTotal = new Array(12).fill(0);
  causas.forEach((c) => {
    horasPorCausaMes.get(c)!.forEach((h, i) => { horasPorMesTotal[i] += h; });
  });
  const total = calcularFila('TOTAL', horasPorMesTotal);

  return { filas, total };
}

// ---------- Estadística de Rotación (altas/bajas mensuales, total empresa) ----------

// Mismos 4 motivos que ya usaba el Excel de RRHH -- no agregar ni sacar
// ninguno sin actualizar también la migración del campo `motivo_baja`.
export const MOTIVOS_BAJA: string[] = ['Despido', 'Renuncia', 'Acuerdo', 'Jubilación'];

export interface RotacionMes {
  dotacionInicial: number;
  ingresos: number;
  despidos: number;
  renuncias: number;
  acuerdos: number;
  jubilaciones: number;
  totalEgresos: number;
  dotacionFinal: number;
  indiceRotacion: number; // totalEgresos / dotacionInicial, 0 si dotacionInicial=0 (fracción, no %)
}

export interface MovimientoRotacion {
  nombre: string;
  fecha: string;
  tipo: 'ingreso' | 'egreso';
  motivo?: string; // solo para egresos
}

export function calcularEstadisticaRotacion(params: {
  legajos: FichadasLegajo[];
  historial?: HistorialLegajo[]; // etapas laborales ya cerradas de cualquier legajo (reingresos)
  anio: number;
  mesesTranscurridos?: number; // 1-12, default 12 (año completo)
}): { meses: RotacionMes[]; movimientos: MovimientoRotacion[] } {
  const { legajos, historial = [], anio, mesesTranscurridos = 12 } = params;

  const historialPorLegajo = new Map<string, HistorialLegajo[]>();
  historial.forEach((h) => {
    if (!historialPorLegajo.has(h.legajo)) historialPorLegajo.set(h.legajo, []);
    historialPorLegajo.get(h.legajo)!.push(h);
  });

  // Un legajo sin fecha_alta se asume "de antes" -- siempre activo desde
  // el inicio de cualquier período que se calcule acá (nunca cuenta como
  // "ingreso", porque no se sabe cuándo entró realmente). Lo mismo aplica
  // a una fila de historial sin fecha_alta.
  function activoAl(legajo: FichadasLegajo, fechaIso: string): boolean {
    const historialDeEste = historialPorLegajo.get(legajo.id) || [];
    const activoEnAlgunaEtapaVieja = historialDeEste.some((h) => {
      const alta = h.fecha_alta || '0000-01-01';
      return alta < fechaIso && h.fecha_baja >= fechaIso;
    });
    if (activoEnAlgunaEtapaVieja) return true;
    const alta = legajo.fecha_alta || '0000-01-01';
    return alta < fechaIso && (!legajo.fecha_baja || legajo.fecha_baja >= fechaIso);
  }

  // Eventos de alta/baja a considerar: cada etapa cerrada del historial +
  // la etapa actual de cada legajo. Un reingreso aporta un ingreso Y un
  // egreso distintos (el de la etapa vieja y el de la nueva), igual que
  // en la práctica real de RRHH.
  interface Evento { legajo: FichadasLegajo; fecha: string; tipo: 'ingreso' | 'egreso'; motivo?: string }
  const eventos: Evento[] = [];
  legajos.forEach((l) => {
    (historialPorLegajo.get(l.id) || []).forEach((h) => {
      if (h.fecha_alta) eventos.push({ legajo: l, fecha: h.fecha_alta, tipo: 'ingreso' });
      eventos.push({ legajo: l, fecha: h.fecha_baja, tipo: 'egreso', motivo: h.motivo_baja });
    });
    if (l.fecha_alta) eventos.push({ legajo: l, fecha: l.fecha_alta, tipo: 'ingreso' });
    if (l.fecha_baja) eventos.push({ legajo: l, fecha: l.fecha_baja, tipo: 'egreso', motivo: l.motivo_baja });
  });

  const meses: RotacionMes[] = [];
  const movimientos: MovimientoRotacion[] = [];

  for (let m = 0; m < 12; m++) {
    if (m >= mesesTranscurridos) {
      // Mes futuro (año actual todavía no llegó ahí): no se inventa nada.
      meses.push({ dotacionInicial: 0, ingresos: 0, despidos: 0, renuncias: 0, acuerdos: 0, jubilaciones: 0, totalEgresos: 0, dotacionFinal: 0, indiceRotacion: 0 });
      continue;
    }
    const inicioMes = `${anio}-${String(m + 1).padStart(2, '0')}-01`;
    const ultimoDia = new Date(Date.UTC(anio, m + 1, 0)).getUTCDate();
    const finMes = `${anio}-${String(m + 1).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;

    const dotacionInicial = legajos.filter((l) => activoAl(l, inicioMes)).length;
    const ingresosDelMes = eventos.filter((e) => e.tipo === 'ingreso' && e.fecha >= inicioMes && e.fecha <= finMes);
    const egresosDelMes = eventos.filter((e) => e.tipo === 'egreso' && e.fecha >= inicioMes && e.fecha <= finMes);

    const despidos = egresosDelMes.filter((e) => e.motivo === 'Despido').length;
    const renuncias = egresosDelMes.filter((e) => e.motivo === 'Renuncia').length;
    const acuerdos = egresosDelMes.filter((e) => e.motivo === 'Acuerdo').length;
    const jubilaciones = egresosDelMes.filter((e) => e.motivo === 'Jubilación').length;
    const totalEgresos = egresosDelMes.length;
    const ingresos = ingresosDelMes.length;
    const dotacionFinal = dotacionInicial + ingresos - totalEgresos;
    const indiceRotacion = dotacionInicial > 0 ? totalEgresos / dotacionInicial : 0;

    ingresosDelMes.forEach((e) => movimientos.push({ nombre: e.legajo.nombre, fecha: e.fecha, tipo: 'ingreso' }));
    egresosDelMes.forEach((e) => movimientos.push({ nombre: e.legajo.nombre, fecha: e.fecha, tipo: 'egreso', motivo: e.motivo }));

    meses.push({ dotacionInicial, ingresos, despidos, renuncias, acuerdos, jubilaciones, totalEgresos, dotacionFinal, indiceRotacion });
  }

  movimientos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { meses, movimientos };
}

// ---------- Vacaciones/Licencias ----------

// Misma fórmula que ya usaba el Excel de RRHH (LIC-CHOF.xls, columna de
// "Días"), con fecha de referencia el 31/12 del año elegido. Para
// antigüedad <= 1 año la fórmula real del Excel es antiguedad*14 (mismas
// 59 celdas revisadas en la revisión final de la rama) -- la misma forma
// que el propio *14 de la escalera para el tramo más joven, solo que sin
// clampear a un 14 plano. Confirmado contra las celdas de fórmula reales:
// solo 4 de 63 usan antiguedad*14/100 (la excepción, no la regla).
export function diasQueCorrespondenPorAntiguedad(fechaAlta: string | null | undefined, anio: number): number | null {
  if (!fechaAlta) return null;
  const [yA, mA, dA] = fechaAlta.split('-').map(Number);
  const altaUtc = Date.UTC(yA, mA - 1, dA);
  const refUtc = Date.UTC(anio, 11, 31);
  const antiguedadAnios = (refUtc - altaUtc) / 86400000 / 365;
  if (antiguedadAnios <= 0) return 0;
  if (antiguedadAnios > 1) {
    if (antiguedadAnios < 5) return 14;
    if (antiguedadAnios < 10) return 21;
    if (antiguedadAnios < 20) return 28;
    return 35;
  }
  return antiguedadAnios * 14;
}

function diasEntre(desde: string, hasta: string): number {
  const [yD, mD, dD] = desde.split('-').map(Number);
  const [yH, mH, dH] = hasta.split('-').map(Number);
  return Math.round((Date.UTC(yH, mH - 1, dH) - Date.UTC(yD, mD - 1, dD)) / 86400000) + 1;
}

export interface ResumenVacacionLegajo {
  idLegajo: string;
  nombre: string;
  area: string;
  diasQueCorresponden: number | null; // null = no calculable (sin fecha_alta)
  diasAsignados: number;
  diasRestantes: number | null; // null si diasQueCorresponden es null
  periodos: FichadasVacacion[]; // los que caen en `anio`, ordenados por desde
}

export function calcularResumenVacaciones(params: {
  legajos: FichadasLegajo[];
  vacaciones: FichadasVacacion[];
  empresaNombrePorId: Map<string, string>;
  anio: number;
}): ResumenVacacionLegajo[] {
  const { legajos, vacaciones, empresaNombrePorId, anio } = params;
  const vacacionesPorLegajo = new Map<string, FichadasVacacion[]>();
  vacaciones.forEach((v) => {
    if (!vacacionesPorLegajo.has(v.legajo)) vacacionesPorLegajo.set(v.legajo, []);
    vacacionesPorLegajo.get(v.legajo)!.push(v);
  });

  return legajos.map((l) => {
    const todasDelLegajo = vacacionesPorLegajo.get(l.id) || [];
    const periodos = todasDelLegajo
      .filter((v) => v.anio === anio)
      .sort((a, b) => a.desde.localeCompare(b.desde));
    const diasQueCorresponden = diasQueCorrespondenPorAntiguedad(l.fecha_alta, anio);
    const diasAsignados = periodos.reduce((acc, v) => acc + diasEntre(v.desde, v.hasta), 0);
    const diasRestantes = diasQueCorresponden === null ? null : diasQueCorresponden - diasAsignados;
    return {
      idLegajo: l.id,
      nombre: l.nombre,
      area: l.empresa ? (empresaNombrePorId.get(l.empresa) || '—') : '—',
      diasQueCorresponden, diasAsignados, diasRestantes, periodos,
    };
  });
}

export interface SolapamientoGrupo {
  nombre: string; // nombre de la otra persona
  desde: string;
  hasta: string;
}

function seSuperponen(aDesde: string, aHasta: string, bDesde: string, bHasta: string): boolean {
  return aDesde <= bHasta && aHasta >= bDesde; // "YYYY-MM-DD" compara bien como texto
}

// Detecta si asignar [desde,hasta] a idLegajo se solapa con algún período
// de otra persona de su mismo grupo de restricción, en cualquier año. Un
// legajo puede estar en más de un grupo -- se juntan todos los
// compañeros de todos sus grupos antes de comparar.
export function detectarSolapamientoGrupo(params: {
  idLegajo: string;
  desde: string;
  hasta: string;
  grupos: FichadasGrupoRestriccion[];
  vacaciones: FichadasVacacion[];
  legajoPorId: Map<string, FichadasLegajo>;
}): SolapamientoGrupo[] {
  const { idLegajo, desde, hasta, grupos, vacaciones, legajoPorId } = params;
  const companerosDeGrupo = new Set<string>();
  grupos.forEach((g) => {
    if (g.legajos.includes(idLegajo)) {
      g.legajos.forEach((id) => { if (id !== idLegajo) companerosDeGrupo.add(id); });
    }
  });
  if (companerosDeGrupo.size === 0) return [];

  const resultado: SolapamientoGrupo[] = [];
  vacaciones.forEach((v) => {
    if (!companerosDeGrupo.has(v.legajo)) return;
    if (!seSuperponen(desde, hasta, v.desde, v.hasta)) return;
    const otro = legajoPorId.get(v.legajo);
    resultado.push({ nombre: otro?.nombre || '—', desde: v.desde, hasta: v.hasta });
  });
  return resultado;
}

// ---------- Liquidación de Vacaciones ----------

// (añoLiquidacion - año de fecha_alta) + 1 -- se cuenta por años
// calendario que abarca el período trabajado, no por años cumplidos
// (verificado contra un caso real: ingreso 2025, liquidación 2026 ->
// antigüedad 2, no 1). Sin fecha_alta: no calculable.
export function calcularAntiguedadPctLiquidacion(fechaAlta: string | null | undefined, anioLiquidacion: number): number | null {
  if (!fechaAlta) return null;
  const anioAlta = Number(fechaAlta.slice(0, 4));
  return (anioLiquidacion - anioAlta) + 1;
}

export interface TramoMes {
  anioMes: string; // "YYYY-MM"
  desde: string; // "YYYY-MM-DD"
  hasta: string; // "YYYY-MM-DD"
  dias: number; // inclusive
}

// Parte [desde,hasta] en tramos que no cruzan de mes calendario -- cada
// tramo tiene su propio "año" para el cálculo de antigüedad de
// liquidación (un período que cruza de diciembre a enero puede tener
// % distinto en cada tramo).
export function partirPeriodoPorMes(desde: string, hasta: string): TramoMes[] {
  const [yD, mD, dD] = desde.split('-').map(Number);
  const [yH, mH, dH] = hasta.split('-').map(Number);
  const hastaUtc = Date.UTC(yH, mH - 1, dH);
  const tramos: TramoMes[] = [];
  let curUtc = Date.UTC(yD, mD - 1, dD);
  while (curUtc <= hastaUtc) {
    const cur = new Date(curUtc);
    const anio = cur.getUTCFullYear();
    const mes = cur.getUTCMonth(); // 0-indexado
    const finDeMesUtc = Date.UTC(anio, mes + 1, 0); // último día de este mes
    const finTramoUtc = Math.min(hastaUtc, finDeMesUtc);
    const dias = Math.round((finTramoUtc - curUtc) / 86400000) + 1;
    tramos.push({
      anioMes: `${anio}-${String(mes + 1).padStart(2, '0')}`,
      desde: new Date(curUtc).toISOString().slice(0, 10),
      hasta: new Date(finTramoUtc).toISOString().slice(0, 10),
      dias,
    });
    curUtc = finTramoUtc + 86400000;
  }
  return tramos;
}

// Promedio en HORAS (ResultadoDia.hE está en minutos) de horas extra de
// los `meses` meses calendario inmediatamente anteriores a
// `mesInicioExclusive` (sin incluirlo), para un legajo puntual.
export function calcularHorasExtraPromedioPorLegajo(
  resultados: ResultadoDia[],
  idLegajo: string,
  mesInicioExclusive: string, // "YYYY-MM"
  meses = 6
): number {
  const [anioInicio, mesInicio] = mesInicioExclusive.split('-').map(Number);
  const indiceInicio = anioInicio * 12 + (mesInicio - 1);
  const indicesVentana = new Set<number>();
  for (let i = 1; i <= meses; i++) indicesVentana.add(indiceInicio - i);

  let totalMinutos = 0;
  resultados.forEach((r) => {
    if (r.idLegajo !== idLegajo) return;
    const [y, m] = r.fecha.split('-').map(Number);
    const indice = y * 12 + (m - 1);
    if (indicesVentana.has(indice)) totalMinutos += r.hE;
  });
  return totalMinutos / 60 / meses;
}

export interface TramoLiquidacion {
  anioMes: string;
  dias: number;
  antiguedadPct: number;
  montoHorasExtra: number;
  montoAntiguedad: number;
  totalMensual: number;
  porDia: number;
  vacacionesBase: number;
  plusVacacional: number;
  antiguedadPlusVacacional: number;
  bruto: number;
  descuentoJubilacion: number;
  descuentoLey19032: number;
  descuentoObraSocial: number;
  descuentoAnsal: number;
  descuentoCuotaSindical: number;
  descuentoSeguroSepelio: number;
  totalDescuentos: number;
  neto: number;
}

// Replica exacta de las fórmulas del Excel de RRHH (ACTIS TOBIAS.xls).
// Un período que cruza de mes se parte en tramos (partirPeriodoPorMes);
// cada tramo usa el mismo basico/horasExtraPromedio/categoria, pero su
// propio antiguedadPct (el año de ESE tramo).
export function calcularLiquidacionVacaciones(params: {
  basico: number;
  fechaAlta: string | null | undefined;
  categoria: FichadasCategoria;
  horasExtraPromedio: number;
  desde: string;
  hasta: string;
}): { basico: number; horasExtraPromedio: number; tramos: TramoLiquidacion[]; bruto: number; totalDescuentos: number; neto: number } | null {
  const { basico, fechaAlta, categoria, horasExtraPromedio, desde, hasta } = params;
  if (!fechaAlta) return null;
  if (!categoria.divisor_mensual || categoria.divisor_mensual <= 0) return null;

  const valorHoraExtra = (basico / 24 / 8) * 1.5;
  const montoHorasExtra = valorHoraExtra * horasExtraPromedio;

  const tramos: TramoLiquidacion[] = partirPeriodoPorMes(desde, hasta).map((t) => {
    const anioTramo = Number(t.anioMes.slice(0, 4));
    const antiguedadPct = calcularAntiguedadPctLiquidacion(fechaAlta, anioTramo)!;
    const montoAntiguedad = (basico + montoHorasExtra) * (antiguedadPct / 100);
    const totalMensual = basico + montoHorasExtra + montoAntiguedad;
    const porDia = totalMensual / categoria.divisor_mensual;
    const vacacionesBase = porDia * t.dias;
    const plusVacacional = categoria.plus_vacacional * t.dias;
    const antiguedadPlusVacacional = plusVacacional * (antiguedadPct / 100);
    const bruto = vacacionesBase + plusVacacional + antiguedadPlusVacacional;
    const descuentoJubilacion = bruto * (categoria.pct_jubilacion / 100);
    const descuentoLey19032 = bruto * (categoria.pct_ley19032 / 100);
    const descuentoObraSocial = bruto * (categoria.pct_obra_social / 100);
    const descuentoAnsal = bruto * (categoria.pct_ansal / 100);
    const descuentoCuotaSindical = bruto * (categoria.pct_cuota_sindical / 100);
    const descuentoSeguroSepelio = bruto * (categoria.pct_seguro_sepelio / 100);
    const totalDescuentos = descuentoJubilacion + descuentoLey19032 + descuentoObraSocial + descuentoAnsal + descuentoCuotaSindical + descuentoSeguroSepelio;
    const neto = bruto - totalDescuentos;
    return {
      anioMes: t.anioMes, dias: t.dias, antiguedadPct, montoHorasExtra, montoAntiguedad, totalMensual, porDia,
      vacacionesBase, plusVacacional, antiguedadPlusVacacional, bruto,
      descuentoJubilacion, descuentoLey19032, descuentoObraSocial, descuentoAnsal, descuentoCuotaSindical, descuentoSeguroSepelio,
      totalDescuentos, neto,
    };
  });

  return {
    basico, horasExtraPromedio,
    tramos,
    bruto: tramos.reduce((a, t) => a + t.bruto, 0),
    totalDescuentos: tramos.reduce((a, t) => a + t.totalDescuentos, 0),
    neto: tramos.reduce((a, t) => a + t.neto, 0),
  };
}

export interface LiquidacionSueldoMensual {
  basico: number;
  antiguedadPct: number;
  horasExtraMes: number;
  montoHorasExtra: number;
  montoAntiguedad: number;
  brutoSujetoRetencion: number;
  diasTrabajados: number;
  tarifaComida: number;
  tarifaEspecial: number;
  montoViaticos: number;
  bruto: number;
  descuentoJubilacion: number;
  descuentoLey19032: number;
  descuentoObraSocial: number;
  descuentoAnsal: number;
  descuentoCuotaSindical: number;
  descuentoSeguroSepelio: number;
  totalDescuentos: number;
  neto: number;
}

// Sueldo mensual de un legajo administrativo: básico + horas extra REALES de
// ese mes (a diferencia de la liquidación de vacaciones, que promedia 6
// meses) + antigüedad − descuentos + viáticos = neto. A diferencia de
// calcularLiquidacionVacaciones, acá el básico YA es el sueldo del mes
// completo -- no se prorratea por día ni se suma plus vacacional. Los
// viáticos 4.1.12 (Comida) y 4.1.13 (Especial) se pagan por día trabajado y
// NO entran en la base de los 6 descuentos -- confirmado contra recibos de
// sueldo reales: esa base es solo básico+horas extra+antigüedad
// (brutoSujetoRetencion), los viáticos se suman recién al final.
export function calcularLiquidacionSueldoMensual(params: {
  basico: number;
  fechaAlta: string | null | undefined;
  categoria: FichadasCategoria;
  horasExtraMes: number; // en HORAS, no minutos
  anioMes: string; // "YYYY-MM"
  diasTrabajados: number;
  tarifaComida: number;
  tarifaEspecial: number;
}): LiquidacionSueldoMensual | null {
  const { basico, fechaAlta, categoria, horasExtraMes, anioMes, diasTrabajados, tarifaComida, tarifaEspecial } = params;
  if (!fechaAlta) return null;
  const anio = Number(anioMes.slice(0, 4));
  const antiguedadPct = calcularAntiguedadPctLiquidacion(fechaAlta, anio);
  if (antiguedadPct === null) return null;

  const valorHoraExtra = (basico / 24 / 8) * 1.5;
  const montoHorasExtra = valorHoraExtra * horasExtraMes;
  const montoAntiguedad = (basico + montoHorasExtra) * (antiguedadPct / 100);
  const brutoSujetoRetencion = basico + montoHorasExtra + montoAntiguedad;

  const montoViaticos = diasTrabajados * (tarifaComida + tarifaEspecial);
  const bruto = brutoSujetoRetencion + montoViaticos;

  const descuentoJubilacion = brutoSujetoRetencion * (categoria.pct_jubilacion / 100);
  const descuentoLey19032 = brutoSujetoRetencion * (categoria.pct_ley19032 / 100);
  const descuentoObraSocial = brutoSujetoRetencion * (categoria.pct_obra_social / 100);
  const descuentoAnsal = brutoSujetoRetencion * (categoria.pct_ansal / 100);
  const descuentoCuotaSindical = brutoSujetoRetencion * (categoria.pct_cuota_sindical / 100);
  const descuentoSeguroSepelio = brutoSujetoRetencion * (categoria.pct_seguro_sepelio / 100);
  const totalDescuentos = descuentoJubilacion + descuentoLey19032 + descuentoObraSocial + descuentoAnsal + descuentoCuotaSindical + descuentoSeguroSepelio;
  const neto = brutoSujetoRetencion - totalDescuentos + montoViaticos;

  return {
    basico, antiguedadPct, horasExtraMes, montoHorasExtra, montoAntiguedad, brutoSujetoRetencion,
    diasTrabajados, tarifaComida, tarifaEspecial, montoViaticos, bruto,
    descuentoJubilacion, descuentoLey19032, descuentoObraSocial, descuentoAnsal, descuentoCuotaSindical, descuentoSeguroSepelio,
    totalDescuentos, neto,
  };
}

// Básico vigente de un legajo a una fecha puntual -- resuelve contra los
// tramos de sueldos_basico_historial (vigencia_desde <= fecha <=
// vigencia_hasta, o vigencia_hasta vacío = tramo todavía abierto). Si hay
// más de un tramo que la cubre (no debería pasar en uso normal), gana el de
// vigencia_desde más reciente. Devuelve null si ningún tramo cubre esa
// fecha -- las pantallas que llaman esto no deben inventar un básico, tienen
// que avisar y no calcular.
export function basicoVigente(historial: SueldosBasicoHistorial[], legajoId: string, fecha: string): number | null {
  const tramos = historial.filter((h) =>
    h.legajo === legajoId && h.vigencia_desde <= fecha && (!h.vigencia_hasta || h.vigencia_hasta >= fecha)
  );
  if (tramos.length === 0) return null;
  tramos.sort((a, b) => b.vigencia_desde.localeCompare(a.vigencia_desde));
  return tramos[0].basico;
}
