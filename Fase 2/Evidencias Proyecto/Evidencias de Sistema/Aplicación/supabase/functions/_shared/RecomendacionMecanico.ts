export type EstadoDisponibilidadMecanico =
  | 'disponible'
  | 'ocupado'
  | 'inactivo'
  | 'no_determinada';

export interface MecanicoParaRecomendacion {
  id: string;
  nombre: string;
  especialidad: string | null;
  activo: boolean;
  casosActivos: number;
  disponibilidad: EstadoDisponibilidadMecanico;
}

export interface SeleccionEspecialidadClaude {
  especialidadId: string | null;
  justificacion: string;
}

export interface EspecialidadPermitida {
  id: string;
  nombre: string;
}

export interface SeleccionEspecialidadRegla {
  especialidadId: string;
  justificacion: string;
}

export type NivelCargaTrabajo = 'baja' | 'media' | 'alta';

const ESTADOS_PRIORIZADOS: Record<EstadoDisponibilidadMecanico, number> = {
  disponible: 0,
  no_determinada: 1,
  ocupado: 2,
  inactivo: 3,
};

const REGLAS_ESPECIALIDAD = [
  {
    especialidades: ['electricidad', 'electrico', 'electronica'],
    indicios: [
      ['luces', 4],
      ['luz delantera', 4],
      ['faros', 4],
      ['ampolleta', 4],
      ['cableado', 4],
      ['cortocircuito', 4],
      ['fusible', 4],
      ['bateria', 3],
      ['alternador', 4],
      ['motor de arranque', 4],
      ['problema electrico', 4],
    ],
  },
  {
    especialidades: ['frenos', 'frenado'],
    indicios: [
      ['frenos', 4],
      ['pastillas', 4],
      ['discos de freno', 4],
      ['pedal de freno', 4],
      ['liquido de freno', 4],
      ['caliper', 4],
      ['no frena', 4],
    ],
  },
  {
    especialidades: ['suspension', 'amortiguadores'],
    indicios: [
      ['amortiguador', 4],
      ['amortiguadores', 4],
      ['suspension', 4],
      ['rebota', 3],
      ['ruido al pasar baches', 4],
      ['bandeja', 3],
    ],
  },
  {
    especialidades: ['motores', 'motor'],
    indicios: [
      ['consumo de aceite', 4],
      ['perdida de potencia', 3],
      ['motor humea', 4],
      ['sobrecalentamiento', 3],
      ['golpeteo de motor', 4],
      ['compresion', 3],
    ],
  },
  {
    especialidades: ['transmision', 'caja de cambios'],
    indicios: [
      ['caja de cambios', 4],
      ['transmision', 4],
      ['no entra el cambio', 4],
      ['no entran los cambios', 4],
      ['patina al cambiar', 4],
      ['embrague', 3],
    ],
  },
  {
    especialidades: ['aire acondicionado', 'climatizacion'],
    indicios: [
      ['aire acondicionado', 4],
      ['climatizacion', 4],
      ['compresor de aire', 4],
    ],
  },
] as const;

export function normalizarEspecialidad(valor: string | null): string | null {
  const especialidad = valor?.trim().replace(/\s+/g, ' ') ?? '';
  return especialidad || null;
}

export function claveEspecialidad(valor: string | null): string | null {
  const especialidad = normalizarEspecialidad(valor);
  return especialidad
    ? especialidad
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase('es')
    : null;
}

export function mismaEspecialidad(
  primera: string | null,
  segunda: string | null,
): boolean {
  const primeraNormalizada = claveEspecialidad(primera);
  return (
    primeraNormalizada !== null &&
    primeraNormalizada === claveEspecialidad(segunda)
  );
}

export function estadoDisponibilidad(
  activo: boolean,
): EstadoDisponibilidadMecanico {
  // La base no registra capacidad, turnos ni pausas. La carga se informa por
  // separado y no se convierte en disponibilidad mediante un limite inventado.
  return activo ? 'no_determinada' : 'inactivo';
}

export function contarCasosActivos(
  asignaciones: readonly { mecanico_id: string }[],
): Map<string, number> {
  const carga = new Map<string, number>();
  asignaciones.forEach(fila =>
    carga.set(fila.mecanico_id, (carga.get(fila.mecanico_id) ?? 0) + 1),
  );
  return carga;
}

export function nivelCargaTrabajo(casosActivos: number): NivelCargaTrabajo {
  if (casosActivos >= 3) return 'alta';
  if (casosActivos === 2) return 'media';
  return 'baja';
}

export function ordenarMecanicosCompatibles(
  mecanicos: readonly MecanicoParaRecomendacion[],
  especialidad: string,
): MecanicoParaRecomendacion[] {
  return mecanicos
    .filter(
      mecanico =>
        mecanico.activo &&
        mecanico.disponibilidad !== 'ocupado' &&
        mismaEspecialidad(mecanico.especialidad, especialidad),
    )
    .sort(
      (primero, segundo) =>
        ESTADOS_PRIORIZADOS[primero.disponibilidad] -
          ESTADOS_PRIORIZADOS[segundo.disponibilidad] ||
        primero.casosActivos - segundo.casosActivos ||
        primero.nombre.localeCompare(segundo.nombre, 'es', {
          sensitivity: 'base',
        }) ||
        primero.id.localeCompare(segundo.id),
    );
}

