begin;

-- conservo la espera del telefono en el mismo turno, sin crear otro historial
alter table smartobd_interno.solicitudes_chatbot
  add column continuacion_herramienta jsonb,
  add column resultado_herramienta jsonb,
  add column ejecucion_lectura_id uuid;
alter table smartobd_interno.solicitudes_chatbot drop constraint solicitudes_chatbot_estado_check;
alter table smartobd_interno.solicitudes_chatbot add constraint solicitudes_chatbot_estado_check
  check (estado in ('reservada','consultando','esperando_lectura','leyendo','continuando','completada','fallida','indeterminada'));
alter table smartobd_interno.solicitudes_chatbot add constraint chatbot_continuacion_acotada
  check (continuacion_herramienta is null or (jsonb_typeof(continuacion_herramienta)='object' and octet_length(continuacion_herramienta::text)<=300000));
alter table smartobd_interno.solicitudes_chatbot add constraint chatbot_resultado_acotado
  check (resultado_herramienta is null or (jsonb_typeof(resultado_herramienta)='object' and octet_length(resultado_herramienta::text)<=2000));
drop index smartobd_interno.chatbot_un_turno_por_caso;
create unique index chatbot_un_turno_por_caso on smartobd_interno.solicitudes_chatbot(caso_id)
  where estado in ('reservada','consultando','esperando_lectura','leyendo','continuando');

