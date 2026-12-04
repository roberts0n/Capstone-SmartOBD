import {
  normalizarCategoriasDtcActual,
  type CategoriasDtcActual,
} from './ResultadoDtcSnapshot.ts';

export interface DefinicionLecturaActual {
  pid: string;
  nombre: string;
  unidad: string;
}

// actualizo estos datos desde el catalogo; las formulas siguen en mode01
export const LECTURAS_ACTUALES_OBD: readonly DefinicionLecturaActual[] = [
  {
    pid: '0104',
    nombre: 'Carga calculada del motor',
    unidad: '%',
  },
  {
    pid: '0105',
    nombre: 'Temperatura del refrigerante',
    unidad: '°C',
  },
  {
    pid: '010A',
    nombre: 'Presión de combustible',
    unidad: 'kPa',
  },
  {
    pid: '010B',
    nombre: 'Presión del múltiple de admisión',
    unidad: 'kPa',
  },
  {
    pid: '010C',
    nombre: 'RPM del motor',
    unidad: 'rpm',
  },
  {
    pid: '010D',
    nombre: 'Velocidad del vehículo',
    unidad: 'km/h',
  },
  {
    pid: '010E',
    nombre: 'Avance de encendido',
    unidad: '°',
  },
  {
    pid: '010F',
    nombre: 'Temperatura del aire de admisión',
    unidad: '°C',
  },
  {
    pid: '0110',
    nombre: 'Caudal de aire MAF',
    unidad: 'g/s',
  },
  {
    pid: '0111',
    nombre: 'Posición de la mariposa',
    unidad: '%',
  },
  {
    pid: '011F',
    nombre: 'Tiempo desde el arranque',
    unidad: 's',
  },
  {
    pid: '0121',
    nombre: 'Distancia recorrida con MIL encendida',
    unidad: 'km',
  },
  {
    pid: '0122',
    nombre: 'Presión del riel relativa al vacío',
    unidad: 'kPa',
  },
  {
    pid: '0123',
    nombre: 'Presión manométrica del riel (inyección directa)',
    unidad: 'kPa',
  },
  {
    pid: '012C',
    nombre: 'EGR solicitada',
    unidad: '%',
  },
  {
    pid: '012D',
    nombre: 'Error de EGR',
    unidad: '%',
  },
  {
    pid: '012E',
    nombre: 'Purga evaporativa comandada',
    unidad: '%',
  },
  {
    pid: '012F',
    nombre: 'Nivel del tanque de combustible',
    unidad: '%',
  },
  {
    pid: '0130',
    nombre: 'Ciclos de calentamiento desde borrado de DTC',
    unidad: 'ciclos',
  },
  {
    pid: '0131',
    nombre: 'Distancia desde borrado de DTC',
    unidad: 'km',
  },
  {
    pid: '0132',
    nombre: 'Presión de vapor EVAP',
    unidad: 'Pa',
  },
  {
    pid: '0133',
    nombre: 'Presión barométrica',
    unidad: 'kPa',
  },
  {
    pid: '013C',
    nombre: 'Temperatura del catalizador banco 1 sensor 1',
    unidad: '°C',
  },
  {
    pid: '013D',
    nombre: 'Temperatura del catalizador banco 2 sensor 1',
    unidad: '°C',
  },
  {
    pid: '013E',
    nombre: 'Temperatura del catalizador banco 1 sensor 2',
    unidad: '°C',
  },
  {
    pid: '013F',
    nombre: 'Temperatura del catalizador banco 2 sensor 2',
    unidad: '°C',
  },
  {
    pid: '0142',
    nombre: 'Voltaje del módulo de control',
    unidad: 'V',
  },
  {
    pid: '0143',
    nombre: 'Carga absoluta',
    unidad: '%',
  },
  {
    pid: '0144',
    nombre: 'Relación de equivalencia solicitada (lambda)',
    unidad: 'lambda',
  },
  {
    pid: '0145',
    nombre: 'Posición relativa de la mariposa',
    unidad: '%',
  },
  {
    pid: '0146',
    nombre: 'Temperatura ambiente',
    unidad: '°C',
  },
  {
    pid: '0147',
    nombre: 'Posición absoluta de la mariposa B',
    unidad: '%',
  },
  {
    pid: '0148',
    nombre: 'Posición absoluta de la mariposa C',
    unidad: '%',
  },
  {
    pid: '0149',
    nombre: 'Posición del pedal D',
    unidad: '%',
  },
  {
    pid: '014A',
    nombre: 'Posición del pedal E',
    unidad: '%',
  },
  {
    pid: '014B',
    nombre: 'Posición del pedal F',
    unidad: '%',
  },
  {
    pid: '014C',
    nombre: 'Actuador de la mariposa solicitado',
    unidad: '%',
  },
  {
    pid: '014D',
    nombre: 'Tiempo de funcionamiento con MIL encendida',
    unidad: 'min',
  },
  {
    pid: '014E',
    nombre: 'Tiempo desde borrado de DTC',
    unidad: 'min',
  },
  {
    pid: '0152',
    nombre: 'Porcentaje de etanol',
    unidad: '%',
  },
  {
    pid: '0153',
    nombre: 'Presión absoluta de vapor EVAP',
    unidad: 'kPa',
  },
  {
    pid: '0154',
    nombre: 'Presión de vapor EVAP de rango ampliado',
    unidad: 'Pa',
  },
  {
    pid: '0159',
    nombre: 'Presión absoluta del riel',
    unidad: 'kPa',
  },
  {
    pid: '015A',
    nombre: 'Posición relativa del pedal',
    unidad: '%',
  },
  {
    pid: '015C',
    nombre: 'Temperatura del aceite',
    unidad: '°C',
  },
  {
    pid: '015D',
    nombre: 'Avance de la inyección',
    unidad: '°',
  },
  {
    pid: '015E',
    nombre: 'Caudal de combustible',
    unidad: 'L/h',
  },
];

