import {
  errorLecturaActual,
  leerDisponibilidad,
  leerLlamadaActual,
  leerResultadoActual,
  type DisponibilidadLecturas,
  type LlamadaLecturaActual,
  type ResultadoLecturaActual,
} from '../../supabase/functions/_shared/LecturasActualesObd';
import { obtenerCasoDiagnostico } from '../casos/ServicioCasosDiagnostico';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { obtenerMecanicoResponsableCaso } from '../casos/ServicioAsignaciones';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { supabase } from '../servicios/clienteSupabase';
import { obtenerPermisoChatbot } from './PermisosChatbot';
import type {
  MensajeChatbot,
  NuevoMensajeUsuarioChatbot,
  TipoAutorMensajeChatbot,
  CursorMensajesChatbot,
  PaginaMensajesChatbot,
  SolicitudPendienteChatbot,
} from './TiposMensajeChatbot';
import type { PerfilChatbot } from './TiposChatbot';

interface FilaMensajeChatbot {
  id: string;
  taller_id: string;
  caso_id: string;
  autor_id: string | null;
  tipo_autor: TipoAutorMensajeChatbot;
  rol_autor: PerfilChatbot | null;
  contenido: string;
  metadatos: Record<string, unknown>;
  creado_en: string;
  autor?: { nombre: string } | null;
}

const CAMPOS_MENSAJE =
  'id, taller_id, caso_id, autor_id, tipo_autor, rol_autor, contenido, metadatos, creado_en';

const LIMITE_CONTENIDO = 12000;

export async function guardarMensajeUsuario(
  entrada: NuevoMensajeUsuarioChatbot,
  sesion: SesionTaller,
): Promise<MensajeChatbot> {
  const casoId = entrada.casoId.trim();
  const contenido = entrada.contenido.trim();

  if (!casoId) {
    throw new Error('Se necesita el identificador del caso.');
  }
  if (!contenido) {
    throw new Error('El mensaje no puede estar vacio.');
  }
  if (contenido.length > LIMITE_CONTENIDO) {
    throw new Error('El mensaje supera el límite de caracteres permitido.');
  }

  const permiso = await cargarPermiso(casoId, sesion);
  if (!permiso.puedeEscribir || !permiso.modo) {
    throw new Error(permiso.motivo);
  }

  const { data, error } = await supabase
    .from('mensajes_chatbot')
    .insert({
      taller_id: sesion.tallerId,
      caso_id: casoId,
      autor_id: sesion.usuarioId,
      tipo_autor: 'usuario',
      rol_autor: permiso.modo,
      contenido,
      metadatos: entrada.metadatos ?? {},
    })
    .select(CAMPOS_MENSAJE)
    .single();

  if (error || !data) {
    throw new Error(mensajeErrorGuardado(error));
  }

  return convertirMensaje(data as FilaMensajeChatbot);
}

export async function obtenerMensajesCaso(
  casoId: string,
  sesion: SesionTaller,
): Promise<MensajeChatbot[]> {
  const identificador = casoId.trim();
  if (!identificador) {
    throw new Error('Se necesita el identificador del caso.');
  }

  const permiso = await cargarPermiso(identificador, sesion);
  if (!permiso.puedeVer) {
    throw new Error(permiso.motivo);
  }

  const { data, error } = await supabase
    .from('mensajes_chatbot')
    .select(CAMPOS_MENSAJE)
    .eq('caso_id', identificador)
    .order('creado_en', { ascending: true });

  if (error) {
    throw new Error('No se pudo recuperar la conversacion del caso.');
  }

  return ((data ?? []) as FilaMensajeChatbot[]).map(convertirMensaje);
}

export async function obtenerPermisoCasoChatbot(
  casoId: string,
  sesion: SesionTaller,
) {
  if (sesion.debeCambiarPassword || !sesion.usuarioId || !sesion.tallerId) {
    throw new Error('Se necesita una cuenta de taller habilitada.');
  }
  const caso = await obtenerCasoDiagnostico(casoId);
  if (!caso) {
    throw new Error('El caso no existe o no está disponible para tu cuenta.');
  }

  const mecanicoResponsableId = await obtenerMecanicoResponsableCaso(
    casoId,
    caso.estado === 'cerrado',
  );

  return obtenerPermisoChatbot(
    {
      usuarioId: sesion.usuarioId,
      tallerId: sesion.tallerId,
      perfil: sesion.perfil,
    },
    {
      id: caso.id,
      tallerId: caso.tallerId,
      estado: caso.estado,
      recepcionResponsableId: caso.recepcionResponsableId,
      mecanicoResponsableId,
    },
  );
}

