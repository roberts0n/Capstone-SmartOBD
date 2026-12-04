export const MODOS_DTC_SNAPSHOT = ['03', '07', '0A'] as const;
export const ESTADOS_LECTURA_DTC = [
  'con-codigos',
  'sin-codigos',
  'parcial',
  'sin-datos',
  'no-soportado',
  'respuesta-negativa',
  'invalida',
  'protocolo-desconocido',
  'no-consultado',
  'error',
] as const;
export type EstadoLecturaDtcSnapshot = (typeof ESTADOS_LECTURA_DTC)[number];
export interface ResultadoCategoriaDtcSnapshot {
  estado: EstadoLecturaDtcSnapshot;
  ecu: Array<{
    identificador: string | null;
    estado: EstadoLecturaDtcSnapshot;
  }>;
}
export type ResultadoDtcSnapshot = Record<
  (typeof MODOS_DTC_SNAPSHOT)[number],
  ResultadoCategoriaDtcSnapshot
>;

export interface CategoriaDtcActual extends ResultadoCategoriaDtcSnapshot {
  codigos: string[];
  ecu: Array<{
    identificador: string | null;
    estado: EstadoLecturaDtcSnapshot;
    codigos: string[];
  }>;
}
export type CategoriasDtcActual = Record<
  (typeof MODOS_DTC_SNAPSHOT)[number],
  CategoriaDtcActual
>;

// valido tambien los codigos antes de usar una lectura nueva como evidencia del chat
export function normalizarCategoriasDtcActual(
  valor: unknown,
): CategoriasDtcActual {
  if (
    !objeto(valor) ||
    Object.keys(valor).length !== 3 ||
    !MODOS_DTC_SNAPSHOT.every(m => m in valor)
  )
    throw new Error('Faltan categorias de la lectura DTC.');
  const codigos = (v: unknown): string[] => {
    if (
      !Array.isArray(v) ||
      v.length > 128 ||
      v.some(
        c =>
          typeof c !== 'string' ||
          !/^[PCBU][0-3][0-9A-F]{3}$/i.test(c) ||
          c.toUpperCase() === 'P0000',
      )
    )
      throw new Error('Los codigos DTC no son validos.');
    return [...new Set(v.map(c => c.toUpperCase()))];
  };
  const salida = {} as CategoriasDtcActual;
  for (const modo of MODOS_DTC_SNAPSHOT) {
    const c = valor[modo];
    if (
      !objeto(c) ||
      !Array.isArray(c.ecu) ||
      c.ecu.length > 32 ||
      Object.keys(c).some(k => !['estado', 'codigos', 'ecu'].includes(k))
    )
      throw new Error('Categoria DTC invalida.');
    salida[modo] = {
      estado: c.estado as EstadoLecturaDtcSnapshot,
      codigos: codigos(c.codigos),
      ecu: c.ecu.map(e => {
        if (
          !objeto(e) ||
          Object.keys(e).some(
            k => !['identificador', 'estado', 'codigos'].includes(k),
          )
        )
          throw new Error('Resultado de ECU invalido.');
        return {
          identificador: e.identificador as string | null,
          estado: e.estado as EstadoLecturaDtcSnapshot,
          codigos: codigos(e.codigos),
        };
      }),
    };
  }
  const estados = normalizarResultadoDtcSnapshot(
    Object.fromEntries(
      MODOS_DTC_SNAPSHOT.map(m => [
        m,
        {
          estado: salida[m].estado,
          ecu: salida[m].ecu.map(e => ({
            identificador: e.identificador,
            estado: e.estado,
          })),
        },
      ]),
    ),
  )!;
  revisarCoherenciaCodigosDtc(
    estados,
    MODOS_DTC_SNAPSHOT.flatMap(m =>
      salida[m].ecu.flatMap(e =>
        e.codigos.map(() => ({ modoObd: m, ecu: e.identificador })),
      ),
    ),
  );
  for (const modo of MODOS_DTC_SNAPSHOT) {
    const c = salida[modo];
    const encontrados = new Set(c.ecu.flatMap(e => e.codigos));
    if (
      encontrados.size !== c.codigos.length ||
      c.codigos.some(codigo => !encontrados.has(codigo))
    )
      throw new Error('Los codigos de la categoria no coinciden con sus ECU.');
    c.estado = estados[modo].estado;
    c.ecu = c.ecu.map((e, i) => ({
      ...e,
      identificador: estados[modo].ecu[i].identificador,
    }));
  }
  return salida;
}

