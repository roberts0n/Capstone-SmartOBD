import type { SesionTaller } from '../tipos/usuarioTaller';
import { supabase } from '../servicios/clienteSupabase';
import type {
  NuevoVehiculoTaller,
  TipoCombustible,
  VehiculoTaller,
  CampoGetapi,
} from './TiposVehiculo';

interface FilaVehiculo {
  id: string;
  taller_id: string;
  cliente_id: string;
  vin: string | null;
  patente: string | null;
  marca: string | null;
  modelo: string | null;
  anio: number | null;
  combustible: string | null;
  antecedentes_vehiculo: string | null;
  campos_getapi?: CampoGetapi[];
  creado_por: string;
  creado_en: string;
  actualizado_en: string;
}

const CAMPOS_VEHICULO =
  'id, taller_id, cliente_id, vin, patente, marca, modelo, anio, combustible, antecedentes_vehiculo, campos_getapi, creado_por, creado_en, actualizado_en';

export type EdicionVehiculo = Omit<
  NuevoVehiculoTaller,
  'clienteId' | 'vin' | 'camposGetapi'
>;

export async function actualizarVehiculo(
  vehiculoId: string,
  entrada: EdicionVehiculo,
  sesion: SesionTaller,
): Promise<VehiculoTaller> {
  validarSesionRecepcion(sesion);
  if (!vehiculoId.trim())
    throw new Error('Se necesita el identificador del vehículo.');
  const patente = normalizarPatente(entrada.patente);
  const marca = textoOpcional(entrada.marca);
  const modelo = textoOpcional(entrada.modelo);
  const combustible = validarCombustible(entrada.combustible);
  validarAnio(entrada.anio);
  if (!marca || !modelo || entrada.anio == null || !combustible)
    throw new Error('Completa marca, modelo, ano y combustible.');
  const { data, error } = await supabase
    .from('vehiculos')
    .update({
      patente,
      marca,
      modelo,
      anio: entrada.anio,
      combustible,
      antecedentes_vehiculo: textoOpcional(entrada.antecedentesVehiculo),
    })
    .eq('id', vehiculoId.trim())
    .eq('taller_id', sesion.tallerId)
    .select(CAMPOS_VEHICULO)
    .maybeSingle();
  if ((error as { code?: string } | null)?.code === '23505')
    throw new Error('Ya existe un vehículo con esa patente.');
  if ((error as { code?: string; message?: string } | null)?.code === 'P0001')
    throw new Error((error as { message: string }).message);
  if (error || !data)
    throw new Error(
      'No se pudo actualizar el vehículo. Revisa los datos y tus permisos.',
    );
  return convertirVehiculo(data as FilaVehiculo);
}

export async function crearVehiculo(
  entrada: NuevoVehiculoTaller,
  sesion: SesionTaller,
): Promise<VehiculoTaller> {
  validarSesionRecepcion(sesion);

  const clienteId = entrada.clienteId.trim();
  if (!clienteId) {
    throw new Error('Selecciona un cliente antes de registrar el vehículo.');
  }

  const vin = normalizarVin(entrada.vin);
  const combustible = validarCombustible(entrada.combustible);
  validarAnio(entrada.anio);
  const patente = normalizarPatente(entrada.patente);

  const { data, error } = await supabase
    .from('vehiculos')
    .insert({
      taller_id: sesion.tallerId,
      cliente_id: clienteId,
      vin,
      patente,
      marca: textoOpcional(entrada.marca),
      modelo: textoOpcional(entrada.modelo),
      anio: entrada.anio ?? null,
      combustible,
      antecedentes_vehiculo: textoOpcional(entrada.antecedentesVehiculo),
      creado_por: sesion.usuarioId,
      ...(entrada.camposGetapi?.length
        ? { campos_getapi: entrada.camposGetapi }
        : {}),
    })
    .select(CAMPOS_VEHICULO)
    .single();

  if (error || !data) {
    throw new Error(mensajeErrorCreacion(error));
  }

  return convertirVehiculo(data as FilaVehiculo);
}

export async function obtenerVehiculo(
  vehiculoId: string,
): Promise<VehiculoTaller | null> {
  const identificador = vehiculoId.trim();
  if (!identificador) {
    throw new Error('Se necesita el identificador del vehículo.');
  }

  const { data, error } = await supabase
    .from('vehiculos')
    .select(CAMPOS_VEHICULO)
    .eq('id', identificador)
    .maybeSingle();

  if (error) {
    throw new Error('No se pudo recuperar el vehículo.');
  }

  return data ? convertirVehiculo(data as FilaVehiculo) : null;
}