const cargarPermiso = obtenerPermisoCasoChatbot;

function convertirMensaje(fila: FilaMensajeChatbot): MensajeChatbot {
  return {
    id: fila.id,
    tallerId: fila.taller_id,
    casoId: fila.caso_id,
    autorId: fila.autor_id,
    tipoAutor: fila.tipo_autor,
    rolAutor: fila.rol_autor,
    contenido: fila.contenido,
    metadatos: fila.metadatos,
    creadoEn: fila.creado_en,
    ...(fila.autor ? { autorNombre: fila.autor.nombre } : {}),
  };
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FECHA =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const CAMPOS_CON_AUTOR = `${CAMPOS_MENSAJE},autor:perfiles(nombre)`;
const TAMANO_PAGINA = 40;
let almacenPendientes: ReturnType<typeof createAsyncStorage> | undefined;
let colaPendientes: Promise<unknown> = Promise.resolve();

function almacenamiento() {
  return (almacenPendientes ??= createAsyncStorage('smartobd-chatbot'));
}

function validarCuenta(sesion: SesionTaller): void {
  if (
    !sesion.usuarioId ||
    !sesion.tallerId ||
    sesion.debeCambiarPassword ||
    sesion.perfil !== 'mecanico'
  ) {
    throw new Error('Se necesita una cuenta de mecánico habilitada.');
  }
}

export async function obtenerPaginaMensajesCaso(
  casoId: string,
  sesion: SesionTaller,
  antes?: CursorMensajesChatbot,
): Promise<PaginaMensajesChatbot> {
  validarCuenta(sesion);
  if (!UUID.test(casoId))
    throw new Error('El caso no tiene un identificador válido.');
  const permiso = await cargarPermiso(casoId, sesion);
  if (!permiso.puedeVer) throw new Error(permiso.motivo);
  let consulta = supabase
    .from('mensajes_chatbot')
    .select(CAMPOS_CON_AUTOR)
    .eq('caso_id', casoId)
    .eq('taller_id', sesion.tallerId);
  if (antes) {
    if (
      !UUID.test(antes.id) ||
      !FECHA.test(antes.creadoEn) ||
      !Number.isFinite(Date.parse(antes.creadoEn))
    )
      throw new Error('La página anterior no es válida.');
    // conservo la precision de postgres para no saltarme mensajes con la misma fecha
    consulta = consulta.or(
      `creado_en.lt.${antes.creadoEn},and(creado_en.eq.${antes.creadoEn},id.lt.${antes.id})`,
    );
  }
  const { data, error } = await consulta
    .order('creado_en', { ascending: false })
    .order('id', { ascending: false })
    .limit(TAMANO_PAGINA + 1);
  if (error) throw new Error('No se pudo recuperar la conversación del caso.');
  const filas = (data ?? []) as unknown as FilaMensajeChatbot[];
  const seleccionadas = filas.slice(0, TAMANO_PAGINA);
  const ultima = seleccionadas[seleccionadas.length - 1];
  return {
    mensajes: seleccionadas.map(convertirMensaje).reverse(),
    hayAnteriores: filas.length > TAMANO_PAGINA,
    cursorAnterior: ultima
      ? { creadoEn: ultima.creado_en, id: ultima.id }
      : null,
  };
}

export async function buscarRespuestaSolicitud(
  pendiente: SolicitudPendienteChatbot,
  sesion: SesionTaller,
): Promise<MensajeChatbot | null> {
  validarCuenta(sesion);
  validarPendiente(pendiente, pendiente.casoId, sesion);
  const { data, error } = await supabase
    .from('mensajes_chatbot')
    .select(CAMPOS_MENSAJE)
    .eq('caso_id', pendiente.casoId)
    .eq('taller_id', sesion.tallerId)
    .eq('tipo_autor', 'asistente')
    .contains('metadatos', { solicitudId: pendiente.solicitudId })
    .maybeSingle();
  if (error)
    throw new Error('No se pudo comprobar si el envío ya tiene respuesta.');
  return data ? convertirMensaje(data as FilaMensajeChatbot) : null;
}

export class ErrorEnvioChatbot extends Error {
  constructor(public readonly codigo: string, mensaje: string) {
    super(mensaje);
    this.name = 'ErrorEnvioChatbot';
  }
}

export function permiteReintentarPendiente(codigo?: string): boolean {
  return (
    !codigo ||
    ![
      'resultado_indeterminado',
      'preparacion_interrumpida',
      'limite_proveedor',
      'credencial_proveedor',
      'modelo_no_disponible',
      'respuesta_invalida',
      'error_proveedor',
      'conflicto',
      'entrada_invalida',
      'historico_no_disponible',
      'historico_invalido',
      'herramienta_invalida',
      'lectura_no_disponible',
      'lectura_iniciada',
    ].includes(codigo)
  );
}

export function crearSolicitudChatbot(
  casoId: string,
  mensaje: string,
  sesion: SesionTaller,
  registroMedicionesId?: string,
): SolicitudPendienteChatbot {
  validarCuenta(sesion);
  if (
    registroMedicionesId !== undefined &&
    (!UUID.test(registroMedicionesId) || sesion.perfil !== 'mecanico')
  )
    throw new Error('El histórico no está disponible para esta cuenta.');
  const contenido = mensaje.trim();
  if (!UUID.test(casoId) || !contenido || contenido.length > 4000)
    throw new Error('Escribe un mensaje de entre 1 y 4.000 caracteres.');
  const cryptoDisponible = (
    globalThis as unknown as { crypto?: { randomUUID?: () => string } }
  ).crypto;
  // este id evita duplicados; no es una credencial ni sustituye los permisos del servidor
  const solicitudId =
    cryptoDisponible?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const numero = Math.floor(Math.random() * 16);
      return (c === 'x' ? numero : (numero % 4) + 8).toString(16);
    });
  return {
    version: 1,
    solicitudId,
    casoId,
    usuarioId: sesion.usuarioId,
    tallerId: sesion.tallerId,
    mensaje: contenido,
    ...(registroMedicionesId
      ? { registroMedicionesId: registroMedicionesId.toLowerCase() }
      : {}),
    creadoEn: new Date().toISOString(),
  };
}

