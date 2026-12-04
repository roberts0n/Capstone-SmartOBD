import { supabase } from '../servicios/clienteSupabase';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { obtenerCasoDiagnostico } from './ServicioCasosDiagnostico';
import type {
  MecanicoAsignable,
  NuevaAsignacionCaso,
  ResultadoAsignacionCaso,
} from './TiposAsignacion';
import {
  contarCasosActivos,
  estadoDisponibilidad,
} from '../../supabase/functions/_shared/RecomendacionMecanico';
import type { EstadoCasoDiagnostico } from './TiposCasoDiagnostico';

interface FilaMecanico {
  id: string;
  nombre: string;
  especialidad: string | null;
  activo: boolean;
}

interface FilaAsignacionActiva {
  mecanico_id: string;
  caso?: { estado: EstadoCasoDiagnostico } | null;
}

const ESTADOS_CARGA_ACTIVA: EstadoCasoDiagnostico[] = [
  'asignado',
  'en_revision',
  'diagnosticado',
];

export class ErrorRecargaAsignacion extends Error {
  constructor(readonly asignacionId: string) {
    super('La asignación se guardó, pero no se pudo recargar el caso.');
    this.name = 'ErrorRecargaAsignacion';
  }
}

export async function listarMecanicosTaller(): Promise<MecanicoAsignable[]> {
  const [perfiles, asignaciones] = await Promise.all([
    supabase
      .from('perfiles')
      .select('id, nombre, especialidad, activo')
      .eq('rol', 'mecanico')
      .order('nombre', { ascending: true }),
    supabase
      .from('asignaciones')
      .select('mecanico_id, caso:casos_diagnosticos!inner(estado)')
      .eq('estado', 'activa')
      .in('caso.estado', ESTADOS_CARGA_ACTIVA),
  ]);

  if (perfiles.error || asignaciones.error) {
    throw new Error('No se pudo obtener la lista de mecánicos.');
  }

  const carga = contarCasosActivos(
    (asignaciones.data ?? []) as unknown as FilaAsignacionActiva[],
  );

  return ((perfiles.data ?? []) as FilaMecanico[]).map(fila => ({
    id: fila.id,
    nombre: fila.nombre,
    especialidad: fila.especialidad,
    activo: fila.activo,
    casosActivos: carga.get(fila.id) ?? 0,
    disponibilidad: estadoDisponibilidad(fila.activo),
  }));
}

export async function obtenerMecanicoResponsableCaso(
  casoId: string,
  casoCerrado = false,
): Promise<string | null> {
  const identificador = casoId.trim();
  if (!identificador) {
    throw new Error('Se necesita el identificador del caso.');
  }

  const { data, error } = await supabase
    .from('asignaciones')
    .select('mecanico_id')
    .eq('caso_id', identificador)
    .eq('estado', casoCerrado ? 'finalizada' : 'activa')
    .order('terminado_en', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error('No se pudo consultar al mecánico responsable del caso.');
  }

  return data ? (data as FilaAsignacionActiva).mecanico_id : null;
}

export async function asignarMecanicoCaso(
  entrada: NuevaAsignacionCaso,
  sesion: SesionTaller,
): Promise<ResultadoAsignacionCaso> {
  validarAsignacion(entrada, sesion);

  const casoId = entrada.casoId.trim();
  const mecanicoId = entrada.mecanicoId.trim();
  const nota = entrada.nota?.trim() || null;
  const { data, error } = await supabase.rpc('asignar_mecanico_caso', {
    caso_objetivo: casoId,
    mecanico_objetivo: mecanicoId,
    prioridad_nueva: entrada.prioridad ?? 'normal',
    nota_nueva: nota,
  });

  if (error || typeof data !== 'string') {
    throw new Error(mensajeErrorAsignacion(error));
  }

  try {
    const caso = await obtenerCasoDiagnostico(casoId);
    if (!caso) throw new ErrorRecargaAsignacion(data);
    return { asignacionId: data, caso };
  } catch {
    // si ya se guardo, aviso que falta leer el resultado y no volver a asignar
    throw new ErrorRecargaAsignacion(data);
  }
}

function validarAsignacion(
  entrada: NuevaAsignacionCaso,
  sesion: SesionTaller,
): void {
  if (sesion.perfil !== 'recepcion') {
    throw new Error('Solo recepción puede asignar un mecánico.');
  }
  if (!sesion.tallerId.trim() || !sesion.usuarioId.trim()) {
    throw new Error('La sesión no contiene los datos necesarios del taller.');
  }
  if (!entrada.casoId.trim()) {
    throw new Error('Se necesita el identificador del caso.');
  }
  if (!entrada.mecanicoId.trim()) {
    throw new Error('Selecciona un mecánico antes de asignar el caso.');
  }
  if ((entrada.nota?.trim().length ?? 0) > 1000) {
    throw new Error('La nota de asignación supera el límite permitido.');
  }
}

function mensajeErrorAsignacion(error: unknown): string {
  const detalle = (
    error as { message?: string } | null
  )?.message?.toLowerCase();

  if (detalle?.includes('asignacion activa')) {
    return 'El caso ya tiene una asignación activa.';
  }
  if (detalle?.includes('mecanico no existe')) {
    return 'El mecánico no está disponible para esta asignación.';
  }
  if (detalle?.includes('ya fue entregado')) {
    return 'El caso ya fue entregado o no pertenece a esta recepción.';
  }

  return 'No se pudo asignar el mecánico. Intenta nuevamente.';
}
