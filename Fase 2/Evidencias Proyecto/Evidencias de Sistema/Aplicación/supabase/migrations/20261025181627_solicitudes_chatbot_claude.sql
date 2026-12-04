begin;

-- guardo el turno aparte del historial; asi un reintento no vuelve a consultar a claude
create table smartobd_interno.solicitudes_chatbot (
  id uuid primary key,
  token uuid not null default gen_random_uuid(),
  taller_id uuid not null references public.talleres(id) on delete cascade,
  caso_id uuid not null,
  usuario_id uuid not null,
  mensaje_usuario_id uuid not null references public.mensajes_chatbot(id) on delete cascade,
  mensaje_asistente_id uuid references public.mensajes_chatbot(id) on delete set null,
  estado text not null default 'reservada'
    check (estado in ('reservada','consultando','completada','fallida','indeterminada')),
  codigo_error text,
  uso jsonb not null default '{}'::jsonb check (jsonb_typeof(uso) = 'object'),
  creado_en timestamptz not null default clock_timestamp(),
  vence_en timestamptz not null default clock_timestamp() + interval '180 seconds',
  finalizado_en timestamptz,
  foreign key (caso_id,taller_id) references public.casos_diagnosticos(id,taller_id) on delete cascade,
  foreign key (usuario_id,taller_id) references public.perfiles(id,taller_id) on delete restrict
);

create unique index chatbot_un_turno_por_caso
  on smartobd_interno.solicitudes_chatbot(caso_id)
  where estado in ('reservada','consultando');
create index chatbot_cuota_taller_fecha
  on smartobd_interno.solicitudes_chatbot(taller_id,creado_en);
create index chatbot_cuota_usuario_fecha
  on smartobd_interno.solicitudes_chatbot(usuario_id,creado_en);
create index chatbot_mensaje_usuario_idx
  on smartobd_interno.solicitudes_chatbot(mensaje_usuario_id);
create index chatbot_mensaje_asistente_idx
  on smartobd_interno.solicitudes_chatbot(mensaje_asistente_id)
  where mensaje_asistente_id is not null;

alter table smartobd_interno.solicitudes_chatbot enable row level security;
revoke all on smartobd_interno.solicitudes_chatbot from public,anon,authenticated;
grant usage on schema smartobd_interno to service_role;
grant select,insert,update on smartobd_interno.solicitudes_chatbot to service_role;

-- esta comprobacion corre de nuevo dentro de la transaccion, no solo en el celular
create function smartobd_interno.validar_autor_chatbot(caso_objetivo uuid,autor_objetivo uuid)
returns public.perfiles
language plpgsql set search_path = '' as $$
declare
  perfil public.perfiles;
  caso public.casos_diagnosticos;
begin
  select * into perfil from public.perfiles where id=autor_objetivo;
  if not found or not perfil.activo or perfil.debe_cambiar_password
     or perfil.rol not in ('recepcion','mecanico') then
    raise exception using errcode='42501', message='Cuenta no habilitada para el chatbot.';
  end if;
  select * into caso from public.casos_diagnosticos where id=caso_objetivo;
  if not found or caso.taller_id <> perfil.taller_id or not (
    (perfil.rol='recepcion' and caso.recepcion_responsable_id=perfil.id
      and caso.estado in ('ingresado','diagnostico_inicial'))
    or (perfil.rol='mecanico' and caso.estado in ('asignado','en_revision','diagnosticado')
      and exists(select 1 from public.asignaciones a where a.caso_id=caso.id
        and a.taller_id=caso.taller_id and a.mecanico_id=perfil.id and a.estado='activa'))
  ) then
    raise exception using errcode='42501', message='Sin permiso para escribir en este caso.';
  end if;
  return perfil;
end;
$$;
revoke all on function smartobd_interno.validar_autor_chatbot(uuid,uuid) from public,anon,authenticated;
grant execute on function smartobd_interno.validar_autor_chatbot(uuid,uuid) to service_role;

