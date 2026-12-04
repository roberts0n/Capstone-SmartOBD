import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import {
  crearManejadorConversacion,
  ErrorChatbot,
  type DatosContextoGuardado,
  type MensajeGuardado,
  type SnapshotContexto,
} from './conversacion.ts';
import type { CasoPermisosChatbot } from '../_shared/PermisosChatbot.ts';
import { prepararAnalisisHistorico } from '../_shared/PrepararAnalisisHistorico.ts';

function clave(actual: string, anterior: string): string {
  const claves = Deno.env.get(actual);
  return (claves ? JSON.parse(claves).default : Deno.env.get(anterior)) ?? '';
}

function comprobarError(error: { code?: string } | null): void {
  if (!error) return;
  if (error.code === '42501') throw new ErrorChatbot('sin_permiso', 403);
  if (error.code === '22023') throw new ErrorChatbot('entrada_invalida', 400);
  if (error.code === '55000' || error.code === '23505')
    throw new ErrorChatbot('ocupado', 409);
  throw new ErrorChatbot('error_persistencia', 503);
}

Deno.serve(async solicitud => {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const administrador = createClient(
    url,
    clave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  return crearManejadorConversacion({
    configurado: !!Deno.env.get('ANTHROPIC_API_KEY'),
    async pausarLectura(solicitudId, token, continuacion) {
      const { error } = await administrador.rpc('pausar_lectura_chatbot', {
        solicitud_id: solicitudId,
        token_turno: token,
        continuacion_nueva: continuacion,
      });
      comprobarError(error);
    },
    async operarLectura(entrada, usuario, accion, resultado) {
      const { data, error } = await administrador.rpc(
        'operar_lectura_chatbot',
        {
          solicitud_id: entrada.solicitudId,
          caso_objetivo: entrada.casoId,
          autor_objetivo: usuario.usuarioId,
          accion,
          llamada_id: entrada.llamadaId,
          ejecucion_objetivo: entrada.ejecucionId ?? null,
          resultado_nuevo: resultado ?? null,
        },
      );
      comprobarError(error);
      return data;
    },
    async autenticar(autorizacion) {
      const cliente = createClient(
        url,
        clave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
        {
          global: { headers: { Authorization: autorizacion } },
          auth: { persistSession: false, autoRefreshToken: false },
        },
      );
      const {
        data: { user },
        error,
      } = await cliente.auth.getUser();
      if (error || !user) return null;
      const { data: perfil, error: errorPerfil } = await cliente
        .from('perfiles')
        .select('taller_id,rol,activo,debe_cambiar_password')
        .eq('id', user.id)
        .single();
      if (
        errorPerfil ||
        !perfil ||
        !perfil.activo ||
        perfil.debe_cambiar_password ||
        perfil.rol !== 'mecanico'
      )
        return null;
      return {
        usuarioId: user.id,
        tallerId: perfil.taller_id,
        perfil: perfil.rol,
      };
    },
    async cargarCaso(casoId, usuario) {
      const { data: caso, error } = await administrador
        .from('casos_diagnosticos')
        .select('id,taller_id,estado,recepcion_responsable_id')
        .eq('id', casoId)
        .eq('taller_id', usuario.tallerId)
        .maybeSingle();
      comprobarError(error);
      if (!caso) return null;
      const { data: asignacion, error: errorAsignacion } = await administrador
        .from('asignaciones')
        .select('mecanico_id')
        .eq('caso_id', casoId)
        .eq('taller_id', usuario.tallerId)
        .eq('estado', 'activa')
        .maybeSingle();
      comprobarError(errorAsignacion);
      return {
        id: caso.id,
        tallerId: caso.taller_id,
        estado: caso.estado,
        recepcionResponsableId: caso.recepcion_responsable_id,
        mecanicoResponsableId: asignacion?.mecanico_id ?? null,
      } as CasoPermisosChatbot;
    },
    async reservar(entrada, usuario) {
      const { data, error } = await administrador.rpc(
        'reservar_turno_chatbot',
        {
          solicitud_id: entrada.solicitudId,
          caso_objetivo: entrada.casoId,
          autor_objetivo: usuario.usuarioId,
          contenido_nuevo: entrada.mensaje,
          registro_mediciones_objetivo: entrada.registroMedicionesId ?? null,
        },
      );
      comprobarError(error);
      return data;
    },
    async cargarDatos(casoId, usuario) {
      const { data: caso, error } = await administrador
        .from('casos_diagnosticos')
        .select(
          'vehiculo_id,motivo_ingreso,sintomas_informados,estado,prioridad,creado_en,conclusion_tecnica',
        )
        .eq('id', casoId)
        .eq('taller_id', usuario.tallerId)
        .single();
      comprobarError(error);
      if (!caso) throw new ErrorChatbot('caso_no_disponible', 404);
      const [vehiculo, snapshots, antecedentes] = await Promise.all([
        administrador
          .from('vehiculos')
          .select('marca,modelo,anio,combustible,antecedentes_vehiculo')
          .eq('id', caso.vehiculo_id)
          .eq('taller_id', usuario.tallerId)
          .single(),
        administrador
          .from('snapshots_diagnostico')
          .select(
            'id,secuencia,tipo,estado,motivo_parcial,resultado_dtc,valores_pid_snapshot(pid_codigo,valor,catalogo_pids(nombre,unidad)),codigos_dtc_snapshot(codigo,modo_obd,ecu)',
          )
          .eq('caso_id', casoId)
          .eq('taller_id', usuario.tallerId)
          .order('secuencia', { ascending: false })
          .limit(2),
        administrador
          .from('casos_diagnosticos')
          .select('motivo_ingreso,conclusion_tecnica,cerrado_en')
          .eq('vehiculo_id', caso.vehiculo_id)
          .eq('taller_id', usuario.tallerId)
          .eq('estado', 'cerrado')
          .neq('id', casoId)
          .order('cerrado_en', { ascending: false })
          .limit(3),
      ]);
      for (const respuesta of [vehiculo, snapshots, antecedentes])
        comprobarError(respuesta.error);
      if (!vehiculo.data) throw new ErrorChatbot('caso_no_disponible', 404);
      return {
        caso,
        vehiculo: vehiculo.data,
        snapshots: (snapshots.data ?? []) as unknown as SnapshotContexto[],
        antecedentes: antecedentes.data ?? [],
      } as DatosContextoGuardado;
    },
    async cargarHistorial(solicitudId, token) {
      const { data, error } = await administrador.rpc(
        'historial_turno_chatbot',
        { solicitud_id: solicitudId, token_turno: token },
      );
      comprobarError(error);
      return data ?? [];
    },
    async cargarHistorico(registroId, casoId, usuario) {
      if (usuario.perfil !== 'mecanico')
        throw new ErrorChatbot('sin_permiso', 403);
      const { data, error } = await administrador
        .from('registros_mediciones')
        .select(
          'id,caso_id,taller_id,titulo,inicio,duracion_real_ms,estado,motivo_fin,series',
        )
        .eq('id', registroId)
        .eq('caso_id', casoId)
        .eq('taller_id', usuario.tallerId)
        .maybeSingle();
      comprobarError(error);
      if (!data) throw new ErrorChatbot('historico_no_disponible', 404);
      try {
        return prepararAnalisisHistorico(data);
      } catch {
        throw new ErrorChatbot('historico_invalido', 422);
      }
    },
    async iniciar(solicitudId, token) {
      const { error } = await administrador.rpc('iniciar_turno_chatbot', {
        solicitud_id: solicitudId,
        token_turno: token,
      });
      comprobarError(error);
    },
    consultar(carga) {
      // leo la credencial solo aqui; no aparece en los mensajes ni en las respuestas
      return fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${Deno.env.get('ANTHROPIC_API_KEY')}`,
          'anthropic-version': '2026-10-21',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(carga),
        redirect: 'error',
        signal: AbortSignal.timeout(60000),
      });
    },
    async finalizar(solicitudId, token, resultado) {
      const { data, error } = await administrador.rpc(
        'finalizar_turno_chatbot',
        {
          solicitud_id: solicitudId,
          token_turno: token,
          respuesta_nueva: resultado.texto,
          uso_nuevo: resultado.uso,
          codigo_fallo: resultado.codigoFallo,
          indeterminado: resultado.indeterminado,
        },
      );
      comprobarError(error);
      return data as MensajeGuardado | null;
    },
  })(solicitud);
});
