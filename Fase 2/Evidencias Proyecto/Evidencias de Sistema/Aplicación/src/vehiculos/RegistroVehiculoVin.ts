import { supabase } from '../servicios/clienteSupabase';
import { ejecutarLecturaVin } from '../obd/LecturaVin';
import type { SesionEscanerObd } from '../escaner/TiposSesionEscaner';
import type { SesionTaller } from '../tipos/usuarioTaller';
import type { FichaVin } from '../../supabase/functions/consultar-vehiculo-vin/consulta';
import { CAMPOS_GETAPI, type CampoGetapi } from './TiposVehiculo';

export type { FichaVin };
export function camposRecibidosGetapi(ficha: FichaVin): CampoGetapi[] {
  return CAMPOS_GETAPI.filter(
    campo => ficha[campo] !== null && ficha[campo] !== '',
  );
}

export function compararVinFisico(
  vinLeido: string,
  vinFisico: string,
): boolean {
  const escrito = vinFisico.trim();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(escrito))
    throw new Error(
      'Ingresa los 17 caracteres del VIN fisico, sin espacios internos ni letras I, O o Q.',
    );
  return escrito.toUpperCase() === vinLeido;
}
export type ResultadoConsultaVin =
  | { estado: 'datos'; ficha: FichaVin }
  | { estado: 'existente'; vehiculoId: string }
  | { estado: 'espera'; segundos: number; mensaje: string }
  | { estado: 'error'; mensaje: string };

export class ErrorConsultaVin extends Error {
  constructor(mensaje: string, readonly permiteIngresoManual: boolean) {
    super(mensaje);
    this.name = 'ErrorConsultaVin';
  }
}

// leo solo la identidad del auto; el diagnostico de ingreso sigue siendo otro paso
export async function leerVinParaRegistro(
  escaner: SesionEscanerObd,
  cancelado: () => boolean = () => false,
): Promise<string> {
  if (!escaner.estaPreparado())
    throw new Error('Conecta y verifica el escáner primero.');
  const version = escaner.obtenerVersionConexion();
  const comprobar = () => {
    if (cancelado()) throw new Error('Lectura cancelada.');
    if (!escaner.conectado() || escaner.obtenerVersionConexion() !== version)
      throw new Error('La conexión del escáner cambió. Vuelve a leer el VIN.');
  };
  const enviar: SesionEscanerObd['enviarComando'] = async comando => {
    comprobar();
    if (!escaner.estaSincronizado())
      throw new Error('Reconecta el escáner antes de continuar.');
    const respuesta = await escaner.enviarComando(comando);
    comprobar();
    return respuesta;
  };
  for (const comando of ['ATE0', 'ATL0', 'ATS1', 'ATH0', 'ATSP0']) {
    const respuesta = await enviar(comando);
    if (!/\bOK\b/i.test(respuesta.textoAscii))
      throw new Error('No se pudo preparar el escáner para leer el VIN.');
  }
  const lectura = await ejecutarLecturaVin(enviar);
  comprobar();
  if (!lectura.vin)
    throw new Error(lectura.advertencia ?? 'No se pudo obtener el VIN.');
  return lectura.vin;
}

export async function consultarVehiculoVin(
  vin: string,
  clienteId: string,
  sesion: SesionTaller,
): Promise<ResultadoConsultaVin> {
  if (sesion.perfil !== 'recepcion' || sesion.debeCambiarPassword)
    throw new Error('Se necesita una cuenta habilitada de recepción.');
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || !clienteId.trim())
    throw new Error('Selecciona un cliente y lee un VIN válido.');
  const { data, error } = await supabase.functions.invoke(
    'consultar-vehiculo-vin',
    {
      body: { vin, clienteId },
      timeout: 25000,
    },
  );
  if (error) {
    const contexto = (
      error as {
        context?: {
          status?: number;
          json?: () => Promise<{ mensaje?: unknown }>;
        };
      }
    ).context;
    // no trato un conflicto de propietario o de permisos como una ficha ausente
    const estado = contexto?.status ?? 0;
    const permiteIngresoManual = !(
      estado >= 400 &&
      estado < 500 &&
      estado !== 404
    );
    let mensaje = permiteIngresoManual
      ? 'No se pudo consultar la ficha. Puedes continuar manualmente.'
      : 'No se pudo autorizar la consulta. Revisa el cliente y tu sesión antes de continuar.';
    try {
      const cuerpo = await contexto?.json?.();
      if (typeof cuerpo?.mensaje === 'string') mensaje = cuerpo.mensaje;
    } catch {
      /* conservo el mensaje si la respuesta no trae json */
    }
    throw new ErrorConsultaVin(mensaje, permiteIngresoManual);
  }
  if (
    data?.estado === 'datos' &&
    data.ficha?.vin === vin &&
    ['patente', 'marca', 'modelo'].every(
      campo =>
        data.ficha[campo] === null || typeof data.ficha[campo] === 'string',
    ) &&
    (data.ficha.anio === null || Number.isInteger(data.ficha.anio)) &&
    [null, 'gasolina', 'diesel'].includes(data.ficha.combustible) &&
    typeof data.ficha.combustibleNoCubierto === 'boolean'
  )
    return data;
  if (data?.estado === 'existente' && typeof data.vehiculoId === 'string')
    return data;
  if (
    data?.estado === 'espera' &&
    Number.isFinite(data.segundos) &&
    data.segundos > 0 &&
    typeof data.mensaje === 'string'
  )
    return data;
  if (data?.estado === 'error' && typeof data.mensaje === 'string') return data;
  throw new Error('La ficha recibida no tiene un formato válido.');
}
