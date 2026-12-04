import {
  esMedicionValida,
  interpretarMedicionPid,
  type SeleccionOrigenPid,
} from '../obd/MuestreoPids';
import type { RespuestaElm } from '../tipos/ble';

export const RPM_MINIMAS_MOTOR_EN_MARCHA = 300;
const CANTIDAD_LECTURAS = 2;

export type EstadoVerificacionMotor =
  | 'en-marcha'
  | 'detenido'
  | 'no-verificable';

export interface VerificacionMotor {
  estado: EstadoVerificacionMotor;
  lecturasRpm: number[];
  mensaje: string;
  origenRpm?: SeleccionOrigenPid | null;
}

export async function verificarMotorEnMarcha(
  enviar: (comando: string) => Promise<RespuestaElm>,
  cancelado: () => boolean = () => false,
  origenInicial: SeleccionOrigenPid | null = null,
): Promise<VerificacionMotor> {
  const lecturasRpm: number[] = [];
  let origenRpm = origenInicial;

  for (let indice = 0; indice < CANTIDAD_LECTURAS; indice += 1) {
    if (cancelado()) {
      throw new Error('La verificación del motor fue cancelada.');
    }

    try {
      const respuesta = await enviar('010C');
      if (cancelado()) {
        throw new Error('La verificación del motor fue cancelada.');
      }
      // conservo la misma ecu, aunque cambie el orden de las respuestas
      const lectura = interpretarMedicionPid(
        '010C',
        respuesta.textoAscii,
        { pidsSoportados: ['010C'], respuestasConfiguracion: {} },
        origenRpm,
      );
      origenRpm = lectura.seleccion;
      const traduccion = lectura.traduccion;
      if (!esMedicionValida(traduccion)) {
        return {
          estado: 'no-verificable',
          lecturasRpm,
          origenRpm,
          mensaje:
            traduccion?.error ?? 'La ECU no entrego una lectura RPM valida.',
        };
      }
      lecturasRpm.push(traduccion!.valor as number);
    } catch (capturado) {
      if (cancelado()) throw capturado;
      return {
        estado: 'no-verificable',
        lecturasRpm,
        origenRpm,
        mensaje: mensajeError(capturado),
      };
    }
  }

  const enMarcha = lecturasRpm.every(rpm => rpm >= RPM_MINIMAS_MOTOR_EN_MARCHA);
  return enMarcha
    ? {
        estado: 'en-marcha',
        lecturasRpm,
        origenRpm,
        mensaje: `Motor verificado con ${lecturasRpm.join(' y ')} rpm.`,
      }
    : {
        estado: 'detenido',
        lecturasRpm,
        origenRpm,
        mensaje: `El motor no se mantiene sobre ${RPM_MINIMAS_MOTOR_EN_MARCHA} rpm.`,
      };
}

function mensajeError(capturado: unknown): string {
  return capturado instanceof Error ? capturado.message : String(capturado);
}
