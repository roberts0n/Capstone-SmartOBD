import { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';
import type { SesionTaller } from '../tipos/usuarioTaller';
import {
  crearIdAudio,
  descartarAudioConsulta,
  detenerAudioConsulta,
  ErrorAudioConsulta,
  iniciarAudioConsulta,
  solicitarPermisoMicrofono,
  transcribirAudioConsulta,
  type AudioConsulta,
} from './AudioConsulta';

type EstadoVoz =
  | 'inactivo'
  | 'preparando'
  | 'grabando'
  | 'deteniendo'
  | 'listo'
  | 'transcribiendo'
  | 'enviando'
  | 'error';
interface Opciones {
  casoId: string;
  sesion: SesionTaller;
  visible: boolean;
  habilitado: boolean;
  bloqueado: boolean;
  alEnviar: (texto: string) => Promise<boolean>;
}
export function useConsultaVoz(opciones: Opciones) {
  const clave = `${opciones.sesion.tallerId}:${opciones.sesion.usuarioId}:${opciones.casoId}`;
  const actual = useRef(opciones);
  actual.current = opciones;
  const contexto = useRef(clave);
  contexto.current = clave;
  const generacion = useRef(0),
    montada = useRef(true),
    presionado = useRef(false),
    inicio = useRef(0);
  const id = useRef<string | null>(null),
    audioActual = useRef<AudioConsulta | null>(null),
    textoActual = useRef<string | null>(null);
  const cancelacion = useRef<AbortController | null>(null);
  const estadoActual = useRef<EstadoVoz>('inactivo');
  const [estado, establecerEstado] = useState<EstadoVoz>('inactivo');
  const [segundos, establecerSegundos] = useState(0);
  const [error, establecerError] = useState<string | null>(null);
  const [necesitaAjustes, establecerAjustes] = useState(false);
  const [tieneTexto, establecerTieneTexto] = useState(false);
  function cambiar(siguiente: EstadoVoz) {
    estadoActual.current = siguiente;
    if (montada.current) establecerEstado(siguiente);
  }
  function vigente(epoca: number, origen: string) {
    return (
      montada.current &&
      generacion.current === epoca &&
      contexto.current === origen &&
      actual.current.visible &&
      actual.current.habilitado &&
      AppState.currentState === 'active'
    );
  }
  function informar(e: unknown) {
    if (!montada.current) return;
    establecerError(
      e instanceof Error
        ? e.message
        : 'No se pudo completar la consulta de voz.',
    );
    establecerAjustes(
      e instanceof ErrorAudioConsulta && e.codigo === 'permiso_bloqueado',
    );
  }
  function descartar(mensaje: string | null = null) {
    generacion.current++;
    presionado.current = false;
    cancelacion.current?.abort();
    cancelacion.current = null;
    const anterior = id.current;
    id.current = null;
    audioActual.current = null;
    textoActual.current = null;
    if (anterior) descartarAudioConsulta(anterior).catch(() => undefined);
    cambiar('inactivo');
    if (montada.current) {
      establecerSegundos(0);
      establecerTieneTexto(false);
      establecerError(mensaje);
      establecerAjustes(false);
    }
  }
  async function iniciar() {
    if (
      estadoActual.current !== 'inactivo' ||
      !actual.current.habilitado ||
      actual.current.bloqueado ||
      !actual.current.visible ||
      AppState.currentState !== 'active'
    )
      return;
    const epoca = ++generacion.current,
      origen = contexto.current;
    const siguiente = crearIdAudio();
    id.current = siguiente;
    presionado.current = true;
    cambiar('preparando');
    establecerError(null);
    establecerAjustes(false);
    try {
      const permisoPrevio = await solicitarPermisoMicrofono();
      if (!vigente(epoca, origen)) return;
      if (!permisoPrevio || !presionado.current) {
        descartar();
        return;
      }
      await iniciarAudioConsulta(siguiente);
      if (!vigente(epoca, origen) || !presionado.current) return;
      inicio.current = Date.now();
      establecerSegundos(0);
      cambiar('grabando');
    } catch (e) {
      if (vigente(epoca, origen)) {
        descartar();
        informar(e);
      }
    } finally {
      // una preparacion tardia no puede reabrir el microfono de un gesto que ya termino
      if (!vigente(epoca, origen) || !presionado.current)
        descartarAudioConsulta(siguiente).catch(() => undefined);
      if (generacion.current === epoca && !vigente(epoca, origen)) descartar();
    }
  }
  async function procesar() {
    if (
      !['listo', 'error'].includes(estadoActual.current) ||
      actual.current.bloqueado ||
      (!audioActual.current && !textoActual.current)
    )
      return;
    const epoca = generacion.current,
      origen = contexto.current;
    const controlador = new AbortController();
    cancelacion.current = controlador;
    cambiar(textoActual.current ? 'enviando' : 'transcribiendo');
    establecerError(null);
    try {
      const texto =
        textoActual.current ??
        (await transcribirAudioConsulta(
          audioActual.current!,
          actual.current.casoId,
          actual.current.sesion,
          controlador.signal,
        ));
      if (!vigente(epoca, origen)) return;
      textoActual.current = texto;
      establecerTieneTexto(true);
      const grabacion = id.current;
      if (grabacion) {
        await descartarAudioConsulta(grabacion);
        if (!vigente(epoca, origen)) return;
        id.current = null;
        audioActual.current = null;
      }
      if (actual.current.bloqueado)
        throw new Error(
          'Espera a que termine la operación del chat antes de reintentar.',
        );
      cambiar('enviando');
      const aceptado = await actual.current.alEnviar(texto);
      if (!vigente(epoca, origen)) return;
      if (!aceptado)
        throw new Error(
          'No se pudo iniciar el envío. Puedes reintentarlo sin volver a grabar.',
        );
      descartar();
    } catch (e) {
      if (vigente(epoca, origen)) {
        cambiar('error');
        informar(e);
      }
    } finally {
      if (generacion.current === epoca) cancelacion.current = null;
    }
  }
  async function finalizarCaptura() {
    if (estadoActual.current !== 'grabando' || !id.current) return;
    const epoca = generacion.current,
      origen = contexto.current,
      grabacion = id.current;
    cambiar('deteniendo');
    try {
      const audio = await detenerAudioConsulta(grabacion);
      if (!vigente(epoca, origen)) return;
      if (audio.duracionMs < 1000) {
        descartar();
        return;
      }
      audioActual.current = audio;
      establecerSegundos(Math.min(60, Math.round(audio.duracionMs / 1000)));
      cambiar('listo');
      if (!presionado.current) await procesar();
    } catch (e) {
      if (vigente(epoca, origen)) {
        descartar();
        informar(e);
      }
    }
  }
  async function soltar() {
    if (!presionado.current) return;
    presionado.current = false;
    if (
      estadoActual.current === 'preparando' ||
      (estadoActual.current === 'grabando' &&
        Date.now() - inicio.current < 1000)
    ) {
      descartar();
      return;
    }
    if (estadoActual.current === 'grabando') await finalizarCaptura();
    else if (estadoActual.current === 'listo') await procesar();
    // si estaba deteniendo por el limite, finalizarCaptura continua el envio al terminar
  }
  function desplazar(dx: number) {
    if (!presionado.current || dx > -70) return false;
    descartar();
    return true;
  }

  useEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
      descartar();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    descartar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, opciones.visible, opciones.habilitado]);
  useEffect(() => {
    // el bloqueo que provoca nuestro propio envio pertenece al flujo normal del chat
    if (
      opciones.bloqueado &&
      !['inactivo', 'enviando'].includes(estadoActual.current)
    )
      descartar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opciones.bloqueado]);
  useEffect(() => {
    const app = AppState.addEventListener('change', s => {
      if (s !== 'active' && estadoActual.current !== 'inactivo')
        descartar(
          'La consulta de voz se interrumpió al salir de la aplicación.',
        );
    });
    const eventos = DeviceEventEmitter.addListener(
      'AudioConsultaEstado',
      evento => {
        if (!id.current || evento.id !== id.current) return;
        if (
          evento.estado === 'listo' &&
          evento.audio &&
          estadoActual.current === 'grabando'
        ) {
          audioActual.current = evento.audio;
          establecerSegundos(
            Math.min(60, Math.round(evento.audio.duracionMs / 1000)),
          );
          cambiar('listo');
        } else if (['error', 'interrumpido'].includes(evento.estado))
          descartar('El audio se interrumpió. Puedes volver a grabarlo.');
      },
    );
    return () => {
      app.remove();
      eventos.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (estado !== 'grabando') return;
    const temporizador = setInterval(() => {
      const duracion = Math.min(
        60,
        Math.floor((Date.now() - inicio.current) / 1000),
      );
      establecerSegundos(duracion);
      if (duracion >= 60) finalizarCaptura().catch(() => undefined);
    }, 500);
    return () => clearInterval(temporizador);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  return {
    estado,
    segundos,
    error,
    necesitaAjustes,
    tieneTexto,
    iniciar,
    soltar,
    desplazar,
    reintentar: procesar,
    descartar,
    activo: estado !== 'inactivo',
    ocupado: !['inactivo', 'error'].includes(estado),
  };
}
