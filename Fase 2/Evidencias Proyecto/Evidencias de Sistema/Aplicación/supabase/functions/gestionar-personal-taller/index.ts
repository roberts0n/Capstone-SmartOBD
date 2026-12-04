import { createClient } from 'npm:@supabase/supabase-js@2.116.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function responder(cuerpo: unknown, status = 200) {
  return Response.json(cuerpo, {
    status,
    headers: { ...CORS, 'Cache-Control': 'no-store' },
  });
}
function clave(actual: string, anterior: string): string {
  const diccionario = Deno.env.get(actual);
  if (diccionario) {
    try {
      const valores = JSON.parse(diccionario);
      return valores.default ?? Object.values(valores)[0] ?? '';
    } catch {
      return '';
    }
  }
  return Deno.env.get(anterior) ?? '';
}

Deno.serve(async solicitud => {
  if (solicitud.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: CORS });
  if (solicitud.method !== 'POST')
    return responder({ error: 'Método no permitido.' }, 405);
  try {
    const autorizacion = solicitud.headers.get('Authorization') ?? '';
    if (!/^Bearer\s+\S+$/i.test(autorizacion))
      return responder({ error: 'Inicia sesión para continuar.' }, 401);
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const publicable = clave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
    if (!url || !publicable)
      return responder({ error: 'El servicio no está disponible.' }, 503);
    const cliente = createClient(url, publicable, {
      global: { headers: { Authorization: autorizacion } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: errorUsuario,
    } = await cliente.auth.getUser();
    if (errorUsuario || !user)
      return responder({ error: 'La sesión ya no es válida.' }, 401);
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
      perfil.rol !== 'administrador'
    )
      return responder(
        {
          error:
            'Solo un administrador habilitado puede gestionar integrantes.',
        },
        403,
      );
    const texto = await solicitud.text();
    if (!texto || texto.length > 131072)
      return responder({ error: 'La solicitud no es válida.' }, 400);
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      return responder({ error: 'La solicitud no es válida.' }, 400);
    }
    if (
      !cuerpo ||
      Array.isArray(cuerpo) ||
      typeof cuerpo !== 'object' ||
      Object.keys(cuerpo).some(
        k => !['usuarioId', 'accion', 'datos'].includes(k),
      ) ||
      typeof cuerpo.usuarioId !== 'string' ||
      !UUID.test(cuerpo.usuarioId) ||
      !['editar', 'desactivar', 'reactivar', 'restablecer_password'].includes(
        String(cuerpo.accion),
      ) ||
      !cuerpo.datos ||
      Array.isArray(cuerpo.datos) ||
      typeof cuerpo.datos !== 'object'
    )
      return responder({ error: 'La solicitud no es válida.' }, 400);
    const usuarioId = cuerpo.usuarioId;
    const accion = cuerpo.accion as string;
    const datos = cuerpo.datos as Record<string, unknown>;
    const { data: destino, error: errorDestino } = await cliente
      .from('perfiles')
      .select('id,rol,activo')
      .eq('id', usuarioId)
      .eq('taller_id', perfil.taller_id)
      .maybeSingle();
    if (errorDestino)
      return responder(
        { error: 'No fue posible consultar al integrante.' },
        503,
      );
    if (!destino || destino.rol === 'administrador' || destino.id === user.id)
      return responder({ error: 'No se puede gestionar esta cuenta.' }, 403);
    const esPassword = accion === 'restablecer_password';
    const temporal = datos.contrasenaTemporal;
    if (
      esPassword &&
      (Object.keys(datos).length !== 1 ||
        typeof temporal !== 'string' ||
        temporal.length < 8 ||
        temporal.length > 128)
    )
      return responder(
        {
          error: 'La contraseña temporal debe tener entre 8 y 128 caracteres.',
        },
        400,
      );
    const secreta = esPassword
      ? clave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
      : '';
    if (esPassword && !secreta)
      return responder(
        { error: 'El servicio de contraseñas no está disponible.' },
        503,
      );
    // la contrasena solo va a auth; no la envio a la funcion de postgres
    const parametros = {
      personal_objetivo: usuarioId,
      accion,
      datos: esPassword ? {} : datos,
    };
    const { error } = await cliente.rpc(
      'gestionar_personal_taller',
      parametros,
    );
    if (error)
      return responder(
        {
          error:
            error.code === 'P0001'
              ? error.message
              : 'No se pudo guardar el cambio. Revisa los permisos y vuelve a cargar.',
        },
        error.code === '42501' ? 403 : 409,
      );
    if (esPassword) {
      const administrador = createClient(url, secreta, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: errorCambio } =
        await administrador.auth.admin.updateUserById(usuarioId, {
          password: temporal as string,
        });
      if (errorCambio)
        return responder(
          {
            error:
              'No se pudo cambiar la contraseña. La cuenta requiere iniciar sesión de nuevo; reintenta el restablecimiento.',
          },
          503,
        );
      // vuelvo a cerrar las sesiones que pudieron abrirse mientras cambiaba la clave
      const { error: errorConfirmar } = await cliente.rpc(
        'gestionar_personal_taller',
        parametros,
      );
      if (errorConfirmar)
        return responder(
          {
            error:
              'La contraseña cambió, pero falta confirmar el acceso. Reintenta el restablecimiento.',
          },
          503,
        );
    }
    return responder({
      mensaje: esPassword
        ? 'Contraseña temporal establecida. Debe iniciar sesión de nuevo y cambiarla.'
        : accion === 'desactivar'
        ? 'Cuenta desactivada y casos pendientes reasignados.'
        : accion === 'reactivar'
        ? 'Cuenta reactivada. Debe iniciar sesión de nuevo.'
        : 'Datos del integrante actualizados.',
    });
  } catch {
    return responder(
      {
        error:
          'No fue posible completar la operación. Vuelve a cargar antes de reintentar.',
      },
      503,
    );
  }
});
