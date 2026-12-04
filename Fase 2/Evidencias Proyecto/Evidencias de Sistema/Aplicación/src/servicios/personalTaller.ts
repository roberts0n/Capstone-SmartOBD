import type { PerfilTaller } from '../tipos/usuarioTaller';
import { supabase } from './clienteSupabase';
import { listarMecanicosTaller } from '../casos/ServicioAsignaciones';
import type { MecanicoAsignable } from '../casos/TiposAsignacion';

export type RolPersonalRegistrable = Exclude<PerfilTaller, 'administrador'>;

export interface NuevoPersonal {
  nombre: string;
  correo: string;
  rol: RolPersonalRegistrable;
  especialidad?: string;
  contrasenaTemporal: string;
}

interface RespuestaRegistro {
  mensaje?: string;
}

export interface IntegranteTaller {
  id: string;
  nombre: string;
  rol: PerfilTaller;
  especialidad: string | null;
  activo: boolean;
  debeCambiarPassword: boolean;
}

export interface ResumenAdministrador {
  equipo: IntegranteTaller[];
  diagnosticos: number;
  porRevisar: number;
  enTrabajo: number;
}

interface FilaIntegranteTaller {
  id: string;
  nombre: string;
  rol: PerfilTaller;
  especialidad: string | null;
  activo: boolean;
  debe_cambiar_password: boolean;
}

export interface CasoPendientePersonal {
  id: string;
  vehiculo: string;
  motivo: string;
  estado: string;
}
export interface GestionIntegrante {
  integrante: IntegranteTaller;
  casos: CasoPendientePersonal[];
  mecanicos: MecanicoAsignable[];
}
export interface ReasignacionPersonal {
  casoId: string;
  mecanicoId: string;
}

function convertirIntegrante(fila: FilaIntegranteTaller): IntegranteTaller {
  return {
    id: fila.id,
    nombre: fila.nombre,
    rol: fila.rol,
    especialidad: fila.especialidad,
    activo: fila.activo,
    debeCambiarPassword: fila.debe_cambiar_password,
  };
}

export async function obtenerGestionIntegrante(
  id: string,
): Promise<GestionIntegrante> {
  const { data, error } = await supabase
    .from('perfiles')
    .select('id,nombre,rol,especialidad,activo,debe_cambiar_password')
    .eq('id', id)
    .single();
  if (error || !data || data.rol === 'administrador')
    throw new Error('No se pudo consultar al integrante.');
  const integrante = convertirIntegrante(data as FilaIntegranteTaller);
  const consulta =
    data.rol === 'mecanico'
      ? supabase
          .from('casos_diagnosticos')
          .select(
            'id,motivo_ingreso,estado,vehiculo:vehiculos(marca,modelo,patente),asignacion:asignaciones!inner(mecanico_id,estado)',
          )
          .eq('asignacion.mecanico_id', id)
          .eq('asignacion.estado', 'activa')
          .in('estado', ['asignado', 'en_revision'])
      : supabase
          .from('casos_diagnosticos')
          .select(
            'id,motivo_ingreso,estado,vehiculo:vehiculos(marca,modelo,patente)',
          )
          .eq('recepcion_responsable_id', id)
          .neq('estado', 'cerrado');
  const [casos, mecanicos] = await Promise.all([
    consulta.order('creado_en', { ascending: true }),
    listarMecanicosTaller(),
  ]);
  if (casos.error)
    throw new Error('No se pudieron consultar los casos pendientes.');
  type FilaCaso = {
    id: string;
    motivo_ingreso: string;
    estado: string;
    vehiculo: {
      marca: string | null;
      modelo: string | null;
      patente: string | null;
    } | null;
  };
  return {
    integrante,
    mecanicos: mecanicos.filter(m => m.activo && m.id !== id),
    casos: ((casos.data ?? []) as unknown as FilaCaso[]).map(c => ({
      id: c.id,
      motivo: c.motivo_ingreso,
      estado: c.estado,
      vehiculo:
        [c.vehiculo?.marca, c.vehiculo?.modelo, c.vehiculo?.patente]
          .filter(Boolean)
          .join(' · ') || 'Vehículo',
    })),
  };
}

