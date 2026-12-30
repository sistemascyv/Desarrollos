export type Rol = 'admin' | 'operador';

export interface BaseRecord {
  id: string;
  created: string;
  updated: string;
}

export interface Chofer extends BaseRecord {
  nombre: string;
  localidad?: string;
  activo: boolean;
  legajo?: string; // relación a fichadas_legajos (id)
  expand?: { legajo?: FichadasLegajo };
}

export interface CelularEquipo extends BaseRecord {
  codigo: string;
  marca_modelo: string;
  imei: string;
  numero_serie?: string;
  condicion: 'nuevo' | 'usado';
  fecha_alta: string; // "YYYY-MM-DD"
  estado: 'disponible' | 'entregado' | 'en_reparacion' | 'perdido_robado' | 'baja';
}

export interface CelularLinea extends BaseRecord {
  numero: string;
  sim?: string;
  abono?: string;
  estado: 'en_uso' | 'libre' | 'alarma' | 'suspendida' | 'baja';
}

// Respuesta de GET /api/celulares/personas -- subconjunto de
// fichadas_legajos sin sueldo/categoria/motivo_baja (el modulo
// "celulares" no tiene acceso directo a esa coleccion).
export interface CelularPersona {
  id: string;
  nombre: string;
  dni?: string;
  nro_legajo?: string;
  empresa?: string;
  estado: boolean;
}

export interface CelularMovimiento extends BaseRecord {
  fecha: string; // "YYYY-MM-DD"
  tipo: 'entrega' | 'devolucion' | 'reparacion' | 'vuelta_reparacion' | 'perdido_robado' | 'baja';
  equipo: string;
  persona?: string;
  responsable_externo?: string;
  linea?: string;
  equipo_anterior?: string;
  costo?: number;
  taller?: string;
  accesorios?: string;
  acta_firmada?: boolean;
  observaciones?: string;
  anulado?: boolean;
  usuario?: string;
  // "persona" nunca se expande vía PocketBase: el módulo "celulares" no
  // tiene acceso directo a fichadas_legajos, así que el nombre se resuelve
  // en el frontend contra GET /api/celulares/personas.
  expand?: {
    equipo?: CelularEquipo;
    linea?: CelularLinea;
    equipo_anterior?: CelularEquipo;
  };
}

export interface ValeCaja extends BaseRecord {
  numero: number;
  fecha: string;
  chofer: string;
  nombre_firma?: string;
  importe: number;
  moneda: 'ARS' | 'BRL' | 'USD';
  observacion1?: string;
  observacion2?: string;
  usado: boolean;
  periodo_desde?: string; // "YYYY-MM-DD", rango de la rendición que lo usó -- vacío si no está usado
  periodo_hasta?: string;
  creado_por?: string;
  sucursal?: Sucursal;
}

export interface Recibo extends BaseRecord {
  numero: number;
  fecha: string;
  recibido_de: string;
  importe: number;
  moneda: 'ARS' | 'USD';
  concepto?: string;
  creado_por?: string;
  sucursal?: Sucursal;
}

export interface Vehiculo extends BaseRecord {
  codigo: string;
  patente?: string;
  marca_modelo?: string;
  activo: boolean;
  codigo_megatrans?: string; // vacío/ausente = unidad de Pressa, igual que en pb_hooks
}

export interface Cliente extends BaseRecord {
  nombre: string;
  cuit?: string;
  activo: boolean;
}

export interface Ruta extends BaseRecord {
  origen: string;
  destino: string;
  cliente?: string;
  km_reales?: number;
  km_convenio?: number;
  activo: boolean;
}

export interface Tarifa extends BaseRecord {
  mes: string; // "YYYY-MM"
  tarifa_km: number;
  valor_viatico_noche?: number;
  creado_por?: string; // lo completa el servidor
  editado_por?: string;
}

// Un mes en esta lista no admite cambios en tramos ni tarifas hasta que un
// admin lo reabra (pb_hooks/planilla.pb.js).
export interface PeriodoCerrado extends BaseRecord {
  mes: string; // "YYYY-MM"
  cerrado_por?: string;
}