export interface OpcionesLecturaChatbot {
  disponibilidad?: DisponibilidadLecturas;
  ejecutar?: (
    llamada: LlamadaLecturaActual,
    version: number,
  ) => Promise<ResultadoLecturaActual>;
  guardar?: (pendiente: SolicitudPendienteChatbot) => Promise<void>;
  alEstado?: (estado: string) => void;
}

export async function enviarMensajeCaso(
  pendiente: SolicitudPendienteChatbot,
  sesion: SesionTaller,
  opciones: OpcionesLecturaChatbot = {},
): Promise<MensajeChatbot> {
  validarCuenta(sesion);
  validarPendiente(pendiente, pendiente.casoId, sesion);
  if (pendiente.registroMedicionesId && sesion.perfil !== 'mecanico')
    throw new ErrorEnvioChatbot(
      'sin_permiso',
      'Solo el mecánico puede analizar este histórico.',
    );
  const { data: sesionActual, error: errorSesion } =
    await supabase.auth.getSession();
  if (errorSesion || sesionActual.session?.user.id !== sesion.usuarioId)
    throw new ErrorEnvioChatbot(
      'sesion_invalida',
      'Inicia sesión nuevamente con tu cuenta.',
    );
  let actual = pendiente;
  const guardar = async (nuevo: SolicitudPendienteChatbot) => {
    await (opciones.guardar
      ? opciones.guardar(nuevo)
      : guardarSolicitudPendiente(nuevo, sesion));
    actual = nuevo;
  };
  async function invocar(extra: Record<string, unknown> = {}) {
    let respuesta;
    try {
      respuesta = await supabase.functions.invoke('conversar-caso', {
        body: {
          casoId: actual.casoId,
          solicitudId: actual.solicitudId,
          mensaje: actual.mensaje,
          ...(actual.registroMedicionesId
            ? { registroMedicionesId: actual.registroMedicionesId }
            : {}),
          ...extra,
        },
        timeout: 90000,
      });
    } catch {
      throw new ErrorEnvioChatbot(
        'sin_confirmacion',
        'No se pudo confirmar el envío. Reintenta la misma solicitud desde el pendiente.',
      );
    }
    if (respuesta.error) {
      let cuerpo: { codigo?: unknown; mensaje?: unknown } | undefined;
      try {
        cuerpo = await (
          respuesta.error as {
            context?: { json?: () => Promise<typeof cuerpo> };
          }
        ).context?.json?.();
      } catch {
        /* no muestro detalles internos de red */
      }
      throw new ErrorEnvioChatbot(
        typeof cuerpo?.codigo === 'string' ? cuerpo.codigo : 'sin_confirmacion',
        typeof cuerpo?.mensaje === 'string'
          ? cuerpo.mensaje.slice(0, 700)
          : 'No se pudo confirmar la respuesta. Revisa el historial.',
      );
    }
    if (respuesta.data?.solicitudId !== actual.solicitudId)
      throw new ErrorEnvioChatbot(
        'sin_confirmacion',
        'La respuesta no corresponde al envío pendiente.',
      );
    return respuesta.data;
  }
  let resultado;
  if (!actual.llamadaLectura) {
    const disponibilidad =
      actual.disponibilidadLecturas ?? opciones.disponibilidad;
    resultado = await invocar(
      disponibilidad ? { disponibilidadLecturas: disponibilidad } : {},
    );
    if (resultado.estado === 'requiere_lectura') {
      let llamada: LlamadaLecturaActual;
      try {
        llamada = leerLlamadaActual(resultado.llamada);
      } catch {
        throw new ErrorEnvioChatbot(
          'respuesta_invalida',
          'El asistente solicito una lectura invalida.',
        );
      }
      if (
        !Number.isSafeInteger(resultado.versionConexion) ||
        resultado.versionConexion < 0
      )
        throw new ErrorEnvioChatbot(
          'respuesta_invalida',
          'No se pudo comprobar la conexión de esta lectura.',
        );
      await guardar({
        ...actual,
        llamadaLectura: llamada,
        versionLectura: resultado.versionConexion,
      });
    }
  }
  if (actual.llamadaLectura) {
    const llamada = actual.llamadaLectura;
    if (!actual.resultadoLectura) {
      if (actual.ejecucionLecturaId) {
        // si la app se cerro durante la lectura, informo la interrupcion sin repetirla
        await guardar({
          ...actual,
          resultadoLectura: errorLecturaActual(llamada, 'cancelado'),
        });
      } else {
        if (!opciones.ejecutar)
          throw new ErrorEnvioChatbot(
            'lectura_no_disponible',
            'La lectura requiere la version actualizada de la app.',
          );
        const inicio = await invocar({
          accion: 'iniciar_lectura',
          llamadaId: llamada.id,
        });
        if (inicio.estado === 'completada') resultado = inicio;
        else {
          if (
            inicio.estado !== 'ejecutar_lectura' ||
            typeof inicio.ejecucionId !== 'string' ||
            !UUID.test(inicio.ejecucionId)
          )
            throw new ErrorEnvioChatbot(
              'sin_confirmacion',
              'No se pudo confirmar el inicio de la lectura.',
            );
          await guardar({ ...actual, ejecucionLecturaId: inicio.ejecucionId });
          opciones.alEstado?.(
            llamada.nombre === 'leer_dtc_actuales'
              ? 'Leyendo códigos de avería…'
              : 'Consultando escáner…',
          );
          let lectura: ResultadoLecturaActual;
          try {
            lectura = leerResultadoActual(
              await opciones.ejecutar(llamada, actual.versionLectura!),
              llamada,
            );
          } catch {
            lectura = errorLecturaActual(llamada, 'comunicacion');
          }
          await guardar({ ...actual, resultadoLectura: lectura });
        }
      }
    }
    if (resultado?.estado !== 'completada') {
      if (!actual.resultadoLectura || !actual.ejecucionLecturaId)
        throw new ErrorEnvioChatbot(
          'sin_confirmacion',
          'La lectura quedo pendiente de confirmar.',
        );
      opciones.alEstado?.('Preparando respuesta…');
      resultado = await invocar({
        accion: 'continuar',
        llamadaId: llamada.id,
        ejecucionId: actual.ejecucionLecturaId,
        resultadoLectura: actual.resultadoLectura,
      });
    }
  }
  const fila = resultado?.mensaje as FilaMensajeChatbot | undefined;
  if (
    resultado?.estado !== 'completada' ||
    resultado.solicitudId !== pendiente.solicitudId ||
    !fila ||
    !UUID.test(fila.id) ||
    fila.caso_id !== pendiente.casoId ||
    fila.taller_id !== sesion.tallerId ||
    fila.tipo_autor !== 'asistente' ||
    fila.autor_id !== null ||
    typeof fila.contenido !== 'string' ||
    !fila.contenido.trim()
  ) {
    throw new ErrorEnvioChatbot(
      'sin_confirmacion',
      'La respuesta no pudo verificarse. Revisa el historial antes de volver a enviar.',
    );
  }
  return convertirMensaje(fila);
}

