import type { FichadasGrupoRestriccion, FichadasLegajo, FichadasVacacion, HistorialLegajo } from '../../types';
import { CAUSAS_AUSENTISMO, CAUSA_SIN_JUSTIFICAR, dotacionPorAreaEnMes, type ResultadoDia } from './motorFichadas';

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
