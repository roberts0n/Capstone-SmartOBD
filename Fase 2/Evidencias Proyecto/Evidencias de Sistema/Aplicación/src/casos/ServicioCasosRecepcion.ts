import type { ClienteTaller } from '../clientes/TiposCliente';
import { supabase } from '../servicios/clienteSupabase';
import type { VehiculoTaller } from '../vehiculos/TiposVehiculo';
import type { SesionTaller } from '../tipos/usuarioTaller';
import type { EstadoSnapshotDiagnostico } from '../diagnosticos/TiposSnapshotDiagnostico';
import type {
  CasoDiagnostico,
  EstadoCasoDiagnostico,
  PrioridadCasoDiagnostico,
} from './TiposCasoDiagnostico';

export interface CasoRecepcion {
  id: string;
  clienteId: string;
  vehiculoId: string;
  recepcionResponsableId: string;
  cliente: string;
  vehiculo: string;
  patente: string;
  vin: string | null;
  motivoIngreso: string;
  estado: EstadoCasoDiagnostico;
  prioridad: PrioridadCasoDiagnostico;
  mecanico: string | null;
  snapshotIngreso: { id: string; estado: EstadoSnapshotDiagnostico } | null;
  creadoEn: string;
  conclusionTecnica?: string | null;
  cerradoEn?: string | null;
}

interface FilaCaso {
  id: string;
  vehiculo_id: string;
  estado: EstadoCasoDiagnostico;
  creado_en: string;
}

interface FilaAsignacion {
  caso_id: string;
  mecanico_id: string;
  estado: string;
  terminado_en: string | null;
}

interface FilaSnapshotIngreso {
  id: string;
  caso_id: string;
  estado: EstadoSnapshotDiagnostico;
}

interface FilaVehiculo {
  id: string;
  cliente_id: string;
  vin: string | null;
  patente: string | null;
  marca: string | null;
  modelo: string | null;
}

interface FilaCliente {
  id: string;
  nombre: string;
}

interface FilaPerfil {
  id: string;
  nombre: string;
}

interface FilaCasoRecepcion extends FilaCaso {
  motivo_ingreso: string;
  recepcion_responsable_id: string;
  prioridad: PrioridadCasoDiagnostico;
  conclusion_tecnica: string | null;
  cerrado_en: string | null;
}

interface FilaVehiculoRecepcion extends FilaVehiculo {
  anio: number | null;
}

export function prepararCasoRecepcion(
  caso: CasoDiagnostico,
  cliente: ClienteTaller,
  vehiculo: VehiculoTaller,
): CasoRecepcion {
  return {
    id: caso.id,
    clienteId: cliente.id,
    vehiculoId: vehiculo.id,
    recepcionResponsableId: caso.recepcionResponsableId,
    cliente: cliente.nombre,
    vehiculo: nombreVehiculo(vehiculo),
    patente: vehiculo.patente ?? 'Sin patente',
    vin: vehiculo.vin,
    motivoIngreso: caso.motivoIngreso,
    estado: caso.estado,
    prioridad: caso.prioridad,
    mecanico: null,
    snapshotIngreso: null,
    creadoEn: caso.creadoEn,
  };
}

export interface ConsultaCasosRecepcion {
  busqueda?: string;
  filtro?: 'todos' | 'pendientes' | 'asignados' | 'cerrados';
  desde?: number;
  limite?: number;
}

export async function listarCasosRecepcion(
  opciones?: ConsultaCasosRecepcion,
): Promise<CasoRecepcion[]> {
  return consultarCasosRecepcion(undefined, undefined, opciones);
}

export async function listarCasosVehiculo(
  vehiculoId: string,
): Promise<CasoRecepcion[]> {
  const identificador = vehiculoId.trim();
  if (!identificador)
    throw new Error('Se necesita el identificador del vehículo.');
  return consultarCasosRecepcion(undefined, identificador);
}

export function tieneDiagnosticoIngresoPendiente(caso: CasoRecepcion): boolean {
  return caso.estado === 'ingresado' && caso.snapshotIngreso === null;
}

export async function obtenerCasoRecepcion(
  casoId: string,
): Promise<CasoRecepcion | null> {
  const identificador = casoId.trim();
  if (!identificador) throw new Error('Se necesita el identificador del caso.');
  const casos = await consultarCasosRecepcion(identificador);
  return casos[0] ?? null;
}

