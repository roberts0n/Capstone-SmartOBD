import type { ContextoLecturaMode01 } from '../obd/CatalogoPidsMode01';
import { interpretarLecturaNumericaPid } from '../obd/MuestreoPids';
import type { RespuestaElm, ResultadoJsonObd } from '../tipos/ble';
import { adaptarResultadoObd } from './AdaptarResultadosObd';
import {
  obtenerHerramientaObd,
  type NombreHerramientaObd,
} from './CatalogoHerramientasObd';
import type { LecturaPidEntradaChatbot } from './TiposChatbot';
import {
  ejecutarPruebaDtc,
  construirResultadoJsonDtc,
  type OpcionesPruebaDtc,
} from '../obd/dtc/PruebaDtc';
import {
  errorLecturaActual,
  leerResultadoActual,
  type LlamadaDtcActual,
  type ResultadoLecturaActual,
} from '../../supabase/functions/_shared/LecturasActualesObd';
import {
  MODOS_DTC_SNAPSHOT,
  type CategoriasDtcActual,
} from '../../supabase/functions/_shared/ResultadoDtcSnapshot';

export async function ejecutarHerramientaDtc(
  llamada: LlamadaDtcActual,
  opciones: Omit<OpcionesPruebaDtc, 'guardarAvance' | 'alProgresar'> & {
    alFallarRestauracion: () => void;
  },
): Promise<ResultadoLecturaActual> {
  try {
    const informe = await ejecutarPruebaDtc({
      ...opciones,
      guardarAvance: async () => undefined,
      alProgresar: () => undefined,
    });
    const restauracion = [...informe.capturas]
      .reverse()
      .find(c => c.fase === 'restauracion' && c.comando === 'ATH0');
    if (
      !restauracion ||
      restauracion.error ||
      !/(?:^|[\r\n])\s*OK\s*(?:[\r\n>]|$)/i.test(
        restauracion.respuesta?.textoAscii ?? '',
      )
    )
      opciones.alFallarRestauracion();
    const json = construirResultadoJsonDtc(informe);
    const categorias = {} as CategoriasDtcActual;
    const datos = [
      json.datoTraducido.confirmados,
      json.datoTraducido.pendientes,
      json.datoTraducido.permanentes,
    ];
    MODOS_DTC_SNAPSHOT.forEach((modo, i) => {
      const c = datos[i];
      categorias[modo] = {
        estado:
          c.estado === 'no-consultado' &&
          informe.capturas.some(
            captura => captura.comando === modo && captura.error,
          )
            ? 'error'
            : c.estado,
        codigos: c.codigos,
        ecu: c.ecu.map(e => ({
          identificador: e.identificador,
          estado: e.estado,
          codigos: e.codigos,
        })),
      };
    });
    return leerResultadoActual(
      {
        tipo: 'dtc',
        llamadaId: llamada.id,
        estado: 'correcto',
        obtenidoEn: json.fecha,
        alcance: informe.estado === 'completada' ? 'completo' : 'parcial',
        categorias,
      },
      llamada,
    );
  } catch {
    return errorLecturaActual(llamada, 'invalida');
  }
}

export type TipoErrorHerramientaObd =
  | 'herramienta-no-permitida'
  | 'escaner-desconectado'
  | 'pid-no-compatible'
  | 'error-comunicacion'
  | 'lectura-invalida';

export type ResultadoEjecucionHerramientaObd =
  | {
      exito: true;
      herramienta: NombreHerramientaObd;
      lectura: LecturaPidEntradaChatbot;
      ecu: string | null;
    }
  | {
      exito: false;
      tipoError: TipoErrorHerramientaObd;
      mensaje: string;
    };

export interface OpcionesEjecutarHerramientaObd {
  herramienta: string;
  pid?: string;
  casoId: string;
  pidsCompatibles: readonly string[];
  conectado: () => boolean;
  enviar: (comando: string) => Promise<RespuestaElm>;
  contextoMode01?: ContextoLecturaMode01;
  obtenerFecha?: () => string;
}

export async function ejecutarHerramientaObd(
  opciones: OpcionesEjecutarHerramientaObd,
): Promise<ResultadoEjecucionHerramientaObd> {
  const herramienta = obtenerHerramientaObd(opciones.herramienta, opciones.pid);
  if (!herramienta) {
    return error(
      'herramienta-no-permitida',
      'La herramienta solicitada no está habilitada.',
    );
  }

  if (!opciones.conectado()) {
    return error(
      'escaner-desconectado',
      'Conecta el escáner antes de solicitar una lectura en vivo.',
    );
  }

  const pidsCompatibles = new Set(
    opciones.pidsCompatibles.map(pid => pid.trim().toUpperCase()),
  );
  if (!pidsCompatibles.has(herramienta.comando)) {
    return error(
      'pid-no-compatible',
      `El vehiculo no declaro compatible el PID ${herramienta.comando}.`,
    );
  }

  try {
    const respuesta = await opciones.enviar(herramienta.comando);
    const interpretacion = interpretarLecturaNumericaPid(
      herramienta.comando,
      respuesta.textoAscii,
      opciones.contextoMode01 ?? {
        pidsSoportados: opciones.pidsCompatibles,
        respuestasConfiguracion: {},
      },
    );
    const traduccion = interpretacion.traduccion;
    const resultado: ResultadoJsonObd = {
      fecha: opciones.obtenerFecha?.() ?? new Date().toISOString(),
      dispositivo: null,
      comando: herramienta.comando,
      respuestaCruda: respuesta.textoAscii,
      datoTraducido: traduccion?.valor ?? null,
      unidad: traduccion?.unidad ?? null,
      erroresComunicacion: traduccion?.error ? [traduccion.error] : [],
    };
    const lectura = adaptarResultadoObd({
      casoId: opciones.casoId,
      resultado,
      pidsCompatibles: opciones.pidsCompatibles,
      origen: 'en-vivo',
    });

    if (!lectura.valida) {
      return error(
        'lectura-invalida',
        traduccion?.error ?? 'El escáner no entregó una lectura válida.',
      );
    }

    return {
      exito: true,
      herramienta: herramienta.nombreHerramienta,
      lectura,
      ecu: interpretacion.seleccion?.cabecera ?? null,
    };
  } catch (capturado) {
    const detalle =
      capturado instanceof Error ? capturado.message : String(capturado);
    return error(
      'error-comunicacion',
      `No se pudo completar la lectura: ${detalle}`,
    );
  }
}

function error(
  tipoError: TipoErrorHerramientaObd,
  mensaje: string,
): ResultadoEjecucionHerramientaObd {
  return { exito: false, tipoError, mensaje };
}
