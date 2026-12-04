import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import {
  crearManejadorTranscripcion,
  ErrorTranscripcion,
} from './transcripcion.ts';

function clave(actual: string, anterior: string) {
  const valor = Deno.env.get(actual);
  return (valor ? JSON.parse(valor).default : Deno.env.get(anterior)) ?? '';
}
Deno.serve(
  crearManejadorTranscripcion({
    configurado: !!Deno.env.get('GROQ_API_KEY'),
    async autenticar(autorizacion) {
      if (!autorizacion.startsWith('Bearer ')) return null;
      const cliente = createClient(
        Deno.env.get('SUPABASE_URL')!,
        clave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
        {
          global: { headers: { Authorization: autorizacion } },
          auth: { persistSession: false, autoRefreshToken: false },
        },
      );
      const { data, error } = await cliente.auth.getUser();
      if (error || !data.user) return null;
      // compruebo tambien el perfil para no aceptar una sesion anterior al cambio de acceso
      const { data: perfil, error: errorPerfil } = await cliente
        .from('perfiles')
        .select('id,rol,activo,debe_cambiar_password')
        .eq('id', data.user.id)
        .single();
      if (
        errorPerfil ||
        !perfil ||
        !perfil.activo ||
        perfil.debe_cambiar_password ||
        perfil.rol !== 'mecanico'
      )
        return null;
      return { usuarioId: data.user.id };
    },
    async reservar(casoId, usuario) {
      const admin = createClient(
        Deno.env.get('SUPABASE_URL')!,
        clave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const { error } = await admin.rpc('reservar_transcripcion_consulta', {
        caso_objetivo: casoId,
        autor_objetivo: usuario.usuarioId,
      });
      if (error)
        throw new ErrorTranscripcion(
          error.code === '42501'
            ? 'sin_permiso'
            : error.code === 'P0001'
            ? 'limite'
            : 'servicio',
          error.code === '42501' ? 403 : error.code === 'P0001' ? 429 : 503,
        );
    },
    async transcribir(audio, signal) {
      const form = new FormData();
      form.append('file', audio, 'consulta.m4a');
      form.append('model', 'whisper-large-v3');
      form.append('language', 'es');
      form.append('response_format', 'verbose_json');
      form.append('temperature', '0');
      // doy vocabulario, sin sugerir una pregunta ni rellenar palabras que no se hayan dicho
      form.append(
        'prompt',
        'Consulta de un taller automotriz en español. Vocabulario: ralentí, RPM, refrigerante, caudalímetro, MAF, EGR, DTC, P0104.',
      );
      return fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + Deno.env.get('GROQ_API_KEY') },
        body: form,
        signal,
      });
    },
  }),
);