export interface Tramo extends BaseRecord {
  tractor?: string;
  dia_salida: string; // "YYYY-MM-DD"
  hora_salida?: string;
  dia_llegada?: string;
  hora_llegada?: string;
  origen?: string;
  destino?: string;
  cliente?: string;
  es_posicionamiento?: boolean;
  es_aguas_gaseosas?: boolean;
  peajes?: number;
  gastos_varios?: number;
  km_alargue?: number;
  km_zona_120?: number;
  comida_viaje?: number;
  comida_internacional?: number;
  entrega_retiro_sfco?: number;
  interrupcion?: number;
  cyd_manual?: number;
  control_gral?: number;
  descanso?: number;
  vale_nro?: string;
  vale_importe?: number;
  total_gastos?: number;
  km_recorridos?: number;
  km_dobles?: number;
  control?: boolean;
  permanencia?: number;
  cruce_frontera?: number;
  litros_consumidos?: number;
  litros_intermedios?: number; // repostaje en ruta (no en el inicio/fin del viaje)
  litros_equipo_frio?: number;
  chofer: string;
  mes: string; // "YYYY-MM", calculado de dia_salida
  creado_por?: string; // los completa el servidor (auditoría)
  editado_por?: string;
}

export interface Usuario extends BaseRecord {
  username: string;
  email?: string;
  nombre?: string;
  rol: Rol;
  activo: boolean;
  modulos?: string[];
  sucursal?: 'cordoba' | 'san_francisco' | 'rosario' | 'buenos_aires';
}

export type Sucursal = 'cordoba' | 'san_francisco' | 'rosario' | 'buenos_aires';

export interface Cotizacion extends BaseRecord {
  numero: string;
  fecha: string;
  trafico_origen: Sucursal;
  trafico_destino: Sucursal;
  sucursal?: Sucursal;
  paga_en: 'origen' | 'destino';
  categoria?: 'seco' | 'frio' | 'congelado';
  cliente?: string;
  cliente_nombre?: string; // cliente nuevo cargado a mano, cuando `cliente` esta vacio
  solicitado_por?: string;
  telefono?: string;
  email?: string;
  lugar_carga?: string;
  lugar_descarga?: string;
  tipo_mercaderia?: string;
  observacion?: string;
  seguro_activo: boolean;
  seguro_porcentaje: number;
  cambio_zona_activo: boolean;
  cambio_zona_porcentaje: number;
  cambio_zona: number;
  contra_reembolso: number;
  taxi_flet: number;
  sub_total: number;
  recargo: number;
  seguro: number;
  neto_gravado: number;
  iva: number;
  total: number;
  creado_por?: string;
}

export interface CotizacionItem extends BaseRecord {
  cotizacion: string;
  kilos: number;
  m3: number;
  bultos: number;
  valor_declarado: number;
  precio: number;
  total: number;
}

export type EstadoCheque = 'pendiente' | 'aceptado' | 'rechazado';

export interface BcraRechazo {
  causal: string | null;
  entidad: number | null;
  nroCheque: number | string;
  fechaRechazo: string;
  monto: number;
  fechaPago: string | null;
  fechaPagoMulta: string | null;
  estadoMulta: string | null;
  enRevision: boolean;
  procesoJud: boolean;
}

export interface BcraDeuda {
  entidad: string | null;
  situacion: number | null;
  monto: number | null;
  diasAtrasoPago?: number | null;
  refinanciaciones?: boolean;
  recategorizacionOblig?: boolean;
  situacionJuridica?: boolean;
  irrecDisposicionTecnica?: boolean;
  enRevision?: boolean;
  procesoJud?: boolean;
}

export interface BcraDeudaHistorica {
  periodo: string | null;
  entidad: string | null;
  situacion: number | null;
  monto: number | null;
  enRevision?: boolean;
  procesoJud?: boolean;
}

export interface BcraResultado {
  cuit: string;
  denominacion: string | null;
  tieneRechazados: boolean;
  rechazos: BcraRechazo[];
}

