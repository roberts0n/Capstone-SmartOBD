import type { Subscription } from 'react-native-ble-plx';
import type { ServicioBle } from '../escaner/ServicioBle';
import type {
  InformacionCaracteristicaGatt,
  MetricasRecepcionElm,
  RespuestaElm,
  TraduccionObd,
  FragmentoRecepcionElm,
} from '../tipos/ble';
import {
  AcumuladorRespuestaObd,
  asciiABase64,
  base64ABytes,
} from './AcumuladorRespuestaObd';
import { traducirPidMode01 } from './CatalogoPidsMode01';
import type { ContextoLecturaMode01 } from './CatalogoPidsMode01';
import { obtenerTiempoMs } from '../utilidades/medicionTiempo';

// Solo se permite un comando pendiente. Su promesa se resuelve cuando el
// acumulador encuentra ">" o se rechaza por timeout, error BLE o cancelacion.
interface ComandoPendiente {
  resolver: (respuesta: RespuestaElm) => void;
  rechazar: (error: Error) => void;
  temporizador: ReturnType<typeof setTimeout>;
  metricasRecepcion: MetricasRecepcionElm;
  fragmentos: FragmentoRecepcionElm[];
}

/** Adjunta evidencia parcial tambien cuando falta el prompt o se corta BLE. */
export class ErrorCapturaElm extends Error {
  constructor(mensaje: string, public readonly captura: RespuestaElm) {
    super(mensaje);
    this.name = 'ErrorCapturaElm';
  }
}

export interface ManejadoresNotificacionElm {
  alRecibirFragmento: (textoAscii: string, bytes: number[]) => void;
  alOcurrirError: (error: Error) => void;
}

/**
 * Implementa el protocolo de texto ELM327 sobre un transporte BLE ya conectado.
 *
 * ServicioBle se ocupa de GATT. Esta clase se ocupa de ASCII, retorno de carro,
 * fragmentos de respuesta, prompt final y espera de un comando a la vez.
 */
export class ServicioElm327 {
  private suscripcionNotificacion: Subscription | null = null;
  private readonly acumuladorRespuesta = new AcumuladorRespuestaObd();
  private comandoPendiente: ComandoPendiente | null = null;
  private esperandoPromptTardio = false;
  private versionSuscripcion = 0;
  private operacionActiva: symbol | null = null;

  reservarOperacion(): symbol {
    if (this.operacionActiva || this.comandoPendiente)
      throw new Error('El escáner está realizando otra operación.');
    this.operacionActiva = Symbol('operacion-escaner');
    return this.operacionActiva;
  }

  liberarOperacion(token: symbol): void {
    if (this.operacionActiva === token) this.operacionActiva = null;
  }

  constructor(private readonly servicioBle: ServicioBle) {}

  /**
   * Activa RX sobre la caracteristica elegida por el usuario.
   * Cada fragmento se informa a la consola y tambien se agrega al acumulador.
   */
  suscribirse(
    idDispositivo: string,
    caracteristica: InformacionCaracteristicaGatt,
    manejadores: ManejadoresNotificacionElm,
  ): void {
    this.cancelarSuscripcion();
    const version = this.versionSuscripcion;
    this.suscripcionNotificacion = this.servicioBle.monitorear(
      idDispositivo,
      caracteristica,
      (error, valorBase64) => {
        if (version !== this.versionSuscripcion) return;
        if (error) {
          this.esperandoPromptTardio = true;
          const errorNotificacion = new Error(error.message);
          manejadores.alOcurrirError(errorNotificacion);
          this.rechazarPendiente(errorNotificacion);
          return;
        }
        if (!valorBase64) {
          return;
        }
        try {
          // Se decodifica aqui para mostrar inmediatamente cada fragmento.
          const bytes = base64ABytes(valorBase64);
          const textoAscii = String.fromCharCode(...bytes);
          const pendienteActual = this.comandoPendiente;
          if (pendienteActual) {
            pendienteActual.fragmentos.push({
              fecha: new Date().toISOString(),
              marcaTiempoMs: obtenerTiempoMs(),
              base64: valorBase64,
              textoAscii,
              bytes,
            });
            pendienteActual.metricasRecepcion.primerFragmentoMs ??=
              obtenerTiempoMs();
            pendienteActual.metricasRecepcion.cantidadFragmentos += 1;
            pendienteActual.metricasRecepcion.cantidadBytes += bytes.length;
          }
          manejadores.alRecibirFragmento(textoAscii, bytes);
          this.acumuladorRespuesta.agregarBase64(valorBase64);
          if (
            !this.comandoPendiente &&
            this.acumuladorRespuesta.estaCompleta()
          ) {
            this.esperandoPromptTardio = false;
            this.acumuladorRespuesta.consumir();
          }
          // La promesa del comando no termina hasta recibir el prompt completo.
          if (
            this.comandoPendiente &&
            this.acumuladorRespuesta.estaCompleta()
          ) {
            const pendiente = this.comandoPendiente;
            pendiente.metricasRecepcion.respuestaCompletaMs = obtenerTiempoMs();
            const respuestaAcumulada = this.acumuladorRespuesta.consumir();
            const respuesta: RespuestaElm = {
              ...respuestaAcumulada,
              metricasRecepcion: pendiente.metricasRecepcion,
              fragmentos: pendiente.fragmentos,
            };
            this.comandoPendiente = null;
            clearTimeout(pendiente.temporizador);
            pendiente.resolver(respuesta);
          }
        } catch (capturado) {
          const errorDecodificacion = convertirAError(capturado);
          manejadores.alOcurrirError(errorDecodificacion);
          this.rechazarPendiente(errorDecodificacion);
        }
      },
    );
  }

