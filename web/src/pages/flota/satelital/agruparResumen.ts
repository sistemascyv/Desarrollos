export interface FilaResumenDiario {
  alias: string;
  proveedor: 'pressa' | 'megatrans';
  fecha: string; // YYYY-MM-DD
  km: number;
  horas_uso: number;
  hora_inicio_actividad: string;
  hora_fin_actividad: string;
  paradas_cantidad: number;
  paradas_duracion_minutos: number;
  velocidad_maxima: number;
  minutos_exceso_velocidad: number;
  puntos_recibidos: number;
}

export interface FilaAgrupada {
  periodo: string; // "YYYY-MM-DD" (día), "YYYY-Www" (semana) o "YYYY-MM" (mes)
  km: number;
  horas_uso: number;
  paradas_cantidad: number;
  paradas_duracion_minutos: number;
  velocidad_maxima: number;
  minutos_exceso_velocidad: number;
}

// Semana ISO-8601 (lunes a domingo), identificada como "YYYY-Www" -- mismo
// criterio estándar que evita que una semana quede repartida de forma
// ambigua entre dos años en el cambio de año.
function claveSemanaISO(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const fechaUtc = new Date(Date.UTC(y, m - 1, d));
  const diaIso = (fechaUtc.getUTCDay() + 6) % 7; // 0 = lunes
  fechaUtc.setUTCDate(fechaUtc.getUTCDate() - diaIso + 3); // jueves de esa semana
  const primerJueves = new Date(Date.UTC(fechaUtc.getUTCFullYear(), 0, 4));
  const numeroSemana = 1 + Math.round(((fechaUtc.getTime() - primerJueves.getTime()) / 86400000 - 3 + ((primerJueves.getUTCDay() + 6) % 7)) / 7);
  return `${fechaUtc.getUTCFullYear()}-W${String(numeroSemana).padStart(2, '0')}`;
}

// Agrupa filas diarias de flota_resumen_diario por día/semana/mes: la
// mayoría de los campos se SUMAN entre los días del período, y
// velocidad_maxima se queda con el PICO más alto -- criterio aprobado en
// docs/superpowers/specs/2026-12-29-flota-datos-nocturnos-reportes-design.md.
export function agruparResumen(filas: FilaResumenDiario[], modo: 'dia' | 'semana' | 'mes'): FilaAgrupada[] {
  if (modo === 'dia') {
    return [...filas]
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((f) => ({
        periodo: f.fecha,
        km: f.km,
        horas_uso: f.horas_uso,
        paradas_cantidad: f.paradas_cantidad,
        paradas_duracion_minutos: f.paradas_duracion_minutos,
        velocidad_maxima: f.velocidad_maxima,
        minutos_exceso_velocidad: f.minutos_exceso_velocidad,
      }));
  }

  const claveDe = modo === 'semana' ? claveSemanaISO : (fecha: string) => fecha.slice(0, 7);
  const porPeriodo = new Map<string, FilaAgrupada>();
  for (const f of filas) {
    const periodo = claveDe(f.fecha);
    const acumulado = porPeriodo.get(periodo);
    if (!acumulado) {
      porPeriodo.set(periodo, {
        periodo,
        km: f.km,
        horas_uso: f.horas_uso,
        paradas_cantidad: f.paradas_cantidad,
        paradas_duracion_minutos: f.paradas_duracion_minutos,
        velocidad_maxima: f.velocidad_maxima,
        minutos_exceso_velocidad: f.minutos_exceso_velocidad,
      });
    } else {
      acumulado.km += f.km;
      acumulado.horas_uso += f.horas_uso;
      acumulado.paradas_cantidad += f.paradas_cantidad;
      acumulado.paradas_duracion_minutos += f.paradas_duracion_minutos;
      acumulado.minutos_exceso_velocidad += f.minutos_exceso_velocidad;
      if (f.velocidad_maxima > acumulado.velocidad_maxima) acumulado.velocidad_maxima = f.velocidad_maxima;
    }
  }
  return [...porPeriodo.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}
