begin;

-- el resultado puede reunir varias categorias y ecu; conservo el turno existente
alter table smartobd_interno.solicitudes_chatbot drop constraint chatbot_resultado_acotado;
alter table smartobd_interno.solicitudes_chatbot add constraint chatbot_resultado_acotado
  check (resultado_herramienta is null or (jsonb_typeof(resultado_herramienta)='object' and octet_length(resultado_herramienta::text)<=64000));

create or replace function public.pausar_lectura_chatbot(solicitud_id uuid,token_turno uuid,continuacion_nueva jsonb)
returns void language plpgsql set search_path = '' as $$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  if jsonb_typeof(continuacion_nueva) is distinct from 'object' or octet_length(continuacion_nueva::text)>300000
     or coalesce(continuacion_nueva #>> '{llamada,nombre}','') not in ('leer_pid_actual','leer_dtc_actuales')
     or (continuacion_nueva #>> '{llamada,nombre}'='leer_pid_actual' and coalesce(continuacion_nueva #>> '{llamada,pid}','') !~ '^01[0-9A-F]{2}$')
     or (continuacion_nueva #>> '{llamada,nombre}'='leer_dtc_actuales' and continuacion_nueva #>> '{llamada,pid}' is not null)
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

create or replace function public.operar_lectura_chatbot(solicitud_id uuid,caso_objetivo uuid,autor_objetivo uuid,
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
  if jsonb_typeof(resultado_nuevo) is distinct from 'object' or octet_length(resultado_nuevo::text)>64000
    or resultado_nuevo ->> 'llamadaId' is distinct from llamada_id
    or resultado_nuevo ->> 'pid' is distinct from turno.continuacion_herramienta #>> '{llamada,pid}'
    or (turno.continuacion_herramienta #>> '{llamada,nombre}'='leer_dtc_actuales' and resultado_nuevo ->> 'tipo' is distinct from 'dtc')
    or (turno.continuacion_herramienta #>> '{llamada,nombre}'='leer_pid_actual' and resultado_nuevo ->> 'tipo'='dtc') then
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

revoke all on function public.pausar_lectura_chatbot(uuid,uuid,jsonb),
  public.operar_lectura_chatbot(uuid,uuid,uuid,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pausar_lectura_chatbot(uuid,uuid,jsonb),
  public.operar_lectura_chatbot(uuid,uuid,uuid,text,text,uuid,jsonb) to service_role;

commit;