  /** Permite a la pantalla comprobar si RX esta preparado. */
  estaSuscrito(): boolean {
    return this.suscripcionNotificacion !== null;
  }

  /** No asignar la respuesta tardia de un comando al siguiente. */
  estaSincronizado(): boolean {
    return !this.esperandoPromptTardio;
  }

  /**
   * Envia un comando y espera su respuesta completa.
   * El comando se normaliza, se agrega "\r" y luego se codifica como Base64.
   */
  async enviarComando(
    idDispositivo: string,
    caracteristicaEscritura: InformacionCaracteristicaGatt,
    comando: string,
    tiempoEsperaMs = 10000,
    operacion?: symbol,
  ): Promise<RespuestaElm> {
    if (this.operacionActiva && this.operacionActiva !== operacion)
      throw new Error('El escáner está realizando otra operación.');
    if (!this.suscripcionNotificacion) {
      throw new Error(
        'Suscríbete a la característica de notificación primero.',
      );
    }
    if (this.comandoPendiente) {
      throw new Error('Ya existe un comando ELM327 pendiente.');
    }
    if (this.esperandoPromptTardio) {
      throw new Error(
        'Falta el prompt del comando anterior. Reconecta el escáner antes de continuar.',
      );
    }

    const comandoNormalizado = comando.trim().toUpperCase();
    this.acumuladorRespuesta.reiniciar();
    const metricasRecepcion: MetricasRecepcionElm = {
      inicioComandoMs: obtenerTiempoMs(),
      escrituraBleCompletaMs: null,
      primerFragmentoMs: null,
      respuestaCompletaMs: null,
      cantidadFragmentos: 0,
      cantidadBytes: 0,
    };
    // El timeout evita dejar la interfaz bloqueada si el canal RX es incorrecto
    // o si el adaptador deja de responder.
    const promesaRespuesta = new Promise<RespuestaElm>((resolver, rechazar) => {
      const temporizador = setTimeout(() => {
        this.esperandoPromptTardio = true;
        this.rechazarPendiente(
          new Error(
            `Tiempo agotado esperando el prompt > para ${comandoNormalizado}.`,
          ),
        );
      }, tiempoEsperaMs);
      this.comandoPendiente = {
        resolver,
        rechazar,
        temporizador,
        metricasRecepcion,
        fragmentos: [],
      };
    });
    // La promesa de RX ya tiene un consumidor aunque la escritura BLE demore.
    // Evita rechazos sin manejar y permite resolver por timeout de extremo a extremo.
    this.servicioBle
      .escribir(
        idDispositivo,
        caracteristicaEscritura,
        asciiABase64(`${comandoNormalizado}\r`),
      )
      .then(() => {
        metricasRecepcion.escrituraBleCompletaMs = obtenerTiempoMs();
      })
      .catch(capturado => {
        // Una escritura anterior no debe rechazar un comando posterior.
        if (this.comandoPendiente?.metricasRecepcion === metricasRecepcion) {
          this.esperandoPromptTardio = true;
          this.rechazarPendiente(convertirAError(capturado));
        }
      });
    return promesaRespuesta;
  }

  /** Cancela RX y cualquier comando que aun este esperando una respuesta. */
  cancelarSuscripcion(): void {
    this.versionSuscripcion += 1;
    this.suscripcionNotificacion?.remove();
    this.suscripcionNotificacion = null;
    this.rechazarPendiente(new Error('Suscripción ELM327 cancelada.'));
    this.acumuladorRespuesta.reiniciar();
    this.esperandoPromptTardio = false;
  }

  private rechazarPendiente(error: Error): void {
    if (!this.comandoPendiente) {
      return;
    }
    const pendiente = this.comandoPendiente;
    this.comandoPendiente = null;
    clearTimeout(pendiente.temporizador);
    pendiente.rechazar(
      new ErrorCapturaElm(error.message, {
        ...this.acumuladorRespuesta.consumir(),
        metricasRecepcion: pendiente.metricasRecepcion,
        fragmentos: pendiente.fragmentos,
      }),
    );
  }
}

/** Traduce comandos OBD sin reemplazar la respuesta cruda del resultado. */
export function traducirRespuestaObd(
  comando: string,
  respuestaCruda: string,
  contextoMode01?: ContextoLecturaMode01,
): TraduccionObd {
  const comandoNormalizado = comando.trim().toUpperCase();

  if (['03', '07', '0A'].includes(comandoNormalizado)) {
    return crearErrorTraduccion(
      'Los DTC requieren protocolo y formato confirmados. Usa "Leer todos los DTC".',
    );
  }

  const traduccionPid = traducirPidMode01(
    comandoNormalizado,
    respuestaCruda,
    contextoMode01,
  );
  if (traduccionPid) {
    return traduccionPid;
  }

  return { valor: respuestaCruda.trim(), unidad: null, error: null };
}

function crearErrorTraduccion(mensaje: string): TraduccionObd {
  return { valor: null, unidad: null, error: mensaje };
}

function convertirAError(valor: unknown): Error {
  return valor instanceof Error ? valor : new Error(String(valor));
}