export async function gestionarIntegrante(
  usuarioId: string,
  accion: 'editar' | 'desactivar' | 'reactivar' | 'restablecer_password',
  datos: {
    nombre?: string;
    rol?: RolPersonalRegistrable;
    especialidad?: string | null;
    reasignaciones?: ReasignacionPersonal[];
    contrasenaTemporal?: string;
  } = {},
): Promise<string> {
  const { data, error } = await supabase.functions.invoke<RespuestaRegistro>(
    'gestionar-personal-taller',
    { body: { usuarioId, accion, datos }, timeout: 30000 },
  );
  if (error)
    throw new Error(
      await obtenerMensajeFuncion(
        error,
        'No se pudo gestionar al integrante. Vuelve a cargar antes de reintentar.',
      ),
    );
  if (!data?.mensaje)
    throw new Error(
      'No se pudo confirmar el cambio. Vuelve a cargar al integrante.',
    );
  return data.mensaje;
}

/**
 * Solicita al backend que cree una cuenta corporativa del taller.
 * La aplicacion nunca crea usuarios con una clave secreta: esa operacion queda
 * dentro de la Edge Function protegida.
 */
export async function registrarPersonalTaller(
  personal: NuevoPersonal,
): Promise<string> {
  const { data, error } = await supabase.functions.invoke<RespuestaRegistro>(
    'crear-usuario-taller',
    { body: personal },
  );

  if (error) {
    throw new Error(await obtenerMensajeFuncion(error));
  }

  return data?.mensaje ?? 'Cuenta corporativa creada correctamente.';
}

/**
 * Recupera solo los totales que puede ver el administrador según las
 * políticas RLS del taller. No recibe taller_id ni descarga filas completas.
 */
export async function obtenerResumenAdministrador(): Promise<ResumenAdministrador> {
  const [personal, diagnosticos, porRevisar, enTrabajo] = await Promise.all([
    supabase
      .from('perfiles')
      .select('id, nombre, rol, especialidad, activo, debe_cambiar_password'),
    supabase
      .from('casos_diagnosticos')
      .select('id', { count: 'exact', head: true })
      .in('estado', ['diagnosticado', 'cerrado']),
    supabase
      .from('casos_diagnosticos')
      .select('id', { count: 'exact', head: true })
      .in('estado', ['ingresado', 'diagnostico_inicial']),
    supabase
      .from('casos_diagnosticos')
      .select('id', { count: 'exact', head: true })
      .in('estado', ['asignado', 'en_revision']),
  ]);

  if (
    personal.error ||
    diagnosticos.error ||
    porRevisar.error ||
    enTrabajo.error
  ) {
    throw new Error('No fue posible cargar el resumen del taller.');
  }

  const equipo = ((personal.data ?? []) as FilaIntegranteTaller[])
    .map(convertirIntegrante)
    .sort(
      (primero, segundo) =>
        ordenRol(primero.rol) - ordenRol(segundo.rol) ||
        primero.nombre.localeCompare(segundo.nombre, 'es'),
    );

  return {
    equipo,
    diagnosticos: diagnosticos.count ?? 0,
    porRevisar: porRevisar.count ?? 0,
    enTrabajo: enTrabajo.count ?? 0,
  };
}

function ordenRol(rol: PerfilTaller): number {
  if (rol === 'mecanico') return 0;
  if (rol === 'recepcion') return 1;
  return 2;
}

async function obtenerMensajeFuncion(
  error: unknown,
  respaldo = 'No fue posible crear la cuenta. Intenta nuevamente.',
): Promise<string> {
  const contexto = (error as { context?: unknown })?.context;

  if (contexto instanceof Response) {
    try {
      const cuerpo = (await contexto.clone().json()) as { error?: string };
      if (cuerpo.error) {
        return cuerpo.error;
      }
    } catch {
      // La respuesta no siempre contiene JSON. En ese caso usamos un mensaje
      // estable para no mostrar detalles internos del servidor.
    }
  }

  return respaldo;
}
