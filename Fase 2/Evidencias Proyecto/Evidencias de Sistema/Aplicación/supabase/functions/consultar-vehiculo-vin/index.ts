import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { crearManejadorConsultaVin } from './consulta.ts';

function clave(actual: string, anterior: string): string {
  const claves = Deno.env.get(actual);
  return (claves ? JSON.parse(claves).default : Deno.env.get(anterior)) ?? '';
}

// mantengo la clave de getapi aqui; nunca la envio a la aplicacion
Deno.serve(async solicitud => {
  if (!Deno.env.get('GETAPI_API_KEY') && solicitud.method !== 'OPTIONS') {
    return Response.json(
      {
        mensaje:
          'La consulta VIN no esta configurada. Puedes registrar manualmente.',
      },
      { status: 503 },
    );
  }
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const administrador = createClient(
    url,
    clave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  return crearManejadorConsultaVin({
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
        perfil.rol !== 'recepcion' ||
        !perfil.activo ||
        perfil.debe_cambiar_password ||
        !perfil.taller_id
      )
        return null;
      return { usuarioId: user.id, tallerId: perfil.taller_id };
    },
    async clienteValido(clienteId, contexto) {
      const { data, error } = await administrador
        .from('clientes')
        .select('id')
        .eq('id', clienteId)
        .eq('taller_id', contexto.tallerId)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
    async buscarVin(vin, contexto) {
      const { data, error } = await administrador
        .from('vehiculos')
        .select('id,cliente_id')
        .eq('vin', vin)
        .eq('taller_id', contexto.tallerId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async reservar(vin, contexto) {
      const { data, error } = await administrador.rpc(
        'reservar_consulta_getapi',
        { vin_consulta: vin, taller_consulta: contexto.tallerId },
      );
      if (error) throw error;
      return data;
    },
    async finalizar(token, resultado, bloqueoSegundos) {
      const { error } = await administrador.rpc('finalizar_consulta_getapi', {
        token_consulta: token,
        resultado_consulta: resultado,
        bloqueo_segundos: bloqueoSegundos,
      });
      if (error) throw error;
    },
    consultar(vin) {
      const apiKey = Deno.env.get('GETAPI_API_KEY');
      if (!apiKey) throw new Error('Falta configurar GetAPI.');
      return fetch(`https://chile.getapi.cl/v1/vehicles/by-vin/${vin}`, {
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      });
    },
  })(solicitud);
});