export interface DisponibilidadLecturas {
  dtcDisponible?: boolean;
  compatibilidadPidConocida?: boolean;
  disponible: boolean;
  versionConexion: number;
  pidsCompatibles: string[];
}

export interface LlamadaPidActual {
  id: string;
  nombre: 'leer_pid_actual';
  pid: string;
}
export interface LlamadaDtcActual {
  id: string;
  nombre: 'leer_dtc_actuales';
  pid?: never;
}
export type LlamadaLecturaActual = LlamadaPidActual | LlamadaDtcActual;

export type ResultadoLecturaActual =
  | {
      tipo?: 'pid';
      llamadaId: string;
      pid: string;
      estado: 'correcto';
      valor: number;
      unidad: string;
      obtenidoEn: string;
      ecu: string | null;
    }
  | {
      tipo?: 'pid';
      llamadaId: string;
      pid: string;
      estado: 'error';
      codigo: string;
      mensaje: string;
    }
  | {
      tipo: 'dtc';
      llamadaId: string;
      estado: 'correcto';
      obtenidoEn: string;
      alcance: 'completo' | 'parcial';
      categorias: CategoriasDtcActual;
      pid?: never;
      valor?: never;
      unidad?: never;
      ecu?: never;
    }
  | {
      tipo: 'dtc';
      llamadaId: string;
      estado: 'error';
      codigo: string;
      mensaje: string;
      pid?: never;
    };

export const MAX_BYTES_RESULTADO_LECTURA = 48000;

const ERRORES_LECTURA: Record<string, string> = {
  desconectado: 'El escaner no esta conectado o cambio la conexion.',
  incompatible: 'El vehiculo no declaro compatible esta lectura.',
  ocupado: 'El escaner esta realizando otra operacion.',
  cancelado: 'La lectura se interrumpio al salir o cambiar de aplicacion.',
  invalida: 'No se obtuvo una lectura valida del origen esperado.',
  comunicacion: 'No se pudo completar la comunicacion con el escaner.',
  vehiculo: 'No se pudo verificar el vehiculo de este caso.',
};