// Reporte completo de un CUIT para el módulo Central de Deudores — sin
// "tieneRechazados" (eso es un resumen puntual de Control de Cheques),
// con deuda actual e histórica siempre presentes.
export interface DeudorReporte {
  cuit: string;
  denominacion: string | null;
  deudaActual: BcraDeuda[];
  deudaHistorica: BcraDeudaHistorica[];
  rechazos: BcraRechazo[];
}

// Situaciones del BCRA (Central de Deudores): 0 sin información, 1
// normal, 2 seguimiento especial, 3 con problemas, 4 alto riesgo de
// insolvencia, 5/6 irrecuperable.
export const SITUACION_BCRA: Record<number, string> = {
  0: 'Sin información',
  1: 'Situación normal',
  2: 'Seguimiento especial',
  3: 'Con problemas',
  4: 'Alto riesgo de insolvencia',
  5: 'Irrecuperable',
  6: 'Irrecuperable',
};

export interface Cheque extends BaseRecord {
  imagen: string;
  cuit_emisor: string;
  emisor_nombre?: string;
  numero_cheque?: string;
  monto?: number;
  estado: EstadoCheque;
  bcra_consultado?: boolean;
  bcra_tiene_rechazados?: boolean;
  bcra_detalle?: BcraResultado;
  bcra_fecha_consulta?: string;
  notas?: string;
}

export interface ReporteArchivo extends BaseRecord {
  tipo: 'combustible' | 'cubiertas';
  nombre_archivo: string;
  usuario?: string;
  datos: unknown;
  expand?: { usuario?: Usuario };
}

// Fichadas (RRHH) — análisis del reloj biométrico. `dias` describe la
// semana completa (7 entradas) de una plantilla de horario u horario
// personalizado: cada día trae sus pares [entradaMin, salidaMin] (0-1439,
// minutos desde medianoche) — más de un par = turno partido.
export interface DiaHorario {
  dia: number; // 1=lunes .. 7=domingo
  trabaja: boolean;
  pares: [number, number][];
}

export interface FichadasEmpresa extends BaseRecord {
  nombre: string;
}

export interface FichadasHorario extends BaseRecord {
  nombre: string;
  dias: DiaHorario[];
}

export interface HoraExtraFija {
  dia: number; // 1=lunes .. 7=domingo, mismo criterio que DiaHorario
  horas: number;
}

export interface FichadasLegajo extends BaseRecord {
  nro_legajo?: string;
  nro_tarjeta: string;
  nombre: string;
  dni?: string;
  empresa?: string;
  horario?: string;
  dias_personalizados?: DiaHorario[] | null;
  horas_extra_fijas?: HoraExtraFija[] | null;
  horas_extra_fijas_desde?: string; // "YYYY-MM-DD", opcional -- vacío = sin corte, se aplica siempre (igual que antes de este campo)
  estado: boolean;
  fecha_alta?: string; // "YYYY-MM-DD", opcional -- vacío en legajos de antes del sistema
  fecha_baja?: string; // "YYYY-MM-DD", opcional -- si está cargada, estado = false
  motivo_baja?: string; // una de MOTIVOS_BAJA (motor.ts), solo si fecha_baja está cargada
  categoria?: string;
  basico?: number;
  expand?: { empresa?: FichadasEmpresa; horario?: FichadasHorario; categoria?: FichadasCategoria };
}

// Una fila por cada etapa laboral YA CERRADA de un legajo (reingresos) --
// se crea al "Reactivar" en PersonalPage.tsx, antes de abrir la etapa nueva.
export interface HistorialLegajo extends BaseRecord {
  legajo: string;
  fecha_alta?: string; // "YYYY-MM-DD", opcional -- igual criterio que FichadasLegajo.fecha_alta ("de antes")
  fecha_baja: string; // "YYYY-MM-DD", siempre cargada -- toda fila de historial es una etapa cerrada
  motivo_baja: string; // una de MOTIVOS_BAJA (motor.ts)
}

