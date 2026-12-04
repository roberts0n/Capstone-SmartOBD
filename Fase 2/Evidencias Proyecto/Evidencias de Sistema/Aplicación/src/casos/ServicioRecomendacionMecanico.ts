import { supabase } from '../servicios/clienteSupabase';
import type {
  ErrorRecomendacionMecanico,
  ResultadoRecomendacionMecanico,
} from './TiposRecomendacionMecanico';

export async function recomendarMecanicoCaso(
  casoId: string,
): Promise<ResultadoRecomendacionMecanico> {
  const identificador = casoId.trim();
  if (!identificador) throw new Error('Se necesita el identificador del caso.');

  const { data, error } =
    await supabase.functions.invoke<ResultadoRecomendacionMecanico>(
      'recomendar-mecanico',
      { body: { casoId: identificador } },
    );

  if (error) throw new Error(await mensajeFuncion(error));
  const origenRecibido = (data as { origen?: unknown } | null)?.origen;
  const normalizado = data
    ? {
        ...data,
        origen:
          origenRecibido === undefined
            ? ('claude' as const)
            : (origenRecibido as 'regla' | 'claude'),
      }
    : null;
  if (
    (origenRecibido !== undefined &&
      !['regla', 'claude'].includes(String(origenRecibido))) ||
    !esResultadoValido(normalizado)
  ) {
    throw new Error('La recomendación recibida no tiene un formato válido.');
  }
  return normalizado;
}

function esResultadoValido(
  valor: ResultadoRecomendacionMecanico | null,
): valor is ResultadoRecomendacionMecanico {
  if (
    !valor ||
    !['regla', 'claude'].includes(valor.origen) ||
    (valor.especialidad !== null && typeof valor.especialidad !== 'string') ||
    typeof valor.justificacion !== 'string' ||
    typeof valor.advertencia !== 'string' ||
    !valor.resumenCaso ||
    typeof valor.resumenCaso.resumenEscaneo !== 'string' ||
    (valor.resumenCaso.antecedentes !== null &&
      typeof valor.resumenCaso.antecedentes !== 'string') ||
    (valor.motivoSeleccion !== null &&
      typeof valor.motivoSeleccion !== 'string')
  )
    return false;
  const mecanico = valor.mecanicoRecomendado;
  return (
    mecanico === null ||
    (typeof mecanico.id === 'string' &&
      typeof mecanico.nombre === 'string' &&
      (mecanico.especialidad === null ||
        typeof mecanico.especialidad === 'string') &&
      typeof mecanico.activo === 'boolean' &&
      Number.isInteger(mecanico.casosActivos) &&
      mecanico.casosActivos >= 0 &&
      ['disponible', 'ocupado', 'inactivo', 'no_determinada'].includes(
        mecanico.disponibilidad,
      ))
  );
}

async function mensajeFuncion(error: unknown): Promise<string> {
  const contexto = (error as { context?: unknown })?.context;
  if (contexto instanceof Response) {
    try {
      const cuerpo = (await contexto
        .clone()
        .json()) as ErrorRecomendacionMecanico;
      if (cuerpo.codigo) return mensajeCodigo(cuerpo.codigo);
      if (cuerpo.error) return cuerpo.error;
    } catch {
      // Algunas fallas de red no entregan una respuesta JSON.
    }
  }
  return 'No se pudo analizar el caso con IA. Puedes asignar manualmente.';
}

function mensajeCodigo(codigo: string): string {
  const mensajes: Record<string, string> = {
    sesion_invalida: 'Inicia sesión nuevamente para analizar el caso.',
    sin_permiso: 'Tu cuenta no puede analizar este caso.',
    caso_no_disponible: 'El caso ya no está disponible para asignación.',
    sin_especialidades:
      'No hay especialidades registradas en mecánicos activos. Usa la asignación manual.',
    no_configurado: 'La conexión con Claude aún no está configurada.',
    limite_proveedor:
      'Claude alcanzó un límite de uso o saldo. Usa la asignación manual.',
    credencial_proveedor:
      'La credencial de Claude necesita revisión. Usa la asignación manual.',
    respuesta_invalida:
      'Claude devolvió una respuesta inválida. Usa la asignación manual.',
    error_proveedor:
      'Claude no está disponible en este momento. Usa la asignación manual.',
    error_persistencia:
      'No se pudieron consultar los datos del caso. Usa la asignación manual.',
  };
  return (
    mensajes[codigo] ??
    'No se pudo analizar el caso con IA. Puedes asignar manualmente.'
  );
}