async function consultarCasosRecepcion(
  casoId?: string,
  vehiculoId?: string,
  opciones?: ConsultaCasosRecepcion,
): Promise<CasoRecepcion[]> {
  const texto = opciones?.busqueda?.trim() ?? '';
  const desde = opciones?.desde ?? 0;
  const limite = opciones?.limite ?? 21;
  if (
    texto.length > 120 ||
    !Number.isSafeInteger(desde) ||
    desde < 0 ||
    !Number.isInteger(limite) ||
    limite < 1 ||
    limite > 100 ||
    !Number.isSafeInteger(desde + limite)
  )
    throw new Error('La consulta de casos no es valida.');
  const campos =
    'id, vehiculo_id, recepcion_responsable_id, motivo_ingreso, estado, prioridad, creado_en, conclusion_tecnica, cerrado_en';
  let consulta = supabase
    .from('casos_diagnosticos')
    .select(
      texto
        ? `${campos},por_patente:vehiculos(id),por_cliente:vehiculos(id,clientes!inner(id))`
        : campos,
    );
  if (texto) {
    const patron = `%${texto.replace(/[\\%_]/g, caracter => `\\${caracter}`)}%`;
    const patronPatente = `%${texto
      .replace(/[\s.-]/g, '')
      .replace(/[\\%_]/g, caracter => `\\${caracter}`)}%`;
    // uso dos relaciones filtradas para buscar por cliente o patente antes de paginar
    consulta = consulta
      .ilike('por_patente.patente', patronPatente)
      .ilike('por_cliente.clientes.nombre', patron)
      .or('por_patente.not.is.null,por_cliente.not.is.null');
  }
  if (opciones?.filtro === 'pendientes')
    consulta = consulta.in('estado', ['ingresado', 'diagnostico_inicial']);
  else if (opciones?.filtro === 'asignados')
    consulta = consulta.in('estado', [
      'asignado',
      'en_revision',
      'diagnosticado',
    ]);
  else if (opciones?.filtro === 'cerrados')
    consulta = consulta.eq('estado', 'cerrado');
  // cuando vuelvo de asignar, consulto solo el caso que acabo de trabajar
  if (casoId) consulta = consulta.eq('id', casoId);
  // filtro en la base para no traer el historial de otros autos
  if (vehiculoId) consulta = consulta.eq('vehiculo_id', vehiculoId);
  consulta = consulta.order('creado_en', {
    ascending: false,
  });
  if (opciones)
    consulta = consulta
      .order('id', { ascending: false })
      .range(desde, desde + limite - 1);
  const { data: casos, error: errorCasos } = await consulta;

  if (errorCasos) {
    throw new Error('No se pudieron consultar los casos de recepción.');
  }

  const filasCaso = (casos ?? []) as unknown as FilaCasoRecepcion[];
  if (filasCaso.length === 0) return [];

  const { data: vehiculos, error: errorVehiculos } = await supabase
    .from('vehiculos')
    .select('id, cliente_id, vin, patente, marca, modelo, anio')
    .in('id', unicos(filasCaso.map(item => item.vehiculo_id)));

  if (errorVehiculos) {
    throw new Error('No se pudieron cargar los vehículos de los casos.');
  }

  const filasVehiculo = (vehiculos ?? []) as FilaVehiculoRecepcion[];
  const [resultadoClientes, resultadoAsignaciones, resultadoSnapshots] =
    await Promise.all([
      supabase
        .from('clientes')
        .select('id, nombre')
        .in('id', unicos(filasVehiculo.map(item => item.cliente_id))),
      supabase
        .from('asignaciones')
        .select('caso_id, mecanico_id, estado, terminado_en')
        .in(
          'caso_id',
          filasCaso.map(item => item.id),
        )
        .in('estado', ['activa', 'finalizada'])
        .order('terminado_en', { ascending: false, nullsFirst: true }),
      // para el listado solo necesito saber que escaneo de ingreso tiene cada caso
      supabase
        .from('snapshots_diagnostico')
        .select('id, caso_id, estado')
        .in(
          'caso_id',
          filasCaso.map(item => item.id),
        )
        .eq('tipo', 'ingreso'),
    ]);

  if (resultadoSnapshots.error) {
    throw new Error('No se pudo consultar el escaneo inicial de los casos.');
  }
  if (resultadoClientes.error || resultadoAsignaciones.error) {
    throw new Error('No se pudo completar la información de los casos.');
  }

  const filasCliente = (resultadoClientes.data ?? []) as FilaCliente[];
  const filasAsignacion = (resultadoAsignaciones.data ??
    []) as FilaAsignacion[];
  const idsMecanico = unicos(filasAsignacion.map(item => item.mecanico_id));
  let filasMecanico: FilaPerfil[] = [];

  if (idsMecanico.length > 0) {
    const { data: mecanicos, error: errorMecanicos } = await supabase
      .from('perfiles')
      .select('id, nombre')
      .in('id', idsMecanico);

    if (errorMecanicos) {
      throw new Error('No se pudieron cargar los mecánicos asignados.');
    }
    filasMecanico = (mecanicos ?? []) as FilaPerfil[];
  }

  const clientesPorId = new Map(
    filasCliente.map(item => [item.id, item.nombre]),
  );
  const vehiculosPorId = new Map(filasVehiculo.map(item => [item.id, item]));
  const asignacionesPorCaso = new Map<string, string>();
  const estadosPorCaso = new Map(filasCaso.map(item => [item.id, item.estado]));
  for (const asignacion of filasAsignacion) {
    if (
      !asignacionesPorCaso.has(asignacion.caso_id) &&
      (asignacion.estado === 'activa' ||
        estadosPorCaso.get(asignacion.caso_id) === 'cerrado')
    )
      asignacionesPorCaso.set(asignacion.caso_id, asignacion.mecanico_id);
  }
  const mecanicosPorId = new Map(
    filasMecanico.map(item => [item.id, item.nombre]),
  );
  const snapshotsPorCaso = new Map(
    ((resultadoSnapshots.data ?? []) as FilaSnapshotIngreso[]).map(item => [
      item.caso_id,
      { id: item.id, estado: item.estado },
    ]),
  );

  return filasCaso.flatMap(caso => {
    const vehiculo = vehiculosPorId.get(caso.vehiculo_id);
    if (!vehiculo) return [];

    const mecanicoId = asignacionesPorCaso.get(caso.id);
    return [
      {
        id: caso.id,
        clienteId: vehiculo.cliente_id,
        vehiculoId: vehiculo.id,
        recepcionResponsableId: caso.recepcion_responsable_id,
        cliente:
          clientesPorId.get(vehiculo.cliente_id) ?? 'Cliente no disponible',
        vehiculo: nombreVehiculo(vehiculo),
        patente: vehiculo.patente ?? 'Sin patente',
        vin: vehiculo.vin,
        motivoIngreso: caso.motivo_ingreso,
        estado: caso.estado,
        prioridad: caso.prioridad,
        mecanico: mecanicoId
          ? mecanicosPorId.get(mecanicoId) ?? 'Mecánico no disponible'
          : null,
        snapshotIngreso: snapshotsPorCaso.get(caso.id) ?? null,
        creadoEn: caso.creado_en,
        conclusionTecnica: caso.conclusion_tecnica ?? null,
        cerradoEn: caso.cerrado_en ?? null,
      },
    ];
  });
}