export interface FichadasMarca extends BaseRecord {
  legajo?: string;
  tarjeta: string;
  fecha: string; // "YYYY-MM-DD"
  hora: string; // "HH:MM"
  minutos: number;
  deposito?: string;
  reloj?: string;
  archivo_origen?: string;
}

export interface FichadasNovedad extends BaseRecord {
  legajo: string;
  fecha: string;
  texto: string;
  causa?: string;
}

export interface FichadasFeriado extends BaseRecord {
  fecha: string;
  nombre?: string;
}

export interface FichadasConfiguracion extends BaseRecord {
  horas_posibles_mensuales: number;
}

export interface FichadasVacacion extends BaseRecord {
  legajo: string;
  desde: string; // "YYYY-MM-DD"
  hasta: string; // "YYYY-MM-DD"
  anio: number; // temporada a la que pertenece (ej. 2026), independiente de desde/hasta
  comentario?: string;
  notificado?: boolean;
  expand?: { legajo?: FichadasLegajo };
}

export interface FichadasGrupoRestriccion extends BaseRecord {
  nombre?: string;
  legajos: string[];
  expand?: { legajos?: FichadasLegajo[] };
}

export interface FichadasVacacionNota extends BaseRecord {
  fecha: string; // "YYYY-MM-DD"
  grupo: string; // id de fichadas_empresas (área real, ver 1789570000_fichadas_vacaciones_notas_grupo_area.js)
  texto: string;
}

export interface FichadasCategoria extends BaseRecord {
  nombre: string;
  basico_sugerido?: number;
  plus_vacacional: number;
  divisor_mensual: number;
  pct_jubilacion: number;
  pct_ley19032: number;
  pct_obra_social: number;
  pct_ansal: number;
  pct_cuota_sindical: number;
  pct_seguro_sepelio: number;
}

export interface SueldosTarifaViaje extends BaseRecord {
  nombre: string;
  valor: number;
}

export interface SueldosBasicoHistorial extends BaseRecord {
  legajo: string;
  categoria: string;
  basico: number;
  vigencia_desde: string; // "YYYY-MM-DD"
  vigencia_hasta?: string; // "YYYY-MM-DD", vacío = tramo vigente actual
}

export interface SueldosLiquidacion extends BaseRecord {
  legajo: string;
  tipo: 'administrativo' | 'chofer';
  periodo: string; // "YYYY-MM"
  bruto: number;
  total_descuentos: number;
  neto: number;
  // LiquidacionSueldoMensual (motor.ts) si tipo="administrativo", o
  // ResultadoLiquidacionChofer (LiquidacionChoferesSub.tsx) si tipo="chofer"
  // -- mismo patrón que ReporteArchivo.datos, se castea al tipo real donde
  // se lee, según el campo "tipo".
  detalle: unknown;
  calculado_por?: string;
  expand?: { legajo?: FichadasLegajo };
}

export interface RendicionChofer extends BaseRecord {
  chofer: string;
  periodo_desde: string; // "YYYY-MM-DD"
  periodo_hasta: string; // "YYYY-MM-DD"
  total_a_liquidar: number;
  // { choferNombre, tramos, vales, summary, generadoPor } -- ver RendicionDetalle
  // en PlanillaChoferesPage.tsx. Mismo patrón que SueldosLiquidacion.detalle /
  // ReporteArchivo.datos: json sin tipar, se castea al tipo real donde se lee.
  detalle: unknown;
  guardado_por?: string;
  vales_desactualizados?: boolean;
  expand?: { chofer?: Chofer };
}

export interface ValeCajaHistorial extends BaseRecord {
  vale: string; // id del vale (relation a vales_caja)
  accion: 'usar' | 'liberar';
  periodo_desde?: string; // "YYYY-MM-DD" -- solo presente cuando accion="usar"
  periodo_hasta?: string;
  usuario?: string;
  expand?: { vale?: ValeCaja };
}

export interface ModuleDef {
  id: string;
  label: string;
  group: string;
  path: string; // ej: "liquidacion/planilla-choferes"
}

