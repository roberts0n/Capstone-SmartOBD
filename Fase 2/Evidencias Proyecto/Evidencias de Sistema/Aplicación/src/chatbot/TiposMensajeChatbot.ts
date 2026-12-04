import type { PerfilChatbot } from './TiposChatbot';
import type {
  DisponibilidadLecturas,
  LlamadaLecturaActual,
  ResultadoLecturaActual,
} from '../../supabase/functions/_shared/LecturasActualesObd';
export type { ReferenciaHistoricoChatbot } from '../../supabase/functions/_shared/PrepararAnalisisHistorico';

export type TipoAutorMensajeChatbot =
  | 'usuario'
  | 'asistente'
  | 'sistema'
  | 'herramienta';

export interface MensajeChatbot {
  id: string;
  tallerId: string;
  casoId: string;
  autorId: string | null;
  autorNombre?: string | null;
  tipoAutor: TipoAutorMensajeChatbot;
  rolAutor: PerfilChatbot | null;
  contenido: string;
  metadatos: Record<string, unknown>;
  creadoEn: string;
}

export interface NuevoMensajeUsuarioChatbot {
  casoId: string;
  contenido: string;
  metadatos?: Record<string, unknown>;
}

export interface CursorMensajesChatbot {
  creadoEn: string;
  id: string;
}

export interface PaginaMensajesChatbot {
  mensajes: MensajeChatbot[];
  hayAnteriores: boolean;
  cursorAnterior: CursorMensajesChatbot | null;
}

export interface SolicitudPendienteChatbot {
  disponibilidadLecturas?: DisponibilidadLecturas;
  llamadaLectura?: LlamadaLecturaActual;
  versionLectura?: number;
  ejecucionLecturaId?: string;
  resultadoLectura?: ResultadoLecturaActual;
  version: 1;
  solicitudId: string;
  casoId: string;
  usuarioId: string;
  tallerId: string;
  mensaje: string;
  creadoEn: string;
  codigoError?: string;
  registroMedicionesId?: string;
}