function textoComparable(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contieneFrase(texto: string, frase: string): boolean {
  return ` ${texto} `.includes(` ${frase} `);
}

function fragmentosActuales(
  textos: readonly (string | null | undefined)[],
): string[] {
  return textos.flatMap(texto => {
    if (!texto || texto.includes('?')) return [];
    const normalizado = texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es');
    // separo las frases sin cortar listas como "sin fallas en frenos, bateria y luces"
    return normalizado
      .split(/[.!?;]+|\b(?:pero|sin embargo|actualmente|ahora|hoy)\b/)
      .map(textoComparable)
      .filter(fragmento => {
        if (!fragmento) return false;
        // si el tiempo o la negacion son dudosos, dejo la interpretacion a claude
        if (
          /\b(?:antecedentes?|historial|antes|anteriormente|pasado|hace \d+|estaba[n]?|era[n]?|tenia[n]?|tuvo|presentaba|fallaba|habia|reparad[oa]s?|resuelt[oa]s?|solucionad[oa]s?|descartad[oa]s?|reemplazad[oa]s?|cambiad[oa]s?)\b/.test(
            fragmento,
          ) ||
          /\b(?:se (?:cambio|reparo|reemplazo|descarto|soluciono|resolvio)|cambiaron|repararon|reemplazaron|posible|quizas|podria|tal vez)\b/.test(
            fragmento,
          ) ||
          /\b(?:(?:funciona[n]?|esta[n]?|anda[n]?) (?:bien|correctamente)|en buen estado|normal(?:es)?|ok)\b/.test(
            fragmento,
          )
        )
          return false;
        // "no frena" describe una falla; "no tiene problemas de frenos" la descarta
        const sinNegacionesDeFalla = fragmento.replace(
          /\bno (?:funciona[n]?|enciende[n]?|arranca|gira|carga|frena|enfria|entra el cambio|entran los cambios)\b/g,
          '',
        );
        return !/\b(?:no|sin|ni|nunca|tampoco)\b/.test(sinNegacionesDeFalla);
      });
  });
}

export function clasificarEspecialidadPorReglas(
  textos: readonly (string | null | undefined)[],
  especialidades: readonly EspecialidadPermitida[],
): SeleccionEspecialidadRegla | null {
  const fragmentos = fragmentosActuales(textos);
  if (!fragmentos.length) return null;

  const candidatas = REGLAS_ESPECIALIDAD.flatMap(regla => {
    const disponibles = especialidades.filter(especialidad => {
      const nombre = textoComparable(especialidad.nombre);
      return regla.especialidades.some(alias => contieneFrase(nombre, alias));
    });

    const coincidencias = regla.indicios
      .filter(([indicio]) =>
        fragmentos.some(fragmento => contieneFrase(fragmento, indicio)),
      )
      .map(([indicio, peso]) => ({ indicio, peso }));
    const puntuacion = coincidencias.reduce(
      (total, coincidencia) => total + coincidencia.peso,
      0,
    );
    return puntuacion >= 3
      ? disponibles.map(especialidad => ({
          especialidad,
          coincidencias,
          puntuacion,
        }))
      : [];
  }).sort((primera, segunda) => segunda.puntuacion - primera.puntuacion);

  // no elijo entre sistemas distintos solo porque una palabra tenga mas peso
  if (
    candidatas.length === 0 ||
    new Set(candidatas.map(item => item.especialidad.id)).size !== 1
  )
    return null;

  const elegida = candidatas[0];
  const indicios = elegida.coincidencias
    .slice(0, 3)
    .map(item => `“${item.indicio}”`)
    .join(', ');
  return {
    especialidadId: elegida.especialidad.id,
    justificacion: `La mención actual de ${indicios} orienta el caso hacia ${elegida.especialidad.nombre}.`,
  };
}

export function leerSeleccionClaude(
  contenido: string,
  especialidadesPermitidas: ReadonlyMap<string, string>,
): SeleccionEspecialidadClaude {
  let valor: unknown;
  try {
    valor = JSON.parse(contenido.trim());
  } catch {
    throw new Error('respuesta_invalida');
  }
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    throw new Error('respuesta_invalida');
  }
  const objeto = valor as Record<string, unknown>;
  const claves = Object.keys(objeto).sort();
  if (
    claves.length !== 2 ||
    claves[0] !== 'especialidadId' ||
    claves[1] !== 'justificacion' ||
    !Object.prototype.hasOwnProperty.call(objeto, 'especialidadId') ||
    typeof objeto.justificacion !== 'string'
  ) {
    throw new Error('respuesta_invalida');
  }
  const valorEspecialidadId = objeto.especialidadId;
  if (
    valorEspecialidadId !== null &&
    (typeof valorEspecialidadId !== 'string' ||
      !especialidadesPermitidas.has(valorEspecialidadId))
  ) {
    throw new Error('especialidad_invalida');
  }
  const especialidadId =
    typeof valorEspecialidadId === 'string' ? valorEspecialidadId : null;
  const justificacion = objeto.justificacion.trim();
  if (justificacion.length < 10 || justificacion.length > 1200) {
    throw new Error('respuesta_invalida');
  }
  return { especialidadId, justificacion };
}

export function sanitizarTextoTecnico(
  valor: string | null,
  limite: number,
): string | null {
  if (!valor) return null;
  const sanitizado = valor
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[dato omitido]')
    .replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-[0-9K]\b/gi, '[dato omitido]')
    .replace(/(?:\+?56\s*)?(?:9\s*)?\d{4}[\s-]?\d{4}\b/g, '[dato omitido]')
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, '[dato omitido]')
    .trim()
    .slice(0, limite);
  return sanitizado || null;
}