export const MODULES: ModuleDef[] = [
  { id: 'planilla_choferes', label: 'Planilla Choferes', group: 'RRHH', path: 'liquidacion/planilla-choferes' },
  { id: 'control_cheques', label: 'Control de Cheques', group: 'TESORERIA', path: 'finanzas/control-cheques' },
  { id: 'central_deudores', label: 'Central de Deudores', group: 'TESORERIA', path: 'finanzas/central-deudores' },
  { id: 'vale_caja', label: 'Vale de Caja', group: 'TESORERIA', path: 'finanzas/vale-de-caja' },
  { id: 'recibos', label: 'Recibos', group: 'TESORERIA', path: 'finanzas/recibos' },
  { id: 'consumo_combustible', label: 'Consumo de Combustible', group: 'MANTENIMIENTO', path: 'flota/consumo-combustible' },
  { id: 'panel_cubiertas', label: 'Panel de Cubiertas', group: 'MANTENIMIENTO', path: 'flota/panel-cubiertas' },
  { id: 'flota_posicion', label: 'Posición de Flota', group: 'MANTENIMIENTO', path: 'flota/posicion' },
  { id: 'vehiculos', label: 'Vehículos / Tractores', group: 'MANTENIMIENTO', path: 'flota/vehiculos' },
  { id: 'rutas_frecuentes', label: 'Rutas Frecuentes', group: 'MANTENIMIENTO', path: 'flota/rutas-frecuentes' },
  { id: 'fichadas', label: 'Fichadas', group: 'RRHH', path: 'rrhh/fichadas' },
  { id: 'personal', label: 'Personal', group: 'RRHH', path: 'rrhh/personal' },
  { id: 'sueldos', label: 'Sueldos', group: 'RRHH', path: 'rrhh/sueldos' },
  { id: 'vacaciones', label: 'Vacaciones', group: 'RRHH', path: 'rrhh/vacaciones' },
  { id: 'reportes', label: 'Reportes', group: 'RRHH', path: 'rrhh/reportes' },
  { id: 'celulares', label: 'Stock de Celulares', group: 'RRHH', path: 'rrhh/celulares' },
  { id: 'bot_tarifas', label: 'Actualizar Tarifas', group: 'COMERCIAL', path: 'comercial/bot-tarifas' },
  { id: 'cuadro_tarifario', label: 'Tarifas', group: 'COMERCIAL', path: 'comercial/tarifas' },
  { id: 'cotizador', label: 'Cotizador', group: 'COMERCIAL', path: 'comercial/cotizador' },
  { id: 'clientes', label: 'Clientes', group: 'COMERCIAL', path: 'comercial/clientes' },
];

// Resultado de una corrida del Bot Act Tarifas (Python + Selenium, corre en
// una PC de la oficina) contra el sistema de ventas de terceros.
export interface SucursalTarifaAjuste {
  antes: string | null;
  despues: string | null;
  cambio_pct: number | null;
  ok: boolean;
}

export interface TarifaBotAjuste extends BaseRecord {
  porcentaje: number;
  exito?: boolean;
  sucursales?: Record<string, SucursalTarifaAjuste>;
  basicas?: Record<string, SucursalTarifaAjuste>;
  error?: string;
  ejecutado_por?: string;
  entorno?: 'test' | 'produccion' | 'manual' | '';
}

export interface CuadroTarifarioFila extends BaseRecord {
  categoria: 'seco' | 'frio' | 'congelado';
  rango_kg_desde: number;
  rango_kg_hasta: number;
  rango_m3_desde?: number;
  rango_m3_hasta?: number;
  valores?: Record<string, number>; // solo seco: CC,CS,CR,CB,RR,RS,RB,SS,SB,BB
  valor?: number; // solo frio/congelado
  por_unidad?: boolean; // solo seco: true = el valor es precio por Kg, no monto fijo por banda
}

// Coleccion de un solo registro -- minimo de flete por sucursal, se
// actualiza junto con el resto del cuadro al aplicar el %.
export interface CuadroTarifarioMinimos extends BaseRecord {
  cordoba: number;
  san_francisco: number;
  rosario: number;
  buenos_aires: number;
}