create or replace function public.reservar_turno_chatbot(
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
    estado=case when estado in ('consultando','leyendo','continuando') then 'indeterminada' else 'fallida' end,
    codigo_error=case when estado in ('consultando','leyendo','continuando') then 'resultado_indeterminado' else 'preparacion_interrumpida' end,
    finalizado_en=instante,continuacion_herramienta=null
  where caso_id=caso_objetivo and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando') and vence_en<=instante;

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
    if turno.estado='esperando_lectura' then
      return jsonb_build_object('estado',turno.estado,'llamada',turno.continuacion_herramienta -> 'llamada',
        'versionConexion',turno.continuacion_herramienta #> '{disponibilidad,versionConexion}');
    end if;
    return jsonb_build_object('estado',turno.estado,'codigo',turno.codigo_error);
  end if;
  if exists(select 1 from smartobd_interno.solicitudes_chatbot
    where caso_id=caso_objetivo and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando')) then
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

create function public.pausar_lectura_chatbot(solicitud_id uuid,token_turno uuid,continuacion_nueva jsonb)
returns void language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  if jsonb_typeof(continuacion_nueva) is distinct from 'object' or octet_length(continuacion_nueva::text)>300000
     or continuacion_nueva #>> '{llamada,nombre}' is distinct from 'leer_pid_actual'
     or coalesce(continuacion_nueva #>> '{llamada,pid}','') !~ '^01[0-9A-F]{2}$'
     or coalesce(continuacion_nueva #>> '{llamada,id}','') !~ '^[a-zA-Z0-9_-]{1,150}$' then
    raise exception using errcode='22023',message='Continuacion invalida.';
  end if;
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform 1 from public.casos_diagnosticos where id=turno.caso_id for update;
  perform smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  update smartobd_interno.solicitudes_chatbot set estado='esperando_lectura',continuacion_herramienta=continuacion_nueva,
    uso=coalesce(continuacion_nueva -> 'uso','{}'::jsonb),vence_en=clock_timestamp()+interval '180 seconds'
    where id=solicitud_id and token=token_turno and estado='consultando' and vence_en>clock_timestamp();
  if not found then raise exception using errcode='55000',message='La consulta ya termino o vencio.'; end if;
end;
$$;

create function public.operar_lectura_chatbot(solicitud_id uuid,caso_objetivo uuid,autor_objetivo uuid,
  accion text,llamada_id text,ejecucion_objetivo uuid default null,resultado_nuevo jsonb default null)
returns jsonb language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  if accion not in ('consultar','iniciar','continuar') then
    raise exception using errcode='22023',message='Accion no permitida.';
  end if;
  perform 1 from public.casos_diagnosticos where id=caso_objetivo for update;
  perform smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);
  select * into turno from smartobd_interno.solicitudes_chatbot
    where id=solicitud_id and caso_id=caso_objetivo and usuario_id=autor_objetivo for update;
  if not found then raise exception using errcode='42501',message='Lectura no disponible para esta cuenta.'; end if;
  if turno.estado='completada' then
    return jsonb_build_object('estado','completada','mensaje',
      (select to_jsonb(m) from public.mensajes_chatbot m where m.id=turno.mensaje_asistente_id));
  end if;
  if turno.vence_en<=clock_timestamp() and turno.estado in ('esperando_lectura','leyendo','continuando') then
    update smartobd_interno.solicitudes_chatbot set estado='indeterminada',codigo_error='resultado_indeterminado',
      continuacion_herramienta=null,finalizado_en=clock_timestamp() where id=solicitud_id;
    return jsonb_build_object('estado','indeterminada');
  end if;
  if turno.continuacion_herramienta #>> '{llamada,id}' is distinct from llamada_id then
    raise exception using errcode='22023',message='La llamada no corresponde al turno.';
  end if;
  if accion='consultar' then
    return jsonb_build_object('estado',turno.estado,'continuacion',turno.continuacion_herramienta);
  elsif accion='iniciar' then
    if turno.estado<>'esperando_lectura' then return jsonb_build_object('estado','lectura_iniciada'); end if;
    update smartobd_interno.solicitudes_chatbot set estado='leyendo',ejecucion_lectura_id=gen_random_uuid(),
      vence_en=clock_timestamp()+interval '180 seconds' where id=solicitud_id returning * into turno;
    return jsonb_build_object('estado','ejecutar','ejecucionId',turno.ejecucion_lectura_id);
  end if;
  if ejecucion_objetivo is null or turno.ejecucion_lectura_id is distinct from ejecucion_objetivo then
    raise exception using errcode='42501',message='La lectura pertenece a otra ejecucion.';
  end if;
  if jsonb_typeof(resultado_nuevo) is distinct from 'object' or octet_length(resultado_nuevo::text)>2000
    or resultado_nuevo ->> 'llamadaId' is distinct from llamada_id
    or resultado_nuevo ->> 'pid' is distinct from turno.continuacion_herramienta #>> '{llamada,pid}' then
    raise exception using errcode='22023',message='Resultado de lectura invalido.';
  end if;
  if turno.estado='continuando' then
    if turno.resultado_herramienta is distinct from resultado_nuevo then
      raise exception using errcode='22023',message='El resultado ya fue recibido con otros datos.';
    end if;
    return jsonb_build_object('estado','ocupado');
  end if;
  if turno.estado<>'leyendo' then return jsonb_build_object('estado',turno.estado); end if;
  update smartobd_interno.solicitudes_chatbot set estado='continuando',resultado_herramienta=resultado_nuevo,
    vence_en=clock_timestamp()+interval '180 seconds' where id=solicitud_id;
  return jsonb_build_object('estado','nueva','token',turno.token);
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
  if turno.estado not in ('reservada','consultando','esperando_lectura','leyendo','continuando') then
    return null;
  end if;
  if respuesta_nueva is not null then
    if turno.estado not in ('consultando','continuando') then raise exception using errcode='55000',message='El turno no consulto al proveedor.'; end if;
    insert into public.mensajes_chatbot(taller_id,caso_id,tipo_autor,contenido,metadatos)
      values(turno.taller_id,turno.caso_id,'asistente',trim(respuesta_nueva),
        jsonb_build_object('proveedor','anthropic','modelo','claude-haiku-5-5',
          'solicitudId',solicitud_id,'uso',uso_nuevo)
        || case when turno.resultado_herramienta is null then '{}'::jsonb else jsonb_build_object('lecturaActual',turno.resultado_herramienta) end
        || coalesce((select case when m.metadatos ? 'historico' then jsonb_build_object('historico',m.metadatos -> 'historico','versionAnalisisHistorico',1) else '{}'::jsonb end
          from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id),'{}'::jsonb)) returning * into mensaje;
  end if;
  update smartobd_interno.solicitudes_chatbot set
    estado=case when respuesta_nueva is not null then 'completada'
      when indeterminado then 'indeterminada' else 'fallida' end,
    continuacion_herramienta=null,ejecucion_lectura_id=null,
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
        || case when pares.lectura is null then '{}'::jsonb else jsonb_build_object('lecturaActual',pares.lectura) end
        || case when pares.historico is null then '{}'::jsonb else jsonb_build_object('historico',pares.historico) end)
      order by pares.creado_en,pares.id) from (
    select r.id,r.creado_en,u.contenido as usuario,a.contenido as asistente,u.metadatos -> 'historico' as historico,a.metadatos -> 'lecturaActual' as lectura
    from smartobd_interno.solicitudes_chatbot r
    join public.mensajes_chatbot u on u.id=r.mensaje_usuario_id
    join public.mensajes_chatbot a on a.id=r.mensaje_asistente_id
    where r.caso_id=turno.caso_id and r.estado='completada' and r.id<>turno.id
    order by r.creado_en desc,r.id desc limit 10
  ) pares),'[]'::jsonb);
end;
$$;

revoke all on function public.pausar_lectura_chatbot(uuid,uuid,jsonb),
  public.operar_lectura_chatbot(uuid,uuid,uuid,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pausar_lectura_chatbot(uuid,uuid,jsonb),
  public.operar_lectura_chatbot(uuid,uuid,uuid,text,text,uuid,jsonb) to service_role;

commit;
