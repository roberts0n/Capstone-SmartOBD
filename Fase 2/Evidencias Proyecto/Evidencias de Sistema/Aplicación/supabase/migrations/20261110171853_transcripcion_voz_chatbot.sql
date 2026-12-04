begin;

-- cuento intentos, no guardo audios ni el texto que aun no se envio al chat
create table smartobd_interno.cuota_transcripcion (
  usuario_id uuid not null references public.perfiles(id) on delete cascade,
  periodo text not null check (periodo in ('minuto','dia')),
  inicio timestamptz not null,
  solicitudes integer not null check (solicitudes between 1 and 60),
  primary key (usuario_id,periodo,inicio)
);
alter table smartobd_interno.cuota_transcripcion enable row level security;
revoke all on smartobd_interno.cuota_transcripcion from public,anon,authenticated;
grant select,insert,update,delete on smartobd_interno.cuota_transcripcion to service_role;

create function public.reservar_transcripcion_consulta(caso_objetivo uuid,autor_objetivo uuid)
returns void language plpgsql set search_path = '' as $$
declare instante timestamptz; periodo_actual text; inicio_actual timestamptz; limite integer; usadas integer;
begin
  -- serializo los contadores del mismo trabajador entre distintas peticiones
  perform 1 from public.perfiles where id=autor_objetivo for update;
  perform 1 from public.casos_diagnosticos where id=caso_objetivo for share;
  perform smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);
  instante := clock_timestamp();
  delete from smartobd_interno.cuota_transcripcion where usuario_id=autor_objetivo and inicio<instante-interval '2 days';
  foreach periodo_actual in array array['minuto','dia'] loop
    inicio_actual := date_trunc(case when periodo_actual='minuto' then 'minute' else 'day' end,instante,'UTC');
    limite := case when periodo_actual='minuto' then 3 else 60 end;
    select solicitudes into usadas from smartobd_interno.cuota_transcripcion
      where usuario_id=autor_objetivo and periodo=periodo_actual and inicio=inicio_actual;
    if coalesce(usadas,0)>=limite then
      raise exception using errcode='P0001',message='limite_transcripcion';
    end if;
    insert into smartobd_interno.cuota_transcripcion(usuario_id,periodo,inicio,solicitudes)
      values(autor_objetivo,periodo_actual,inicio_actual,1)
      on conflict(usuario_id,periodo,inicio) do update
        set solicitudes=smartobd_interno.cuota_transcripcion.solicitudes+1;
  end loop;
end;
$$;
revoke all on function public.reservar_transcripcion_consulta(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reservar_transcripcion_consulta(uuid,uuid) to service_role;

commit;