function objeto(valor: unknown): valor is Record<string, unknown> {
  return !!valor && typeof valor === 'object' && !Array.isArray(valor);
}
function estado(valor: unknown): valor is EstadoLecturaDtcSnapshot {
  return (
    typeof valor === 'string' &&
    (ESTADOS_LECTURA_DTC as readonly string[]).includes(valor)
  );
}
export function normalizarResultadoDtcSnapshot(
  valor: unknown,
): ResultadoDtcSnapshot | null {
  if (valor === null || valor === undefined) return null;
  const error = () => new Error('El resultado de lectura DTC no es valido.');
  if (
    !objeto(valor) ||
    Object.keys(valor).length !== 3 ||
    !MODOS_DTC_SNAPSHOT.every(m => m in valor)
  )
    throw error();
  const salida = {} as ResultadoDtcSnapshot;
  for (const modo of MODOS_DTC_SNAPSHOT) {
    const categoria = valor[modo];
    if (
      !objeto(categoria) ||
      !estado(categoria.estado) ||
      Object.keys(categoria).some(k => !['estado', 'ecu'].includes(k))
    )
      throw error();
    const filas = categoria.ecu === undefined ? [] : categoria.ecu;
    if (!Array.isArray(filas) || filas.length > 32) throw error();
    const vistos = new Set<string | null>();
    const ecu = filas.map(fila => {
      if (
        !objeto(fila) ||
        !estado(fila.estado) ||
        !('identificador' in fila) ||
        Object.keys(fila).some(k => !['identificador', 'estado'].includes(k))
      )
        throw error();
      const identificador =
        typeof fila.identificador === 'string'
          ? fila.identificador.trim().toUpperCase()
          : fila.identificador;
      if (
        identificador !== null &&
        (typeof identificador !== 'string' ||
          !/^[0-9A-F]{2,8}$/.test(identificador))
      )
        throw error();
      if (vistos.has(identificador)) throw error();
      vistos.add(identificador);
      return { identificador, estado: fila.estado };
    });
    if (
      categoria.estado === 'sin-codigos' &&
      ecu.some(e => e.estado !== 'sin-codigos')
    )
      throw error();
    if (
      categoria.estado === 'con-codigos' &&
      ecu.length &&
      (ecu.some(e => !['con-codigos', 'sin-codigos'].includes(e.estado)) ||
        !ecu.some(e => e.estado === 'con-codigos'))
    )
      throw error();
    if (
      !['con-codigos', 'parcial'].includes(categoria.estado) &&
      ecu.some(e => e.estado === 'con-codigos')
    )
      throw error();
    salida[modo] = { estado: categoria.estado, ecu };
  }
  return salida;
}

export function revisarCoherenciaCodigosDtc(
  resultado: ResultadoDtcSnapshot | null,
  codigos: Array<{ modoObd: string; ecu?: string | null }>,
): void {
  if (!resultado) return;
  for (const modo of MODOS_DTC_SNAPSHOT) {
    const categoria = resultado[modo];
    const registrados = codigos.filter(c => c.modoObd === modo);
    if (
      (categoria.estado === 'con-codigos' && !registrados.length) ||
      (!['con-codigos', 'parcial'].includes(categoria.estado) &&
        registrados.length)
    ) {
      throw new Error(
        'Los codigos DTC no coinciden con el resultado de lectura.',
      );
    }
    for (const ecu of categoria.ecu) {
      const encontrados = registrados.some(
        c => (c.ecu ?? null) === ecu.identificador,
      );
      if (
        (ecu.estado === 'con-codigos' && !encontrados) ||
        (!['con-codigos', 'parcial'].includes(ecu.estado) && encontrados)
      ) {
        throw new Error(
          'Los codigos DTC no coinciden con el resultado de la ECU.',
        );
      }
    }
  }
}
