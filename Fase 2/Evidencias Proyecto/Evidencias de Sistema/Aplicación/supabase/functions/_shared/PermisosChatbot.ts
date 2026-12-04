// comparto esta regla con la app para no mantener dos versiones del mismo permiso
export type PerfilChatbot = 'recepcion' | 'mecanico';
export type EstadoCasoChatbot =
  | 'ingresado'
  | 'diagnostico_inicial'
  | 'asignado'
  | 'en_revision'
  | 'diagnosticado'
  | 'cerrado';
export interface UsuarioPermisosChatbot {
  usuarioId: string;
  tallerId: string;
  perfil: PerfilChatbot | 'administrador';
}
export interface CasoPermisosChatbot {
  id: string;
  tallerId: string;
  estado: EstadoCasoChatbot;
  recepcionResponsableId: string;
  mecanicoResponsableId: string | null;
}
export interface PermisoChatbot {
  puedeVer: boolean;
  puedeEscribir: boolean;
  modo: PerfilChatbot | null;
  motivo: string;
}
export function obtenerPermisoChatbot(
  usuario: UsuarioPermisosChatbot,
  caso: CasoPermisosChatbot,
): PermisoChatbot {
  const denegar = (motivo: string): PermisoChatbot => ({
    puedeVer: false,
    puedeEscribir: false,
    modo: null,
    motivo,
  });
  if (usuario.perfil === 'administrador')
    return denegar('El perfil administrador no utiliza el asistente.');
  if (usuario.tallerId !== caso.tallerId)
    return denegar('El caso pertenece a otro taller.');
  if (usuario.perfil !== 'mecanico')
    return denegar('El asistente esta disponible solo para mecanicos.');
  if (caso.mecanicoResponsableId !== usuario.usuarioId)
    return denegar('El caso no esta asignado a este mecanico.');
  if (caso.estado === 'cerrado')
    return {
      puedeVer: true,
      puedeEscribir: false,
      modo: 'mecanico',
      motivo: 'El caso esta cerrado.',
    };
  if (!['asignado', 'en_revision', 'diagnosticado'].includes(caso.estado))
    return denegar('Recepcion aun no entrega formalmente el caso.');
  return {
    puedeVer: true,
    puedeEscribir: true,
    modo: 'mecanico',
    motivo: 'El mecanico asignado mantiene la responsabilidad del caso.',
  };
}