function clavePendiente(casoId: string, sesion: SesionTaller) {
  return `pendiente:${sesion.tallerId}:${sesion.usuarioId}:${casoId}`;
}

function validarPendiente(
  valor: unknown,
  casoId: string,
  sesion: SesionTaller,
): asserts valor is SolicitudPendienteChatbot {
  const p = valor as SolicitudPendienteChatbot | null;
  if (
    !p ||
    p.version !== 1 ||
    p.usuarioId !== sesion.usuarioId ||
    p.tallerId !== sesion.tallerId ||
    p.casoId !== casoId ||
    !UUID.test(p.solicitudId) ||
    !UUID.test(p.casoId) ||
    typeof p.mensaje !== 'string' ||
    !p.mensaje.trim() ||
    p.mensaje.length > 4000 ||
    typeof p.creadoEn !== 'string' ||
    !Number.isFinite(Date.parse(p.creadoEn)) ||
    (p.codigoError !== undefined && typeof p.codigoError !== 'string') ||
    (p.registroMedicionesId !== undefined &&
      (typeof p.registroMedicionesId !== 'string' ||
        !UUID.test(p.registroMedicionesId)))
  ) {
    throw new Error(
      'No se pudo verificar el envío pendiente. No se reenviará automáticamente.',
    );
  }
  if (p.disponibilidadLecturas) leerDisponibilidad(p.disponibilidadLecturas);
  if (p.llamadaLectura) {
    const llamada = leerLlamadaActual(p.llamadaLectura);
    if (
      !Number.isSafeInteger(p.versionLectura) ||
      p.versionLectura! < 0 ||
      (p.ejecucionLecturaId !== undefined && !UUID.test(p.ejecucionLecturaId))
    )
      throw new Error('El estado de la lectura pendiente es inválido.');
    if (p.resultadoLectura) {
      if (!p.ejecucionLecturaId)
        throw new Error('Falta la ejecución de esta lectura.');
      leerResultadoActual(p.resultadoLectura, llamada);
    }
  } else if (
    p.resultadoLectura ||
    p.ejecucionLecturaId ||
    p.versionLectura !== undefined
  ) {
    throw new Error('El pendiente no contiene una llamada de lectura valida.');
  }
}