export async function asignarVinVehiculo(
  vehiculoId: string,
  valorVin: string,
  sesion: SesionTaller,
): Promise<VehiculoTaller> {
  validarSesionRecepcion(sesion);
  const identificador = vehiculoId.trim();
  if (!identificador) {
    throw new Error('Se necesita el identificador del vehículo.');
  }
  const vin = normalizarVin(valorVin);
  if (!vin) {
    throw new Error('Se necesita un VIN válido para identificar el vehículo.');
  }

  const vehiculoActual = await obtenerVehiculo(identificador);
  if (!vehiculoActual) {
    throw new Error('El vehículo no existe o no pertenece al taller.');
  }
  if (vehiculoActual.vin === vin) {
    return vehiculoActual;
  }
  if (vehiculoActual.vin) {
    throw new Error(
      'El vehículo ya tiene un VIN diferente. Revisa el caso antes de continuar.',
    );
  }

  const { data, error } = await supabase
    .from('vehiculos')
    .update({ vin })
    .eq('id', identificador)
    .is('vin', null)
    .select(CAMPOS_VEHICULO)
    .maybeSingle();

  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new Error(
        'El VIN obtenido ya pertenece a otro vehículo registrado.',
      );
    }
    throw new Error('No se pudo asignar el VIN al vehículo.');
  }
  if (data) {
    return convertirVehiculo(data as FilaVehiculo);
  }

  const vehiculoRecargado = await obtenerVehiculo(identificador);
  if (vehiculoRecargado?.vin === vin) {
    return vehiculoRecargado;
  }
  throw new Error(
    'El VIN del vehículo cambió durante la lectura. Revisa el caso antes de continuar.',
  );
}

export async function listarVehiculosCliente(
  clienteId: string,
): Promise<VehiculoTaller[]> {
  const identificador = clienteId.trim();
  if (!identificador) {
    throw new Error('Se necesita el identificador del cliente.');
  }

  const { data, error } = await supabase
    .from('vehiculos')
    .select(CAMPOS_VEHICULO)
    .eq('cliente_id', identificador)
    .order('creado_en', { ascending: false });

  if (error) {
    throw new Error('No se pudieron obtener los vehículos del cliente.');
  }

  return ((data ?? []) as FilaVehiculo[]).map(convertirVehiculo);
}

function validarSesionRecepcion(sesion: SesionTaller): void {
  if (sesion.perfil !== 'recepcion') {
    throw new Error('Solo recepción puede registrar vehículos.');
  }
  if (!sesion.tallerId.trim() || !sesion.usuarioId.trim()) {
    throw new Error('La sesión no contiene los datos necesarios del taller.');
  }
}

function normalizarVin(valor: string | null | undefined): string | null {
  const vin = valor?.trim().toUpperCase() || null;
  if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
    throw new Error('El VIN debe tener 17 caracteres validos.');
  }
  return vin;
}

export function normalizarPatente(valor: string | null | undefined): string {
  const patente = valor?.replace(/[\s.-]/g, '').toUpperCase() ?? '';
  // acepto separadores al escribir, pero guardo la patente sin ellos
  if (
    !/^[A-Za-z0-9\s.-]+$/.test(valor ?? '') ||
    !/^(?:[A-Z]{2}[0-9]{4}|[BCDFGHJKLPRSTVWXYZ]{4}[0-9]{2})$/.test(patente)
  ) {
    throw new Error(
      'Ingresa una patente chilena de auto, como AB1234 o BCDF12.',
    );
  }
  return patente;
}

function validarAnio(anio: number | null | undefined): void {
  if (anio == null) {
    return;
  }
  if (!Number.isInteger(anio) || anio < 1886 || anio > 2200) {
    throw new Error('El año del vehículo no es válido.');
  }
}

function validarCombustible(
  combustible: string | null | undefined,
): TipoCombustible | null {
  const normalizado = combustible?.trim().toLowerCase() ?? null;
  if (!normalizado) {
    return null;
  }
  if (normalizado !== 'gasolina' && normalizado !== 'diesel') {
    throw new Error('El combustible debe ser gasolina o diésel.');
  }
  return normalizado;
}

function textoOpcional(valor: string | null | undefined): string | null {
  return valor?.trim() || null;
}

function convertirVehiculo(fila: FilaVehiculo): VehiculoTaller {
  return {
    id: fila.id,
    tallerId: fila.taller_id,
    clienteId: fila.cliente_id,
    vin: fila.vin,
    patente: fila.patente,
    marca: fila.marca,
    modelo: fila.modelo,
    anio: fila.anio,
    combustible: fila.combustible,
    antecedentesVehiculo: fila.antecedentes_vehiculo,
    ...(fila.campos_getapi ? { camposGetapi: fila.campos_getapi } : {}),
    creadoPor: fila.creado_por,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
  };
}

function mensajeErrorCreacion(error: unknown): string {
  const codigo = (error as { code?: string } | null)?.code;
  if (
    codigo === 'P0001' &&
    typeof (error as { message?: unknown }).message === 'string'
  )
    return (error as { message: string }).message;

  if (codigo === '23503') {
    return 'El cliente seleccionado no existe o no pertenece al taller.';
  }
  if (codigo === '23505') {
    return 'Ya existe un vehículo con esa patente o VIN.';
  }
  if (codigo === '42501') {
    return 'Tu cuenta no tiene permiso para registrar vehículos.';
  }
  if (codigo === '23514' || codigo === '23502') {
    return 'Revisa los datos del vehículo antes de guardar.';
  }

  return 'No se pudo registrar el vehículo. Intenta nuevamente.';
}