export function obtenerLecturaActual(pid: string) {
  return LECTURAS_ACTUALES_OBD.find(p => p.pid === pid) ?? null;
}

export function leerDisponibilidad(valor: unknown): DisponibilidadLecturas {
  if (valor === undefined)
    return { disponible: false, versionConexion: 0, pidsCompatibles: [] };
  const v = valor as DisponibilidadLecturas | null;
  if (
    !v ||
    typeof v.disponible !== 'boolean' ||
    !Number.isSafeInteger(v.versionConexion) ||
    v.versionConexion < 0 ||
    (v.dtcDisponible !== undefined && typeof v.dtcDisponible !== 'boolean') ||
    (v.compatibilidadPidConocida !== undefined &&
      typeof v.compatibilidadPidConocida !== 'boolean') ||
    !Array.isArray(v.pidsCompatibles) ||
    v.pidsCompatibles.length > 256 ||
    v.pidsCompatibles.some(
      p => typeof p !== 'string' || !/^01[0-9A-F]{2}$/.test(p),
    )
  )
    throw new Error('Disponibilidad de lecturas invalida.');
  return {
    disponible: v.disponible,
    versionConexion: v.versionConexion,
    pidsCompatibles: [...new Set(v.pidsCompatibles)].sort(),
    dtcDisponible: v.dtcDisponible ?? false,
    compatibilidadPidConocida:
      v.compatibilidadPidConocida ?? v.pidsCompatibles.length > 0,
  };
}

export function listarLecturasHabilitadas(
  disponibilidad: DisponibilidadLecturas,
) {
  return disponibilidad.disponible
    ? LECTURAS_ACTUALES_OBD.filter(p =>
        disponibilidad.pidsCompatibles.includes(p.pid),
      )
    : [];
}

export function leerLlamadaActual(valor: unknown): LlamadaLecturaActual {
  const v = valor as LlamadaLecturaActual | null;
  if (
    v &&
    typeof v.id === 'string' &&
    /^[a-zA-Z0-9_-]{1,150}$/.test(v.id) &&
    v.nombre === 'leer_dtc_actuales' &&
    v.pid === undefined
  )
    return { id: v.id, nombre: v.nombre };
  if (
    !v ||
    typeof v.id !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,150}$/.test(v.id) ||
    v.nombre !== 'leer_pid_actual' ||
    !obtenerLecturaActual(v.pid)
  )
    throw new Error('Llamada de lectura invalida.');
  return { id: v.id, nombre: v.nombre, pid: v.pid };
}

export function errorLecturaActual(
  llamada: LlamadaLecturaActual,
  codigo: string,
): ResultadoLecturaActual {
  const seguro = Object.prototype.hasOwnProperty.call(ERRORES_LECTURA, codigo)
    ? codigo
    : 'comunicacion';
  if (llamada.nombre === 'leer_dtc_actuales')
    return {
      tipo: 'dtc',
      llamadaId: llamada.id,
      estado: 'error',
      codigo: seguro,
      mensaje: ERRORES_LECTURA[seguro],
    };
  return {
    llamadaId: llamada.id,
    pid: llamada.pid,
    estado: 'error',
    codigo: seguro,
    mensaje: ERRORES_LECTURA[seguro],
  };
}

