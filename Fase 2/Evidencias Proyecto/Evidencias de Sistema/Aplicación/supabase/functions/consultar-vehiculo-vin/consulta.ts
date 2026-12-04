export interface FichaVin {
  vin: string;
  patente: string | null;
  marca: string | null;
  modelo: string | null;
  anio: number | null;
  combustible: 'gasolina' | 'diesel' | null;
  combustibleNoCubierto: boolean;
}

function objeto(valor: unknown): Record<string, unknown> {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

function texto(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim();
  return !limpio || /^(no disponible|no decodificado|null|n\/a)$/i.test(limpio)
    ? null
    : limpio.slice(0, 160);
}

export function adaptarFichaVin(
  respuesta: unknown,
  vinSolicitado: string,
): FichaVin {
  const raiz = objeto(respuesta);
  const datos = objeto(raiz.data);
  const vin = texto(datos.vinNumber)?.toUpperCase();
  if (raiz.success !== true || vin !== vinSolicitado)
    throw new Error('La respuesta no identifica el VIN consultado.');
  const modelo = objeto(datos.model);
  const patenteOriginal = texto(datos.licensePlate);
  const patente =
    patenteOriginal && /^[A-Za-z0-9\s.-]+$/.test(patenteOriginal)
      ? patenteOriginal.replace(/[\s.-]/g, '').toUpperCase()
      : null;
  const combustible = texto(datos.fuel)
    ?.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const combustibleAdaptado =
    combustible === 'BENCINA' || combustible === 'GASOLINA'
      ? 'gasolina'
      : combustible === 'DIESEL'
      ? 'diesel'
      : null;
  return {
    vin,
    patente:
      patente &&
      /^(?:[A-Z]{2}[0-9]{4}|[BCDFGHJKLPRSTVWXYZ]{4}[0-9]{2})$/.test(patente)
        ? patente
        : null,
    marca: texto(objeto(modelo.brand).name),
    modelo: texto(modelo.name),
    anio:
      typeof datos.year === 'number' &&
      Number.isInteger(datos.year) &&
      datos.year >= 1886 &&
      datos.year <= 2200
        ? datos.year
        : null,
    combustible: combustibleAdaptado,
    combustibleNoCubierto: !!combustible && !combustibleAdaptado,
  };
}

export interface ContextoConsulta {
  usuarioId: string;
  tallerId: string;
}
export interface ReservaConsulta {
  estado: 'reservada' | 'cache' | 'espera';
  token?: string;
  resultado?: Record<string, unknown>;
  segundos?: number;
}
interface Dependencias {
  autenticar: (autorizacion: string) => Promise<ContextoConsulta | null>;
  clienteValido: (
    clienteId: string,
    contexto: ContextoConsulta,
  ) => Promise<boolean>;
  buscarVin: (
    vin: string,
    contexto: ContextoConsulta,
  ) => Promise<{ id: string; cliente_id: string } | null>;
  reservar: (
    vin: string,
    contexto: ContextoConsulta,
  ) => Promise<ReservaConsulta>;
  finalizar: (
    token: string,
    resultado: Record<string, unknown>,
    bloqueoSegundos: number,
  ) => Promise<void>;
  consultar: (vin: string) => Promise<Response>;
}

const CABECERAS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function crearManejadorConsultaVin(dependencias: Dependencias) {
  const responder = (datos: Record<string, unknown>, estado = 200) =>
    new Response(JSON.stringify(datos), { status: estado, headers: CABECERAS });
  return async (solicitud: Request): Promise<Response> => {
    if (solicitud.method === 'OPTIONS') return responder({});
    if (solicitud.method !== 'POST')
      return responder({ mensaje: 'Metodo no permitido.' }, 405);
    try {
      const autorizacion = solicitud.headers.get('Authorization') ?? '';
      if (!autorizacion.startsWith('Bearer '))
        return responder({ mensaje: 'Inicia sesion para continuar.' }, 401);
      const contexto = await dependencias.autenticar(autorizacion);
      if (!contexto)
        return responder(
          { mensaje: 'Se necesita una cuenta habilitada de recepcion.' },
          403,
        );
      let entrada: Record<string, unknown>;
      try {
        entrada = objeto(await solicitud.json());
      } catch {
        return responder({ mensaje: 'Solicitud no valida.' }, 400);
      }
      const vin =
        typeof entrada.vin === 'string' ? entrada.vin.trim().toUpperCase() : '';
      const clienteId =
        typeof entrada.clienteId === 'string' ? entrada.clienteId : '';
      if (
        !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          clienteId,
        )
      )
        return responder(
          { mensaje: 'Selecciona un cliente y lee un VIN valido.' },
          400,
        );
      if (!(await dependencias.clienteValido(clienteId, contexto)))
        return responder(
          { mensaje: 'El cliente no pertenece al taller.' },
          403,
        );
      const existente = await dependencias.buscarVin(vin, contexto);
      if (existente) {
        if (existente.cliente_id !== clienteId)
          return responder(
            {
              mensaje:
                'Este VIN pertenece a un vehiculo de otro cliente. Revisa su ficha; no se cambiara el propietario.',
            },
            409,
          );
        return responder({ estado: 'existente', vehiculoId: existente.id });
      }
      const reserva = await dependencias.reservar(vin, contexto);
      if (reserva.estado === 'cache') return responder(reserva.resultado!);
      if (reserva.estado === 'espera')
        return responder({
          estado: 'espera',
          segundos: reserva.segundos,
          mensaje: 'Espera antes de volver a consultar.',
        });
      let resultado: Record<string, unknown>;
      let bloqueo = 0;
      try {
        // cuento tambien los intentos fallidos; el proveedor puede haber recibido la solicitud
        const respuesta = await dependencias.consultar(vin);
        if (respuesta.status === 429) {
          const retry = respuesta.headers.get('Retry-After');
          const segundos = Number(retry);
          const fecha = retry ? Date.parse(retry) : NaN;
          bloqueo = Math.min(
            86400,
            Math.max(
              60,
              Number.isFinite(segundos)
                ? segundos
                : Number.isFinite(fecha)
                ? Math.ceil((fecha - Date.now()) / 1000)
                : 60,
            ),
          );
          resultado = {
            estado: 'espera',
            segundos: bloqueo,
            mensaje:
              'GetAPI alcanzo su limite de consultas. Intenta mas tarde.',
          };
        } else if (respuesta.status === 404) {
          resultado = {
            estado: 'error',
            mensaje:
              'GetAPI no tiene una ficha para este VIN. Puedes completar los datos manualmente.',
          };
        } else if (!respuesta.ok) {
          resultado = {
            estado: 'error',
            mensaje:
              'No se pudo consultar GetAPI. Puedes continuar manualmente.',
          };
        } else {
          resultado = {
            estado: 'datos',
            ficha: adaptarFichaVin(await respuesta.json(), vin),
          };
        }
      } catch {
        resultado = {
          estado: 'error',
          mensaje:
            'No se obtuvo una ficha valida de GetAPI. Conservamos el VIN para completar los datos manualmente.',
        };
      }
      await dependencias.finalizar(reserva.token!, resultado, bloqueo);
      return responder(resultado);
    } catch {
      // no devuelvo errores internos que puedan contener datos del proveedor o credenciales
      return responder(
        {
          mensaje:
            'No se pudo completar la consulta. Intenta mas tarde o registra manualmente.',
        },
        503,
      );
    }
  };
}