function enOrden<T>(accion: () => Promise<T>): Promise<T> {
  const siguiente = colaPendientes.then(accion);
  colaPendientes = siguiente.catch(() => undefined);
  return siguiente;
}

async function leerPendiente(casoId: string, sesion: SesionTaller) {
  const texto = await almacenamiento().getItem(clavePendiente(casoId, sesion));
  if (!texto) return null;
  let pendiente: unknown;
  try {
    pendiente = JSON.parse(texto);
  } catch {
    throw new Error('No se pudo recuperar el envío pendiente.');
  }
  validarPendiente(pendiente, casoId, sesion);
  return pendiente;
}

export function recuperarSolicitudPendiente(
  casoId: string,
  sesion: SesionTaller,
): Promise<SolicitudPendienteChatbot | null> {
  validarCuenta(sesion);
  return enOrden(() => leerPendiente(casoId, sesion));
}

export function guardarSolicitudPendiente(
  pendiente: SolicitudPendienteChatbot,
  sesion: SesionTaller,
): Promise<void> {
  validarCuenta(sesion);
  validarPendiente(pendiente, pendiente.casoId, sesion);
  return enOrden(async () => {
    const actual = await leerPendiente(pendiente.casoId, sesion);
    if (
      actual &&
      (actual.solicitudId !== pendiente.solicitudId ||
        actual.mensaje !== pendiente.mensaje ||
        actual.registroMedicionesId !== pendiente.registroMedicionesId)
    )
      throw new Error(
        'Ya existe otro envío pendiente para este caso. Actualiza el historial.',
      );
    await almacenamiento().setItem(
      clavePendiente(pendiente.casoId, sesion),
      JSON.stringify(pendiente),
    );
  });
}

export function retirarSolicitudPendiente(
  pendiente: SolicitudPendienteChatbot,
  sesion: SesionTaller,
): Promise<void> {
  validarCuenta(sesion);
  validarPendiente(pendiente, pendiente.casoId, sesion);
  return enOrden(async () => {
    const actual = await leerPendiente(pendiente.casoId, sesion);
    if (actual?.solicitudId === pendiente.solicitudId)
      await almacenamiento().removeItem(
        clavePendiente(pendiente.casoId, sesion),
      );
  });
}

function mensajeErrorGuardado(error: unknown): string {
  const codigo = (error as { code?: string } | null)?.code;

  if (codigo === '42501') {
    return 'Tu cuenta no tiene permiso para escribir en esta conversación.';
  }
  if (codigo === '23503') {
    return 'El caso ya no se encuentra disponible.';
  }

  return 'No se pudo guardar el mensaje. Intenta nuevamente.';
}
