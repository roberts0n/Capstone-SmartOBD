begin;

-- guardo solo la ficha adaptada durante un dia, no la respuesta completa del proveedor
create table smartobd_interno.cache_getapi (
  taller_id uuid not null references public.talleres(id) on delete cascade,
  vin text not null check (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
  token uuid not null unique default gen_random_uuid(),
  resultado jsonb,
  vence_en timestamptz not null,
  primary key (taller_id, vin)
);
create index cache_getapi_vencimiento_idx on smartobd_interno.cache_getapi(vence_en);
create table smartobd_interno.cuota_getapi (
  id boolean primary key default true check (id),
  solicitudes timestamptz[] not null default '{}' check (cardinality(solicitudes) <= 100),
  bloqueado_hasta timestamptz not null default '-infinity'
);
insert into smartobd_interno.cuota_getapi(id) values (true);
alter table smartobd_interno.cache_getapi enable row level security;
alter table smartobd_interno.cuota_getapi enable row level security;
revoke all on smartobd_interno.cache_getapi, smartobd_interno.cuota_getapi from public, anon, authenticated;

create function public.reservar_consulta_getapi(vin_consulta text, taller_consulta uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ahora timestamptz := clock_timestamp();
  control smartobd_interno.cuota_getapi%rowtype;
  consulta smartobd_interno.cache_getapi%rowtype;
  recientes timestamptz[];
  esperar_hasta timestamptz;
begin
  if vin_consulta is null or vin_consulta !~ '^[A-HJ-NPR-Z0-9]{17}$' or taller_consulta is null then
    raise exception 'Consulta VIN no valida.';
  end if;
  -- este bloqueo es corto: reservo un turno y lo libero antes de llamar a internet
  select * into strict control from smartobd_interno.cuota_getapi where id for update;
  delete from smartobd_interno.cache_getapi where vence_en <= ahora;
  select * into consulta from smartobd_interno.cache_getapi
    where taller_id = taller_consulta and vin = vin_consulta;
  if found then
    if consulta.resultado is not null then
      return jsonb_build_object('estado','cache','resultado',consulta.resultado);
    end if;
    return jsonb_build_object('estado','espera','segundos',greatest(1,ceil(extract(epoch from consulta.vence_en - ahora))));
  end if;
  select coalesce(array_agg(fecha order by fecha),'{}'::timestamptz[]) into recientes
    from unnest(control.solicitudes) as fecha where fecha > ahora - interval '24 hours';
  esperar_hasta := greatest(control.bloqueado_hasta,
    coalesce(recientes[cardinality(recientes)] + interval '21 seconds','-infinity'::timestamptz));
  if cardinality(recientes) >= 100 then
    esperar_hasta := greatest(esperar_hasta, recientes[1] + interval '24 hours');
  end if;
  if esperar_hasta > ahora then
    return jsonb_build_object('estado','espera','segundos',greatest(1,ceil(extract(epoch from esperar_hasta - ahora))));
  end if;
  update smartobd_interno.cuota_getapi set solicitudes = array_append(recientes,ahora) where id;
  insert into smartobd_interno.cache_getapi(taller_id,vin,vence_en)
    values(taller_consulta,vin_consulta,ahora + interval '45 seconds') returning * into consulta;
  return jsonb_build_object('estado','reservada','token',consulta.token);
end;
$$;

create function public.finalizar_consulta_getapi(token_consulta uuid, resultado_consulta jsonb, bloqueo_segundos integer default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ahora timestamptz := clock_timestamp();
begin
  if resultado_consulta is null or jsonb_typeof(resultado_consulta) <> 'object'
    or octet_length(resultado_consulta::text) > 5000 then raise exception 'Ficha no valida.'; end if;
  perform 1 from smartobd_interno.cuota_getapi where id for update;
  update smartobd_interno.cache_getapi set resultado = resultado_consulta,
    vence_en = ahora + case when resultado_consulta->>'estado' = 'datos' then interval '24 hours' else interval '10 seconds' end
    where token = token_consulta;
  if bloqueo_segundos > 0 then
    update smartobd_interno.cuota_getapi set bloqueado_hasta = greatest(bloqueado_hasta,
      ahora + make_interval(secs => least(bloqueo_segundos,86400))) where id;
  end if;
end;
$$;
revoke all on function public.reservar_consulta_getapi(text,uuid) from public, anon, authenticated;
revoke all on function public.finalizar_consulta_getapi(uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.reservar_consulta_getapi(text,uuid) to service_role;
grant execute on function public.finalizar_consulta_getapi(uuid,jsonb,integer) to service_role;

commit;