export async function cerrarCasoDiagnostico(
  casoId: string,
  sesion: SesionTaller,
): Promise<void> {
  if (
    sesion.perfil !== 'recepcion' ||
    sesion.debeCambiarPassword ||
    !sesion.usuarioId ||
    !sesion.tallerId
  )
    throw new Error('Se necesita una sesión habilitada de recepción.');
  if (!casoId.trim()) throw new Error('Se necesita el identificador del caso.');
  const { error } = await supabase.rpc('cerrar_caso_diagnostico', {
    caso_objetivo: casoId.trim(),
  });
  if (!error) return;
  if (error.code === 'PGRST202' || error.code === '42883')
    throw new Error('Falta actualizar la base de datos para cerrar casos.');
  if (error.message.includes('asistente en curso'))
    throw new Error(
      'Hay una consulta del asistente en curso. Espera a que termine antes de cerrar.',
    );
  if (error.message.includes('finalizar el diagnostico'))
    throw new Error(
      'El mecánico debe finalizar el diagnóstico antes del cierre.',
    );
  if (error.message.includes('esta recepcion'))
    throw new Error('Solo la recepción responsable puede cerrar este caso.');
  throw new Error(
    'No se pudo confirmar el cierre. Actualiza el caso antes de reintentar.',
  );
}

function unicos(valores: string[]): string[] {
  return [...new Set(valores)];
}

function nombreVehiculo(
  vehiculo: Pick<VehiculoTaller, 'marca' | 'modelo' | 'anio'>,
): string {
  return (
    [vehiculo.marca, vehiculo.modelo, vehiculo.anio]
      .filter(Boolean)
      .join(' ') || 'Vehículo sin detalle'
  );
}