export function leerResultadoActual(
  valor: unknown,
  llamada: LlamadaLecturaActual,
): ResultadoLecturaActual {
  const v = valor as ResultadoLecturaActual | null;
  if (llamada.nombre === 'leer_dtc_actuales') {
    if (
      !v ||
      v.tipo !== 'dtc' ||
      v.llamadaId !== llamada.id ||
      v.pid !== undefined
    )
      throw new Error('El resultado no corresponde a la lectura DTC.');
    if (v.estado === 'error') return errorLecturaActual(llamada, v.codigo);
    if (
      v.estado !== 'correcto' ||
      !['completo', 'parcial'].includes(v.alcance) ||
      typeof v.obtenidoEn !== 'string' ||
      !Number.isFinite(Date.parse(v.obtenidoEn))
    )
      throw new Error('Resultado DTC invalido.');
    const resultado: ResultadoLecturaActual = {
      tipo: 'dtc',
      llamadaId: llamada.id,
      estado: 'correcto',
      alcance: v.alcance,
      obtenidoEn: new Date(v.obtenidoEn).toISOString(),
      categorias: normalizarCategoriasDtcActual(v.categorias),
    };
    // los campos normalizados de dtc son ascii; no necesito un codificador nativo
    if (JSON.stringify(resultado).length > MAX_BYTES_RESULTADO_LECTURA)
      throw new Error('La lectura DTC supera el limite admitido.');
    return resultado;
  }
  if (
    !v ||
    v.tipo === 'dtc' ||
    v.llamadaId !== llamada.id ||
    v.pid !== llamada.pid
  )
    throw new Error('El resultado no corresponde a la llamada.');
  if (v.estado === 'error') return errorLecturaActual(llamada, v.codigo);
  const definicion = obtenerLecturaActual(llamada.pid)!;
  if (
    v.estado !== 'correcto' ||
    typeof v.valor !== 'number' ||
    !Number.isFinite(v.valor) ||
    v.unidad !== definicion.unidad ||
    typeof v.obtenidoEn !== 'string' ||
    !Number.isFinite(Date.parse(v.obtenidoEn)) ||
    (v.ecu !== null &&
      (typeof v.ecu !== 'string' || !/^[0-9A-F]{3,8}$/.test(v.ecu)))
  )
    throw new Error('Resultado numerico invalido.');
  return {
    llamadaId: v.llamadaId,
    pid: v.pid,
    estado: 'correcto',
    valor: v.valor,
    unidad: definicion.unidad,
    obtenidoEn: new Date(v.obtenidoEn).toISOString(),
    ecu: v.ecu,
  };
}

export function crearHerramientasLectura(
  disponibilidad: DisponibilidadLecturas,
): Array<{
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}> {
  const herramientas: Array<{
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
  }> = [];
  const pid = crearHerramientaLectura(disponibilidad);
  if (pid) herramientas.push(pid);
  if (disponibilidad.disponible && disponibilidad.dtcDisponible)
    herramientas.push({
      name: 'leer_dtc_actuales',
      description:
        'Obtiene los DTC actuales del vehiculo en una sola operacion: confirmados, pendientes y permanentes. Usala para preguntar que codigos tiene ahora o contrastar con el ingreso. Para explicar un codigo o consultar registros anteriores no necesitas esta herramienta. Conserva el resultado por categoria: sin datos no significa sin codigos. Solo lectura.',
      input_schema: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
    });
  return herramientas;
}

export function crearHerramientaLectura(
  disponibilidad: DisponibilidadLecturas,
) {
  const lecturas = listarLecturasHabilitadas(disponibilidad);
  if (!lecturas.length) return null;
  return {
    name: 'leer_pid_actual',
    description:
      'Obtiene una medicion nueva y puntual del vehiculo conectado. Usala para valores actuales, no para explicar conceptos ni recuperar datos guardados. Una lectura por turno. Catalogo disponible: ' +
      lecturas.map(p => `${p.pid}: ${p.nombre} (${p.unidad})`).join('; '),
    input_schema: {
      type: 'object' as const,
      properties: { pid: { type: 'string', enum: lecturas.map(p => p.pid) } },
      required: ['pid'],
      additionalProperties: false,
    },
  };
}
