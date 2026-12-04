import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SesionTaller } from '../tipos/usuarioTaller';
import type { PermisoChatbot } from './TiposChatbot';
import type {
  CursorMensajesChatbot,
  MensajeChatbot,
  SolicitudPendienteChatbot,
  ReferenciaHistoricoChatbot,
} from './TiposMensajeChatbot';
import {
  buscarRespuestaSolicitud,
  crearSolicitudChatbot,
  enviarMensajeCaso,
  ErrorEnvioChatbot,
  guardarSolicitudPendiente,
  obtenerPaginaMensajesCaso,
  obtenerPermisoCasoChatbot,
  permiteReintentarPendiente,
  recuperarSolicitudPendiente,
  retirarSolicitudPendiente,
  type OpcionesLecturaChatbot,
} from './ServicioMensajesChatbot';
import { obtenerReferenciaRegistroMediciones } from '../diagnosticos/RegistrosMediciones';

function mensajeError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'No se pudo completar la operación.';
}

function combinarMensajes(
  anteriores: MensajeChatbot[],
  actuales: MensajeChatbot[],
) {
  return [
    ...new Map([...anteriores, ...actuales].map(m => [m.id, m])).values(),
  ];
}

export function useConversacionCaso(
  casoId: string,
  sesion: SesionTaller,
  historicoInicial: ReferenciaHistoricoChatbot | null = null,
  lecturas?: OpcionesLecturaChatbot,
) {
  const lecturasActuales = useRef(lecturas);
  lecturasActuales.current = lecturas;
  const [estadoEnvio, establecerEstadoEnvio] = useState(
    'Preparando respuesta…',
  );
  const [historico, establecerHistorico] =
    useState<ReferenciaHistoricoChatbot | null>(historicoInicial);
  const historicoActual = useRef(historico);
  historicoActual.current = historico;
  const claveContexto = `${sesion.tallerId}:${sesion.usuarioId}:${casoId}`;
  const contextoActual = useRef(claveContexto);
  contextoActual.current = claveContexto;
  const activa = useRef(true);
  const generacion = useRef(0);
  const numeroCarga = useRef(0);
  const operacion = useRef<symbol | null>(null);
  const paginaEnCurso = useRef(false);
  const pendienteActual = useRef<SolicitudPendienteChatbot | null>(null);
  const cursorActual = useRef<CursorMensajesChatbot | null>(null);
  const referenciaEntrante = useRef(historicoInicial);
  referenciaEntrante.current = historicoInicial;
  useEffect(() => {
    if (!operacion.current && !pendienteActual.current) {
      historicoActual.current = referenciaEntrante.current;
      establecerHistorico(referenciaEntrante.current);
    }
  }, [claveContexto, historicoInicial?.id]);
  const [mensajes, establecerMensajes] = useState<MensajeChatbot[]>([]);
  const [permiso, establecerPermiso] = useState<PermisoChatbot | null>(null);
  const [pendiente, establecerPendiente] =
    useState<SolicitudPendienteChatbot | null>(null);
  const [borrador, establecerBorrador] = useState('');
  const [cargando, establecerCargando] = useState(true);
  const [historialDisponible, establecerHistorialDisponible] = useState(false);
  const [enviando, establecerEnviando] = useState(false);
  const [cargandoAnteriores, establecerCargandoAnteriores] = useState(false);
  const [hayAnteriores, establecerHayAnteriores] = useState(false);
  const [error, establecerError] = useState<string | null>(null);

  const vigente = useCallback(
    () => activa.current && contextoActual.current === claveContexto,
    [claveContexto],
  );

  const recargar = useCallback(async () => {
    if (!vigente() || operacion.current) return;
    const numero = ++numeroCarga.current;
    establecerCargando(true);
    establecerError(null);
    establecerCargandoAnteriores(false);
    try {
      const acceso = await obtenerPermisoCasoChatbot(casoId, sesion);
      if (!vigente() || numero !== numeroCarga.current) return;
      establecerPermiso(acceso);
      if (!acceso.puedeVer) {
        establecerMensajes([]);
        establecerHistorialDisponible(false);
        throw new Error(acceso.motivo);
      }
      const [pagina, local] = await Promise.all([
        obtenerPaginaMensajesCaso(casoId, sesion),
        recuperarSolicitudPendiente(casoId, sesion),
      ]);
      if (!vigente() || numero !== numeroCarga.current) return;
      let porConfirmar = local;
      if (local) {
        const respuesta =
          pagina.mensajes.find(
            m =>
              m.tipoAutor === 'asistente' &&
              m.metadatos.solicitudId === local.solicitudId,
          ) ?? (await buscarRespuestaSolicitud(local, sesion));
        if (!vigente() || numero !== numeroCarga.current) return;
        if (respuesta) {
          await retirarSolicitudPendiente(local, sesion);
          porConfirmar = null;
        }
      }
      if (!vigente() || numero !== numeroCarga.current) return;
      if (porConfirmar?.registroMedicionesId) {
        const referencia = await obtenerReferenciaRegistroMediciones(
          porConfirmar.registroMedicionesId,
          casoId,
          sesion,
        ).catch(() => null);
        if (!vigente() || numero !== numeroCarga.current) return;
        // recupero tambien la referencia original del pendiente, no la seleccion nueva
        const seleccion = referencia ?? {
          id: porConfirmar.registroMedicionesId,
          titulo: 'Registro no disponible',
          inicio: '',
          duracionRealMs: 0,
        };
        historicoActual.current = seleccion;
        establecerHistorico(seleccion);
      } else if (porConfirmar) {
        historicoActual.current = null;
        establecerHistorico(null);
      }
      pendienteActual.current = porConfirmar;
      establecerPendiente(porConfirmar);
      if (porConfirmar) establecerBorrador(porConfirmar.mensaje);
      else if (local) establecerBorrador('');
      establecerMensajes(pagina.mensajes);
      cursorActual.current = pagina.cursorAnterior;
      establecerHayAnteriores(pagina.hayAnteriores);
      establecerHistorialDisponible(true);
    } catch (capturado) {
      if (vigente() && numero === numeroCarga.current) {
        establecerError(mensajeError(capturado));
        establecerHistorialDisponible(false);
      }
    } finally {
      if (vigente() && numero === numeroCarga.current)
        establecerCargando(false);
    }
  }, [casoId, sesion, vigente]);

  useEffect(() => {
    const controlCarga = numeroCarga;
    const controlGeneracion = generacion;
    controlGeneracion.current++;
    activa.current = true;
    operacion.current = null;
    pendienteActual.current = null;
    cursorActual.current = null;
    paginaEnCurso.current = false;
    establecerMensajes([]);
    establecerPermiso(null);
    establecerPendiente(null);
    establecerBorrador('');
    establecerEnviando(false);
    establecerHistorialDisponible(false);
    establecerHayAnteriores(false);
    recargar().catch(() => undefined);
    return () => {
      activa.current = false;
      controlCarga.current++;
      controlGeneracion.current++;
    };
  }, [recargar]);

  useEffect(() => {
    const suscripcion = AppState.addEventListener('change', estado => {
      if (estado === 'active' && vigente()) recargar().catch(() => undefined);
    });
    return () => suscripcion.remove();
  }, [recargar, vigente]);

  async function cargarAnteriores() {
    if (
      !cursorActual.current ||
      !hayAnteriores ||
      cargando ||
      operacion.current ||
      paginaEnCurso.current
    )
      return;
    paginaEnCurso.current = true;
    establecerCargandoAnteriores(true);
    const numero = numeroCarga.current;
    const epoca = generacion.current;
    try {
      const pagina = await obtenerPaginaMensajesCaso(
        casoId,
        sesion,
        cursorActual.current,
      );
      if (!vigente() || numero !== numeroCarga.current) return;
      establecerMensajes(actuales =>
        combinarMensajes(pagina.mensajes, actuales),
      );
      cursorActual.current = pagina.cursorAnterior;
      establecerHayAnteriores(pagina.hayAnteriores);
    } catch (capturado) {
      if (vigente() && numero === numeroCarga.current)
        establecerError(mensajeError(capturado));
    } finally {
      if (vigente() && numero === numeroCarga.current)
        establecerCargandoAnteriores(false);
      if (generacion.current === epoca) paginaEnCurso.current = false;
    }
  }

  async function procesarEnvio(textoDirecto?: string): Promise<boolean> {
    const epoca = generacion.current;
    const sigueVigente = () => vigente() && generacion.current === epoca;
    if (
      !sigueVigente() ||
      operacion.current ||
      cargando ||
      cargandoAnteriores ||
      !historialDisponible ||
      !permiso?.puedeEscribir
    )
      return false;
    const anterior = pendienteActual.current;
    if (textoDirecto !== undefined && (anterior || borrador.trim()))
      return false;
    if (anterior && !permiteReintentarPendiente(anterior.codigoError))
      return false;
    let solicitud: SolicitudPendienteChatbot;
    try {
      solicitud =
        anterior ??
        crearSolicitudChatbot(
          casoId,
          textoDirecto ?? borrador,
          sesion,
          historicoActual.current?.id,
        );
    } catch (capturado) {
      establecerError(mensajeError(capturado));
      return false;
    }
    const identificadorOperacion = Symbol('envio-chatbot');
    if (!anterior && lecturasActuales.current?.disponibilidad)
      solicitud = {
        ...solicitud,
        disponibilidadLecturas: lecturasActuales.current.disponibilidad,
      };
    operacion.current = identificadorOperacion;
    establecerEnviando(true);
    establecerEstadoEnvio('Preparando respuesta…');
    establecerError(null);
    let guardadoLocal = false;
    try {
      // primero dejo el id en el telefono; si se cierra la app, no lo invento otra vez
      await guardarSolicitudPendiente(solicitud, sesion);
      guardadoLocal = true;
      if (!sigueVigente()) return true;
      pendienteActual.current = solicitud;
      establecerPendiente(solicitud);
      if (textoDirecto !== undefined) establecerBorrador(solicitud.mensaje);
      const respuesta = await enviarMensajeCaso(solicitud, sesion, {
        ...lecturasActuales.current,
        alEstado: estado => {
          if (sigueVigente()) establecerEstadoEnvio(estado);
        },
        ejecutar: async (llamada, version) => {
          if (!sigueVigente() || !lecturasActuales.current?.ejecutar)
            throw new Error('La conversación ya no está disponible.');
          return lecturasActuales.current.ejecutar(llamada, version);
        },
        guardar: async actual => {
          await guardarSolicitudPendiente(actual, sesion);
          solicitud = actual;
          if (sigueVigente()) {
            pendienteActual.current = actual;
            establecerPendiente(actual);
          }
        },
      });
      if (!sigueVigente()) return true;
      establecerMensajes(actuales => combinarMensajes(actuales, [respuesta]));
      await retirarSolicitudPendiente(solicitud, sesion);
      if (!sigueVigente()) return true;
      pendienteActual.current = null;
      establecerPendiente(null);
      establecerBorrador('');
      operacion.current = null;
      await recargar();
      return true;
    } catch (capturado) {
      if (!sigueVigente()) return guardadoLocal;
      if (guardadoLocal) {
        const codigo =
          capturado instanceof ErrorEnvioChatbot
            ? capturado.codigo
            : 'sin_confirmacion';
        const porConfirmar = { ...solicitud, codigoError: codigo };
        pendienteActual.current = porConfirmar;
        establecerPendiente(porConfirmar);
        await guardarSolicitudPendiente(porConfirmar, sesion).catch(
          () => undefined,
        );
      }
      if (sigueVigente()) establecerError(mensajeError(capturado));
      // un pendiente local ya puede recuperarse sin transcribir el audio otra vez
      return guardadoLocal;
    } finally {
      if (operacion.current === identificadorOperacion)
        operacion.current = null;
      if (sigueVigente()) establecerEnviando(false);
    }
  }

  async function descartarPendiente() {
    const epoca = generacion.current;
    const sigueVigente = () => vigente() && generacion.current === epoca;
    const local = pendienteActual.current;
    if (!sigueVigente() || !local || operacion.current || cargando) return;
    const identificadorOperacion = Symbol('retirar-pendiente');
    operacion.current = identificadorOperacion;
    establecerEnviando(true);
    try {
      // descarto solo la copia local; nunca borro lo que ya existe en el historial
      await retirarSolicitudPendiente(local, sesion);
      if (!sigueVigente()) return;
      pendienteActual.current = null;
      establecerPendiente(null);
      establecerBorrador(local.mensaje);
      establecerError(null);
    } catch (capturado) {
      if (sigueVigente()) establecerError(mensajeError(capturado));
    } finally {
      if (operacion.current === identificadorOperacion)
        operacion.current = null;
      if (sigueVigente()) establecerEnviando(false);
    }
  }

  return {
    historico,
    quitarHistorico: () => {
      if (
        !vigente() ||
        operacion.current ||
        pendienteActual.current ||
        cargando
      )
        return;
      historicoActual.current = null;
      establecerHistorico(null);
    },
    mensajes,
    permiso,
    pendiente,
    borrador,
    establecerBorrador,
    cargando,
    historialDisponible,
    enviando,
    estadoEnvio,
    cargandoAnteriores,
    hayAnteriores,
    error,
    recargar,
    cargarAnteriores,
    enviar: async () => {
      await procesarEnvio();
    },
    enviarTexto: (texto: string) => procesarEnvio(texto),
    descartarPendiente,
    puedeReintentar:
      !!pendiente && permiteReintentarPendiente(pendiente.codigoError),
  };
}
