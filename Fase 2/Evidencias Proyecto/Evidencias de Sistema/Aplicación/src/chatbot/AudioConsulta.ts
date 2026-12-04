import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { supabase } from '../servicios/clienteSupabase';
import { obtenerPermisoCasoChatbot } from './ServicioMensajesChatbot';
import type { SesionTaller } from '../tipos/usuarioTaller';

export interface AudioConsulta {
  id: string;
  uri: string;
  duracionMs: number;
  bytes: number;
}
interface ModuloAudioConsulta {
  iniciar: (id: string) => Promise<void>;
  detener: (id: string) => Promise<AudioConsulta>;
  descartar: (id: string) => Promise<void>;
}
export class ErrorAudioConsulta extends Error {
  constructor(mensaje: string, public codigo = 'audio') {
    super(mensaje);
  }
}
function modulo(): ModuloAudioConsulta {
  const audio = NativeModules.AudioConsulta as ModuloAudioConsulta | undefined;
  if (Platform.OS !== 'android' || !audio)
    throw new ErrorAudioConsulta(
      'Actualiza la instalación de Android para utilizar el micrófono.',
    );
  return audio;
}
export function crearIdAudio(): string {
  // este id solo identifica un archivo temporal; no funciona como credencial
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const n = Math.floor(Math.random() * 16);
    return (c === 'x' ? n : (n % 4) + 8).toString(16);
  });
}
export async function solicitarPermisoMicrofono(): Promise<boolean> {
  modulo();
  const permiso = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permiso)) return true;
  const resultado = await PermissionsAndroid.request(permiso);
  if (resultado !== PermissionsAndroid.RESULTS.GRANTED)
    throw new ErrorAudioConsulta(
      resultado === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
        ? 'Habilita el micrófono en los ajustes de la aplicación.'
        : 'Necesitamos permiso del micrófono para grabar tu consulta.',
      resultado === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
        ? 'permiso_bloqueado'
        : 'permiso_denegado',
    );
  // el gesto que abrio el permiso no inicia una grabacion al cerrar el dialogo
  return false;
}
export const iniciarAudioConsulta = (id: string) => modulo().iniciar(id);
export const detenerAudioConsulta = (id: string) => modulo().detener(id);
export async function descartarAudioConsulta(id: string) {
  await modulo().descartar(id);
}

export async function transcribirAudioConsulta(
  audio: AudioConsulta,
  casoId: string,
  sesion: SesionTaller,
  signal: AbortSignal,
): Promise<string> {
  if (
    audio.bytes > 1000000 ||
    audio.bytes < 100 ||
    audio.duracionMs < 800 ||
    audio.duracionMs > 61500
  )
    throw new ErrorAudioConsulta(
      'La grabación debe durar entre un segundo y un minuto.',
    );
  const permiso = await obtenerPermisoCasoChatbot(casoId, sesion);
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== sesion.usuarioId)
    throw new ErrorAudioConsulta('La sesión cambió. Vuelve a abrir el caso.');
  if (!permiso.puedeEscribir) throw new ErrorAudioConsulta(permiso.motivo);
  if (signal.aborted) throw new ErrorAudioConsulta('Transcripción cancelada.');
  const form = new FormData();
  form.append('casoId', casoId);
  form.append('audio', {
    uri: audio.uri,
    type: 'audio/mp4',
    name: 'consulta.m4a',
  } as unknown as Blob);
  let respuesta;
  try {
    respuesta = await supabase.functions.invoke('transcribir-consulta', {
      body: form,
      signal,
      timeout: 50000,
    });
  } catch {
    throw new ErrorAudioConsulta(
      'No se pudo conectar para transcribir. Puedes reintentarlo o escribir tu consulta.',
    );
  }
  if (respuesta.error) {
    let mensaje =
      'No se pudo transcribir el audio. Puedes reintentarlo o escribir tu consulta.';
    try {
      const detalle = await respuesta.error.context?.json();
      const codigos = [
        'sin_sesion',
        'sin_permiso',
        'archivo_invalido',
        'archivo_grande',
        'audio_largo',
        'limite',
        'sin_voz',
        'texto_largo',
        'cancelada',
        'servicio',
        'tiempo',
      ];
      if (
        codigos.includes(detalle?.codigo) &&
        typeof detalle.mensaje === 'string' &&
        detalle.mensaje.length < 300
      )
        mensaje = detalle.mensaje;
    } catch {
      /* conservo el mensaje cuando no llego una respuesta legible */
    }
    throw new ErrorAudioConsulta(mensaje);
  }
  const texto = respuesta.data?.texto;
  if (typeof texto !== 'string' || !texto.trim() || texto.length > 4000)
    throw new ErrorAudioConsulta(
      'No se reconoció una consulta válida. Intenta grabarla nuevamente.',
    );
  return texto.trim();
}
