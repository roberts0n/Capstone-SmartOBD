begin;

-- la referencia queda junto al mensaje; las muestras siguen en su registro original
drop function public.reservar_turno_chatbot(uuid,uuid,uuid,text);

create function public.reservar_turno_chatbot(
  solicitud_id uuid,caso_objetivo uuid,autor_objetivo uuid,contenido_nuevo text,
  registro_mediciones_objetivo uuid default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  perfil public.perfiles;
  turno smartobd_interno.solicitudes_chatbot;
  mensaje_id uuid;
  referencia jsonb;
  contenido text := trim(contenido_nuevo);
  instante timestamptz := clock_timestamp();
begin
  if solicitud_id is null or caso_objetivo is null or autor_objetivo is null
     or contenido is null or char_length(contenido) not between 1 and 4000 then
    raise exception using errcode='22023', message='Solicitud de chatbot invalida.';
  end if;
  perfil := smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);
  -- el bloqueo dura solo esta reserva, nunca la espera de la api
  perform 1 from public.talleres where id=perfil.taller_id for update;
  perform 1 from public.casos_diagnosticos where id=caso_objetivo for update;
  perfil := smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);

  if registro_mediciones_objetivo is not null then
    if perfil.rol <> 'mecanico' then
      raise exception using errcode='42501',message='Solo el mecanico analiza historicos.';
    end if;
    select jsonb_build_object('id',r.id,'titulo',r.titulo,'inicio',r.inicio,'duracionRealMs',r.duracion_real_ms)
      into referencia from public.registros_mediciones r
      where r.id=registro_mediciones_objetivo and r.caso_id=caso_objetivo and r.taller_id=perfil.taller_id;
    if not found then
      raise exception using errcode='42501',message='Historico no disponible para este caso.';
    end if;
  end if;

  update smartobd_interno.solicitudes_chatbot set
    estado=case when estado='consultando' then 'indeterminada' else 'fallida' end,
    codigo_error=case when estado='consultando' then 'resultado_indeterminado' else 'preparacion_interrumpida' end,
    finalizado_en=instante
  where caso_id=caso_objetivo and estado in ('reservada','consultando') and vence_en<=instante;

  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id;
  if found then
    if turno.caso_id<>caso_objetivo or turno.usuario_id<>autor_objetivo
       or (select m.contenido from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id) is distinct from contenido
       or (select m.metadatos #>> '{historico,id}' from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id)
          is distinct from registro_mediciones_objetivo::text then
      return jsonb_build_object('estado','conflicto');
    end if;
    if turno.estado='completada' then
      return jsonb_build_object('estado','recuperada','mensaje',
        (select to_jsonb(m) from public.mensajes_chatbot m where m.id=turno.mensaje_asistente_id));
    end if;
    return jsonb_build_object('estado',turno.estado,'codigo',turno.codigo_error);
  end if;
  if exists(select 1 from smartobd_interno.solicitudes_chatbot
    where caso_id=caso_objetivo and estado in ('reservada','consultando')) then
    return jsonb_build_object('estado','ocupado');
  end if;
  if (select count(*) from smartobd_interno.solicitudes_chatbot
       where usuario_id=autor_objetivo and creado_en>instante-interval '1 minute')>=6
     or (select count(*) from smartobd_interno.solicitudes_chatbot
       where taller_id=perfil.taller_id and creado_en>instante-interval '24 hours')>=200 then
    return jsonb_build_object('estado','limite');
  end if;
  insert into public.mensajes_chatbot(taller_id,caso_id,autor_id,tipo_autor,rol_autor,contenido,metadatos)
    values(perfil.taller_id,caso_objetivo,autor_objetivo,'usuario',perfil.rol,contenido,
      case when referencia is null then '{}'::jsonb else jsonb_build_object('historico',referencia) end)
    returning id into mensaje_id;
  insert into smartobd_interno.solicitudes_chatbot(id,taller_id,caso_id,usuario_id,mensaje_usuario_id)
    values(solicitud_id,perfil.taller_id,caso_objetivo,autor_objetivo,mensaje_id)
    returning * into turno;
  return jsonb_build_object('estado','nueva','token',turno.token,'mensajeUsuarioId',mensaje_id);
end;
$$;

revoke all on function public.reservar_turno_chatbot(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.reservar_turno_chatbot(uuid,uuid,uuid,text,uuid) to service_role;

create or replace function public.iniciar_turno_chatbot(solicitud_id uuid,token_turno uuid)
returns void language plpgsql set search_path = '' as $$
declare
  turno smartobd_interno.solicitudes_chatbot;
  registro_id uuid;
  perfil public.perfiles;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform 1 from public.casos_diagnosticos where id=turno.caso_id for update;
  perfil := smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  select (m.metadatos #>> '{historico,id}')::uuid into registro_id
    from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id;
  if registro_id is not null and (perfil.rol <> 'mecanico' or not exists (
    select 1 from public.registros_mediciones r where r.id=registro_id
      and r.caso_id=turno.caso_id and r.taller_id=turno.taller_id
  )) then
    raise exception using errcode='42501',message='Historico no disponible antes de consultar.';
  end if;
  update smartobd_interno.solicitudes_chatbot set estado='consultando'
    where id=solicitud_id and token=token_turno and estado='reservada' and vence_en>clock_timestamp();
  if not found then raise exception using errcode='55000',message='El turno ya fue iniciado o vencio.'; end if;
end;
$$;

create or replace function public.finalizar_turno_chatbot(
  solicitud_id uuid,token_turno uuid,respuesta_nueva text default null,
  uso_nuevo jsonb default '{}'::jsonb,codigo_fallo text default null,
  indeterminado boolean default false
) returns jsonb language plpgsql set search_path = '' as $$
declare
  turno smartobd_interno.solicitudes_chatbot;
  mensaje public.mensajes_chatbot;
begin
  if jsonb_typeof(uso_nuevo) is distinct from 'object' or octet_length(uso_nuevo::text)>2000
    or (respuesta_nueva is not null and char_length(trim(respuesta_nueva)) not between 1 and 12000)
    or (respuesta_nueva is null and (codigo_fallo is null or char_length(codigo_fallo)>80)) then
    raise exception using errcode='22023',message='Resultado de chatbot invalido.';
  end if;
  select * into turno from smartobd_interno.solicitudes_chatbot
    where id=solicitud_id and token=token_turno for update;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  if turno.estado='completada' then
    return (select to_jsonb(m) from public.mensajes_chatbot m where m.id=turno.mensaje_asistente_id);
  end if;
  if turno.estado not in ('reservada','consultando') then
    return null;
  end if;
  if respuesta_nueva is not null then
    if turno.estado<>'consultando' then raise exception using errcode='55000',message='El turno no consulto al proveedor.'; end if;
    insert into public.mensajes_chatbot(taller_id,caso_id,tipo_autor,contenido,metadatos)
      values(turno.taller_id,turno.caso_id,'asistente',trim(respuesta_nueva),
        jsonb_build_object('proveedor','anthropic','modelo','claude-haiku-5-5',
          'solicitudId',solicitud_id,'uso',uso_nuevo)
        || coalesce((select case when m.metadatos ? 'historico' then jsonb_build_object('historico',m.metadatos -> 'historico','versionAnalisisHistorico',1) else '{}'::jsonb end
          from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id),'{}'::jsonb)) returning * into mensaje;
  end if;
  update smartobd_interno.solicitudes_chatbot set
    estado=case when respuesta_nueva is not null then 'completada'
      when indeterminado then 'indeterminada' else 'fallida' end,
    mensaje_asistente_id=mensaje.id,uso=uso_nuevo,codigo_error=codigo_fallo,finalizado_en=clock_timestamp()
    where id=solicitud_id;
  return case when respuesta_nueva is null then null else to_jsonb(mensaje) end;
end;
$$;

create or replace function public.historial_turno_chatbot(solicitud_id uuid,token_turno uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  return coalesce((select jsonb_agg((jsonb_build_object('usuario',pares.usuario,'asistente',pares.asistente)
        || case when pares.historico is null then '{}'::jsonb else jsonb_build_object('historico',pares.historico) end)
      order by pares.creado_en,pares.id) from (
    select r.id,r.creado_en,u.contenido as usuario,a.contenido as asistente,u.metadatos -> 'historico' as historico
    from smartobd_interno.solicitudes_chatbot r
    join public.mensajes_chatbot u on u.id=r.mensaje_usuario_id
    join public.mensajes_chatbot a on a.id=r.mensaje_asistente_id
    where r.caso_id=turno.caso_id and r.estado='completada' and r.id<>turno.id
    order by r.creado_en desc,r.id desc limit 10
  ) pares),'[]'::jsonb);
end;
$$;

revoke all on function public.iniciar_turno_chatbot(uuid,uuid), public.finalizar_turno_chatbot(uuid,uuid,text,jsonb,text,boolean), public.historial_turno_chatbot(uuid,uuid) from public,anon,authenticated;
grant execute on function public.iniciar_turno_chatbot(uuid,uuid), public.finalizar_turno_chatbot(uuid,uuid,text,jsonb,text,boolean), public.historial_turno_chatbot(uuid,uuid) to service_role;

commit;
