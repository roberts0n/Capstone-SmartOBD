import { obtenerDefinicionPidMode01 } from '../obd/CatalogoPidsMode01';
import { obtenerLecturaActual } from '../../supabase/functions/_shared/LecturasActualesObd';

const COMANDO_POR_HERRAMIENTA = {
  obtener_rpm: '010C',
  obtener_temperatura_refrigerante: '0105',
  obtener_velocidad: '010D',
} as const;

export type NombreHerramientaObd =
  | keyof typeof COMANDO_POR_HERRAMIENTA
  | 'leer_pid_actual';

export interface DefinicionHerramientaObd {
  nombreHerramienta: NombreHerramientaObd;
  comando: string;
  nombreDato: string;
}

export function obtenerHerramientaObd(
  nombre: string,
  pid?: string,
): DefinicionHerramientaObd | null {
  if (nombre === 'leer_pid_actual') {
    const lectura = obtenerLecturaActual(pid ?? '');
    return lectura
      ? {
          nombreHerramienta: nombre,
          comando: lectura.pid,
          nombreDato: lectura.nombre,
        }
      : null;
  }
  if (!Object.prototype.hasOwnProperty.call(COMANDO_POR_HERRAMIENTA, nombre)) {
    return null;
  }

  const nombreHerramienta = nombre as keyof typeof COMANDO_POR_HERRAMIENTA;
  const comando = COMANDO_POR_HERRAMIENTA[nombreHerramienta];
  const definicionPid = obtenerDefinicionPidMode01(comando);
  if (!definicionPid) {
    throw new Error(`Falta la definicion Mode 01 para ${comando}.`);
  }

  return {
    nombreHerramienta,
    comando,
    nombreDato: definicionPid.nombre,
  };
}

export function listarHerramientasObd(): DefinicionHerramientaObd[] {
  return Object.keys(COMANDO_POR_HERRAMIENTA).map(nombre => {
    const herramienta = obtenerHerramientaObd(nombre);
    if (!herramienta) {
      throw new Error(`No se pudo preparar la herramienta ${nombre}.`);
    }
    return herramienta;
  });
}