create function public.reservar_turno_chatbot(
  solicitud_id uuid,caso_objetivo uuid,autor_objetivo uuid,contenido_nuevo text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  perfil public.perfiles;
  turno smartobd_interno.solicitudes_chatbot;
  mensaje_id uuid;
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

  update smartobd_interno.solicitudes_chatbot set
    estado=case when estado='consultando' then 'indeterminada' else 'fallida' end,
    codigo_error=case when estado='consultando' then 'resultado_indeterminado' else 'preparacion_interrumpida' end,
    finalizado_en=instante
  where caso_id=caso_objetivo and estado in ('reservada','consultando') and vence_en<=instante;

  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id;
  if found then
    if turno.caso_id<>caso_objetivo or turno.usuario_id<>autor_objetivo
       or (select m.contenido from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id) is distinct from contenido then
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
  insert into public.mensajes_chatbot(taller_id,caso_id,autor_id,tipo_autor,rol_autor,contenido)
    values(perfil.taller_id,caso_objetivo,autor_objetivo,'usuario',perfil.rol,contenido)
    returning id into mensaje_id;
  insert into smartobd_interno.solicitudes_chatbot(id,taller_id,caso_id,usuario_id,mensaje_usuario_id)
    values(solicitud_id,perfil.taller_id,caso_objetivo,autor_objetivo,mensaje_id)
    returning * into turno;
  return jsonb_build_object('estado','nueva','token',turno.token,'mensajeUsuarioId',mensaje_id);
end;
$$;

create function public.iniciar_turno_chatbot(solicitud_id uuid,token_turno uuid)
returns void language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform 1 from public.casos_diagnosticos where id=turno.caso_id for update;
  perform smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  update smartobd_interno.solicitudes_chatbot set estado='consultando'
    where id=solicitud_id and token=token_turno and estado='reservada' and vence_en>clock_timestamp();
  if not found then raise exception using errcode='55000',message='El turno ya fue iniciado o vencio.'; end if;
end;
$$;

create function public.finalizar_turno_chatbot(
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
          'solicitudId',solicitud_id,'uso',uso_nuevo)) returning * into mensaje;
  end if;
  update smartobd_interno.solicitudes_chatbot set
    estado=case when respuesta_nueva is not null then 'completada'
      when indeterminado then 'indeterminada' else 'fallida' end,
    mensaje_asistente_id=mensaje.id,uso=uso_nuevo,codigo_error=codigo_fallo,finalizado_en=clock_timestamp()
    where id=solicitud_id;
  return case when respuesta_nueva is null then null else to_jsonb(mensaje) end;
end;
$$;

create function public.historial_turno_chatbot(solicitud_id uuid,token_turno uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  return coalesce((select jsonb_agg(jsonb_build_object('usuario',pares.usuario,'asistente',pares.asistente)
      order by pares.creado_en,pares.id) from (
    select r.id,r.creado_en,u.contenido as usuario,a.contenido as asistente
    from smartobd_interno.solicitudes_chatbot r
    join public.mensajes_chatbot u on u.id=r.mensaje_usuario_id
    join public.mensajes_chatbot a on a.id=r.mensaje_asistente_id
    where r.caso_id=turno.caso_id and r.estado='completada' and r.id<>turno.id
    order by r.creado_en desc,r.id desc limit 10
  ) pares),'[]'::jsonb);
end;
$$;
revoke all on function public.historial_turno_chatbot(uuid,uuid) from public,anon,authenticated;
grant execute on function public.historial_turno_chatbot(uuid,uuid) to service_role;

revoke all on function public.reservar_turno_chatbot(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.iniciar_turno_chatbot(uuid,uuid) from public,anon,authenticated;
revoke all on function public.finalizar_turno_chatbot(uuid,uuid,text,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.reservar_turno_chatbot(uuid,uuid,uuid,text) to service_role;
grant execute on function public.iniciar_turno_chatbot(uuid,uuid) to service_role;
grant execute on function public.finalizar_turno_chatbot(uuid,uuid,text,jsonb,text,boolean) to service_role;

commit;
