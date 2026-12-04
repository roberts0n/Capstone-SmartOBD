import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useSesionEscanerObd } from '../escaner/ContextoEscanerObd';
import { obtenerCasoDiagnostico } from '../casos/ServicioCasosDiagnostico';
import { obtenerVehiculo } from '../vehiculos/ServicioVehiculos';
import { ejecutarLecturaVin } from '../obd/LecturaVin';
import { ejecutarDeteccionPids } from '../obd/DeteccionPids';
import type { ContextoLecturaMode01 } from '../obd/CatalogoPidsMode01';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { obtenerPermisoCasoChatbot } from './ServicioMensajesChatbot';
import {
  ejecutarHerramientaObd,
  ejecutarHerramientaDtc,
} from './EjecutarHerramientaObd';
import { version as versionAplicacion } from '../../package.json';
import {
  errorLecturaActual,
  listarLecturasHabilitadas,
  type DisponibilidadLecturas,
  type LlamadaLecturaActual,
  type ResultadoLecturaActual,
} from '../../supabase/functions/_shared/LecturasActualesObd';

type Preparacion = {
  version: number;
  vehiculoId: string;
  vin: string | null;
  contexto: ContextoLecturaMode01;
  confirmada: boolean;
  compatibilidadConocida: boolean;
};

