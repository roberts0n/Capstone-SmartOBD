begin;

alter table public.vehiculos add column campos_getapi text[] not null default '{}'
  check (campos_getapi <@ array['vin','patente','marca','modelo','anio','combustible']::text[]
    and array_position(campos_getapi,null) is null
    and (cardinality(campos_getapi) = 0 or 'vin' = any(campos_getapi)));

create function smartobd_interno.proteger_campos_getapi()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ficha jsonb;
  campo text;
  protegidos text[] := array['vin'];
begin
  if tg_op = 'UPDATE' then
    if new.campos_getapi is distinct from old.campos_getapi then
      raise exception 'No se puede cambiar el origen de los datos del vehiculo.';
    end if;
    foreach campo in array old.campos_getapi loop
      if to_jsonb(new)->campo is distinct from to_jsonb(old)->campo then
        raise exception 'El campo % fue obtenido de GetAPI y no se puede modificar.', campo;
      end if;
    end loop;
    return new;
  end if;

  -- verifico la ficha del servidor, no una lista de campos elegida por el celular
  if new.vin is not null and auth.uid() is not null
    and new.taller_id = public.taller_actual() and public.rol_actual() = 'recepcion' then
    select cache.resultado->'ficha' into ficha from smartobd_interno.cache_getapi as cache
      where cache.taller_id = new.taller_id and cache.vin = new.vin
        and cache.vence_en > clock_timestamp() and cache.resultado->>'estado' = 'datos';
  end if;
  if ficha is null then
    if cardinality(new.campos_getapi) > 0 then
      raise exception 'La ficha GetAPI vencio o no esta disponible. Vuelve a consultarla antes de guardar.';
    end if;
    return new;
  end if;
  if ficha->>'vin' is distinct from new.vin then raise exception 'La ficha no corresponde al VIN.'; end if;
  if ficha->>'combustibleNoCubierto' = 'true' then
    raise exception 'El combustible de este vehiculo no esta cubierto por la aplicacion.';
  end if;
  foreach campo in array array['patente','marca','modelo','anio','combustible'] loop
    if ficha ? campo and ficha->campo <> 'null'::jsonb then
      if to_jsonb(new)->campo is distinct from ficha->campo then
        raise exception 'El campo % no coincide con la ficha GetAPI. No modifiques los datos recibidos.', campo;
      end if;
      protegidos := array_append(protegidos,campo);
    end if;
  end loop;
  new.campos_getapi := protegidos;
  return new;
end;
$$;
revoke all on function smartobd_interno.proteger_campos_getapi() from public, anon, authenticated;
create trigger vehiculos_proteger_getapi before insert or update on public.vehiculos
  for each row execute function smartobd_interno.proteger_campos_getapi();

commit;