export function useLecturaActualChatbot(
  casoId: string,
  sesion: SesionTaller,
  visible: boolean,
) {
  const escaner = useSesionEscanerObd();
  const version = escaner.obtenerVersionConexion();
  const [preparacion, establecerPreparacion] = useState<Preparacion | null>(
    null,
  );
  const [preparando, establecerPreparando] = useState(false);
  const [error, establecerError] = useState<string | null>(null);
  const [revision, establecerRevision] = useState(0);
  const estado = useRef({ escaner, visible, casoId, sesion, preparacion });
  estado.current = { escaner, visible, casoId, sesion, preparacion };
  const generacion = useRef(0);
  const ocupado = useRef(false);

  useEffect(() => {
    const controlGeneracion = generacion;
    const sub = AppState.addEventListener('change', actual => {
      generacion.current++;
      establecerPreparacion(null);
      if (actual === 'active') establecerRevision(n => n + 1);
    });
    return () => {
      controlGeneracion.current++;
      sub.remove();
    };
  }, []);

  function comprobar(esperada: number, intento: number) {
    const actual = estado.current;
    if (
      generacion.current !== intento ||
      !actual.visible ||
      (AppState.currentState && AppState.currentState !== 'active')
    )
      throw new Error('La lectura se interrumpió al salir de la conversación.');
    if (
      actual.escaner.obtenerVersionConexion() !== esperada ||
      !actual.escaner.estaPreparado() ||
      !actual.escaner.conectado()
    )
      throw new Error('La conexión cambió. Vuelve a preparar el escáner.');
    if (!actual.escaner.estaSincronizado())
      throw new Error('Reconecta el escáner para recuperar la comunicación.');
  }

  async function preparar() {
    if (
      ocupado.current ||
      !estado.current.visible ||
      !estado.current.escaner.estaPreparado()
    )
      return;
    ocupado.current = true;
    const intento = ++generacion.current;
    const esperada = estado.current.escaner.obtenerVersionConexion();
    establecerPreparando(true);
    establecerPreparacion(null);
    establecerError(null);
    let liberar: (() => void) | undefined;
    try {
      const permiso = await obtenerPermisoCasoChatbot(casoId, sesion);
      if (!permiso.puedeEscribir) return;
      const caso = await obtenerCasoDiagnostico(casoId);
      const vehiculo = caso ? await obtenerVehiculo(caso.vehiculoId) : null;
      if (
        !caso ||
        !vehiculo ||
        caso.tallerId !== sesion.tallerId ||
        vehiculo.tallerId !== sesion.tallerId
      )
        throw new Error('El vehículo no está disponible para esta cuenta.');
      comprobar(esperada, intento);
      const operacion = estado.current.escaner.reservarOperacion?.();
      liberar = operacion?.liberar;
      const enviarSesion =
        operacion?.enviarComando ?? estado.current.escaner.enviarComando;
      const enviar = async (comando: string) => {
        comprobar(esperada, intento);
        const respuesta = await enviarSesion(comando);
        comprobar(esperada, intento);
        return respuesta;
      };
      for (const comando of ['ATE0', 'ATL0', 'ATS1', 'ATH1', 'ATSP0']) {
        const r = await enviar(comando);
        if (
          !r.textoAscii
            .replace(/>/g, '')
            .split(/[\r\n]+/)
            .some(l => l.trim().toUpperCase() === 'OK')
        )
          throw new Error(
            'El escáner no confirmó la preparación. Reconéctalo.',
          );
      }
      const vin = await ejecutarLecturaVin(enviar);
      comprobar(esperada, intento);
      if (
        vin.advertencia?.includes('VIN distintos') ||
        (vin.vin &&
          vehiculo.vin &&
          vin.vin.toUpperCase() !== vehiculo.vin.toUpperCase())
      )
        throw new Error('El escáner no corresponde al vehículo de este caso.');
      let contexto: ContextoLecturaMode01 = {
        pidsSoportados: [],
        respuestasConfiguracion: {},
      };
      let compatibilidadConocida = false;
      try {
        const deteccion = await ejecutarDeteccionPids({
          enviar,
          cancelado: () => generacion.current !== intento,
        });
        contexto = deteccion.contextoMode01;
        compatibilidadConocida = true;
      } catch {
        // una mascara mode01 ausente no impide intentar las consultas dtc
        comprobar(esperada, intento);
        establecerError(
          'No se pudieron detectar los PID. La lectura de códigos sigue disponible.',
        );
      }
      comprobar(esperada, intento);
      establecerPreparacion({
        version: esperada,
        vehiculoId: caso.vehiculoId,
        vin: vin.vin,
        contexto,
        compatibilidadConocida,
        confirmada: !!vin.vin && !!vehiculo.vin,
      });
    } catch (e) {
      if (generacion.current === intento)
        establecerError(
          e instanceof Error ? e.message : 'No se pudo preparar la lectura.',
        );
    } finally {
      liberar?.();
      ocupado.current = false;
      establecerPreparando(false);
    }
  }

  useEffect(() => {
    const controlGeneracion = generacion;
    generacion.current++;
    establecerPreparacion(null);
    if (visible && escaner.estaPreparado()) preparar().catch(() => undefined);
    return () => {
      controlGeneracion.current++;
    };
    // preparo por caso y conexion; no por cada mensaje ni render del chat
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    casoId,
    sesion.usuarioId,
    sesion.tallerId,
    visible,
    version,
    escaner.estadoPreparacion,
    revision,
  ]);

  function disponibilidad(): DisponibilidadLecturas {
    const actual = estado.current;
    const p = actual.preparacion;
    return {
      disponible:
        !!p?.confirmada &&
        actual.visible &&
        p.version === actual.escaner.obtenerVersionConexion() &&
        actual.escaner.estaPreparado(),
      versionConexion: actual.escaner.obtenerVersionConexion(),
      dtcDisponible:
        !!p?.confirmada &&
        actual.visible &&
        p.version === actual.escaner.obtenerVersionConexion() &&
        actual.escaner.estaPreparado(),
      compatibilidadPidConocida: p?.compatibilidadConocida ?? false,
      pidsCompatibles: p?.contexto.pidsSoportados
        ? [...p.contexto.pidsSoportados]
        : [],
    };
  }

  async function ejecutar(
    llamada: LlamadaLecturaActual,
    esperada: number,
  ): Promise<ResultadoLecturaActual> {
    const p = estado.current.preparacion;
    if (ocupado.current) return errorLecturaActual(llamada, 'ocupado');
    if (
      !p?.confirmada ||
      p.version !== esperada ||
      !disponibilidad().disponible
    )
      return errorLecturaActual(llamada, 'desconectado');
    ocupado.current = true;
    const intento = generacion.current;
    let liberar: (() => void) | undefined;
    try {
      const permiso = await obtenerPermisoCasoChatbot(casoId, sesion);
      if (!permiso.puedeEscribir)
        return errorLecturaActual(llamada, 'cancelado');
      const caso = await obtenerCasoDiagnostico(casoId);
      const vehiculo = caso ? await obtenerVehiculo(caso.vehiculoId) : null;
      if (
        !caso ||
        !vehiculo ||
        caso.vehiculoId !== p.vehiculoId ||
        (p.vin &&
          vehiculo.vin &&
          p.vin.toUpperCase() !== vehiculo.vin.toUpperCase())
      )
        return errorLecturaActual(llamada, 'vehiculo');
      comprobar(esperada, intento);
      const operacion = estado.current.escaner.reservarOperacion?.();
      liberar = operacion?.liberar;
      const enviarSesion =
        operacion?.enviarComando ?? estado.current.escaner.enviarComando;
      const enviar = async (comando: string) => {
        comprobar(esperada, intento);
        const r = await enviarSesion(comando);
        comprobar(esperada, intento);
        return r;
      };
      if (llamada.nombre === 'leer_dtc_actuales') {
        const actual = estado.current.escaner;
        if (
          !actual.dispositivoConectado ||
          !actual.escrituraSeleccionada ||
          !actual.notificacionSeleccionada
        )
          return errorLecturaActual(llamada, 'desconectado');
        return await ejecutarHerramientaDtc(llamada, {
          dispositivo: actual.dispositivoConectado,
          escritura: actual.escrituraSeleccionada,
          notificacion: actual.notificacionSeleccionada,
          versionAplicacion,
          condiciones:
            'Consulta solicitada desde el chat del caso. Condiciones del motor no declaradas.',
          enviar,
          conectado: () =>
            actual.conectado() && actual.obtenerVersionConexion() === esperada,
          sincronizado: actual.estaSincronizado,
          cancelado: () =>
            generacion.current !== intento || !estado.current.visible,
          alFallarRestauracion: () => {
            actual.invalidarPreparacion?.(
              'Reconecta el escáner antes de continuar con nuevas lecturas.',
            );
            establecerPreparacion(null);
            establecerError(
              'Reconecta el escáner antes de continuar con nuevas lecturas.',
            );
          },
        });
      }
      const cabeceras = await enviar('ATH1');
      if (
        !cabeceras.textoAscii
          .replace(/>/g, '')
          .split(/[\r\n]+/)
          .some(l => l.trim().toUpperCase() === 'OK')
      )
        return errorLecturaActual(llamada, 'invalida');
      const r = await ejecutarHerramientaObd({
        herramienta: 'leer_pid_actual',
        pid: llamada.pid,
        casoId,
        pidsCompatibles: p.contexto.pidsSoportados,
        contextoMode01: p.contexto,
        conectado: () =>
          estado.current.escaner.conectado() &&
          estado.current.escaner.obtenerVersionConexion() === esperada,
        enviar,
      });
      if (!r.exito)
        return errorLecturaActual(
          llamada,
          r.tipoError === 'pid-no-compatible' ? 'incompatible' : 'invalida',
        );
      if (typeof r.lectura.valor !== 'number')
        return errorLecturaActual(llamada, 'invalida');
      return {
        llamadaId: llamada.id,
        pid: llamada.pid,
        estado: 'correcto',
        valor: r.lectura.valor,
        unidad: r.lectura.unidad ?? '',
        obtenidoEn: r.lectura.fecha,
        ecu: r.ecu,
      };
    } catch (e) {
      const texto = e instanceof Error ? e.message : '';
      return errorLecturaActual(
        llamada,
        /otra operacion|pendiente/.test(texto)
          ? 'ocupado'
          : generacion.current !== intento
          ? 'cancelado'
          : 'comunicacion',
      );
    } finally {
      liberar?.();
      ocupado.current = false;
    }
  }

  return {
    conectado: escaner.estaPreparado(),
    preparando,
    error,
    preparar,
    disponibilidad,
    ejecutar,
    cantidadHabilitadas: listarLecturasHabilitadas(disponibilidad()).length,
    necesitaConfirmacion: !!preparacion && !preparacion.confirmada,
    confirmarVehiculo: () => {
      if (
        preparacion &&
        preparacion.version === escaner.obtenerVersionConexion()
      )
        establecerPreparacion({ ...preparacion, confirmada: true });
    },
  };
}
