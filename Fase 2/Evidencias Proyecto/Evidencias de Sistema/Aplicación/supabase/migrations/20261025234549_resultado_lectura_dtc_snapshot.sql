begin;

-- conservo null en los registros anteriores; una lista vacia no reconstruye una lectura
create function public.resultado_dtc_snapshot_valido(resultado jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  modo text;
  categoria jsonb;
  filas jsonb;
  fila jsonb;
  estados text[] := array[
    'con-codigos','sin-codigos','parcial','sin-datos','no-soportado',
    'respuesta-negativa','invalida','protocolo-desconocido','no-consultado','error'
  ];
begin
  if resultado is null then return true; end if;
  if jsonb_typeof(resultado) <> 'object' or octet_length(resultado::text) > 32768 then return false; end if;
  if (select count(*) from jsonb_object_keys(resultado)) <> 3 then return false; end if;
  foreach modo in array array['03','07','0A'] loop
    categoria := resultado -> modo;
    if categoria is null or jsonb_typeof(categoria) <> 'object'
       or jsonb_typeof(categoria -> 'estado') is distinct from 'string'
       or not ((categoria ->> 'estado') = any(estados))
       or exists (select 1 from jsonb_object_keys(categoria) k where k not in ('estado','ecu')) then
      return false;
    end if;
    filas := coalesce(categoria -> 'ecu','[]'::jsonb);
    if jsonb_typeof(filas) <> 'array' or jsonb_array_length(filas) > 32 then return false; end if;
    for fila in select value from jsonb_array_elements(filas) loop
      if jsonb_typeof(fila) <> 'object'
         or not (fila ? 'identificador')
         or jsonb_typeof(fila -> 'estado') is distinct from 'string'
         or not ((fila ->> 'estado') = any(estados))
         or exists (select 1 from jsonb_object_keys(fila) k where k not in ('estado','identificador')) then
        return false;
      end if;
      if jsonb_typeof(fila -> 'identificador') <> 'null'
         and (jsonb_typeof(fila -> 'identificador') <> 'string'
              or (fila ->> 'identificador') !~ '^[0-9A-F]{2,8}$') then
        return false;
      end if;
    end loop;
    if (select count(*) from jsonb_array_elements(filas)) <>
       (select count(distinct coalesce(f ->> 'identificador','#')) from jsonb_array_elements(filas) f) then return false; end if;
    if (categoria ->> 'estado') = 'sin-codigos'
       and exists (select 1 from jsonb_array_elements(filas) f where (f ->> 'estado') <> 'sin-codigos') then return false; end if;
    if (categoria ->> 'estado') = 'con-codigos' and jsonb_array_length(filas) > 0
       and (exists (select 1 from jsonb_array_elements(filas) f where (f ->> 'estado') not in ('con-codigos','sin-codigos'))
            or not exists (select 1 from jsonb_array_elements(filas) f where (f ->> 'estado') = 'con-codigos')) then return false; end if;
    if (categoria ->> 'estado') not in ('con-codigos','parcial')
       and exists (select 1 from jsonb_array_elements(filas) f where (f ->> 'estado') = 'con-codigos') then return false; end if;
  end loop;
  return true;
exception when others then
  return false;
end;
$$;

revoke all on function public.resultado_dtc_snapshot_valido(jsonb) from public, anon;
grant execute on function public.resultado_dtc_snapshot_valido(jsonb) to authenticated, service_role;

alter table public.snapshots_diagnostico
  add column resultado_dtc jsonb,
  add constraint snapshots_resultado_dtc_valido
    check (public.resultado_dtc_snapshot_valido(resultado_dtc));

-- reemplazo la firma para que postgrest no encuentre dos funciones ambiguas
drop function public.guardar_snapshot_diagnostico(
  uuid, public.tipo_snapshot_diagnostico, public.estado_snapshot_diagnostico,
  public.motivo_snapshot_parcial, jsonb, jsonb
);

create or replace function public.guardar_snapshot_diagnostico(
  caso_objetivo uuid,
  tipo_nuevo public.tipo_snapshot_diagnostico,
  estado_nuevo public.estado_snapshot_diagnostico,
  motivo_parcial_nuevo public.motivo_snapshot_parcial default null,
  valores_nuevos jsonb default '[]'::jsonb,
  codigos_dtc_nuevos jsonb default '[]'::jsonb,
  resultado_dtc_nuevo jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  taller_usuario uuid;
  rol_usuario public.rol_taller;
  estado_caso_actual public.estado_caso;
  recepcion_responsable uuid;
  secuencia_nueva integer;
  snapshot_nuevo uuid;
  modo text;
  categoria jsonb;
  ecu_resultado jsonb;
  tiene_codigos boolean;
begin
  taller_usuario := (select public.taller_actual());
  rol_usuario := (select public.rol_actual());

  if taller_usuario is null or rol_usuario is null then
    raise exception 'La sesion no tiene acceso al taller.';
  end if;

  if valores_nuevos is null or codigos_dtc_nuevos is null
     or jsonb_typeof(valores_nuevos) <> 'array'
     or jsonb_typeof(codigos_dtc_nuevos) <> 'array' then
    raise exception 'Los valores PID y DTC deben enviarse como listas.';
  end if;

  if jsonb_array_length(valores_nuevos) > 256
     or jsonb_array_length(codigos_dtc_nuevos) > 256 then
    raise exception 'El snapshot supera el limite de elementos permitido.';
  end if;

  if estado_nuevo = 'completo' and motivo_parcial_nuevo is not null then
    raise exception 'Un snapshot completo no debe indicar motivo parcial.';
  end if;

  if estado_nuevo = 'parcial' and motivo_parcial_nuevo is null then
    raise exception 'Un snapshot parcial debe indicar su motivo.';
  end if;

  if estado_nuevo = 'completo'
     and jsonb_array_length(valores_nuevos) = 0 then
    raise exception 'Un snapshot completo debe contener al menos un valor PID.';
  end if;

  select caso.estado, caso.recepcion_responsable_id
  into estado_caso_actual, recepcion_responsable
  from public.casos_diagnosticos as caso
  where caso.id = caso_objetivo
    and caso.taller_id = taller_usuario
  for update;

  if not found then
    raise exception 'El caso no existe o pertenece a otro taller.';
  end if;

  if estado_caso_actual = 'cerrado' then
    raise exception 'No se pueden agregar snapshots a un caso cerrado.';
  end if;

  if rol_usuario = 'recepcion' then
    if tipo_nuevo <> 'ingreso'
       or recepcion_responsable <> (select auth.uid())
       or estado_caso_actual not in ('ingresado', 'diagnostico_inicial') then
      raise exception 'Recepcion solo puede guardar el snapshot de ingreso de su caso.';
    end if;
  elsif rol_usuario = 'mecanico' then
    if tipo_nuevo not in ('intermedio', 'cierre')
       or estado_caso_actual not in ('asignado', 'en_revision', 'diagnosticado')
       or not exists (
         select 1
         from public.asignaciones as asignacion
         where asignacion.caso_id = caso_objetivo
           and asignacion.taller_id = taller_usuario
           and asignacion.mecanico_id = (select auth.uid())
           and asignacion.estado = 'activa'
       ) then
      raise exception 'El mecanico no tiene una asignacion activa para este caso.';
    end if;
  else
    raise exception 'El perfil actual no guarda snapshots de diagnostico.';
  end if;

  if tipo_nuevo in ('ingreso', 'cierre')
     and exists (
       select 1
       from public.snapshots_diagnostico as snapshot
       where snapshot.caso_id = caso_objetivo
         and snapshot.tipo = tipo_nuevo
     ) then
    raise exception 'Ya existe un snapshot de este tipo para el caso.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(valores_nuevos) as elemento
    where jsonb_typeof(elemento) <> 'object'
      or not (elemento ? 'pidCodigo')
      or not (elemento ? 'valor')
      or elemento -> 'valor' = 'null'::jsonb
      or upper(trim(elemento ->> 'pidCodigo')) !~ '^01[0-9A-F]{2}$'
  ) then
    raise exception 'Existe un valor PID con formato invalido.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(valores_nuevos) as elemento
    where not exists (
      select 1
      from public.catalogo_pids as pid
      where pid.codigo = upper(trim(elemento ->> 'pidCodigo'))
    )
  ) then
    raise exception 'El snapshot contiene un PID que SmartOBD no interpreta.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(codigos_dtc_nuevos) as elemento
    where jsonb_typeof(elemento) <> 'object'
      or upper(trim(elemento ->> 'codigo')) !~ '^[PCBU][0-3][0-9A-F]{3}$'
      or upper(trim(elemento ->> 'modoObd')) not in ('03', '07', '0A')
      or (
        nullif(upper(trim(elemento ->> 'ecu')), '') is not null
        and upper(trim(elemento ->> 'ecu')) !~ '^[0-9A-F]{2,8}$'
      )
  ) then
    raise exception 'Existe un DTC con formato invalido.';
  end if;

  if not public.resultado_dtc_snapshot_valido(resultado_dtc_nuevo) then
    raise exception 'El resultado de lectura DTC no es valido.';
  end if;
  if resultado_dtc_nuevo is not null then
    foreach modo in array array['03','07','0A'] loop
      categoria := resultado_dtc_nuevo -> modo;
      select exists (
        select 1 from jsonb_array_elements(codigos_dtc_nuevos) c
        where upper(trim(c ->> 'modoObd')) = modo
      ) into tiene_codigos;
      if ((categoria ->> 'estado') = 'con-codigos' and not tiene_codigos)
         or ((categoria ->> 'estado') not in ('con-codigos','parcial') and tiene_codigos) then
        raise exception 'Los codigos DTC no coinciden con el resultado de lectura.';
      end if;
      for ecu_resultado in select value from jsonb_array_elements(coalesce(categoria -> 'ecu','[]'::jsonb)) loop
        select exists (
          select 1 from jsonb_array_elements(codigos_dtc_nuevos) c
          where upper(trim(c ->> 'modoObd')) = modo
            and nullif(upper(trim(c ->> 'ecu')),'') is not distinct from (ecu_resultado ->> 'identificador')
        ) into tiene_codigos;
        if ((ecu_resultado ->> 'estado') = 'con-codigos' and not tiene_codigos)
           or ((ecu_resultado ->> 'estado') not in ('con-codigos','parcial') and tiene_codigos) then
          raise exception 'Los codigos DTC no coinciden con el resultado de la ECU.';
        end if;
      end loop;
    end loop;
  end if;

  select coalesce(max(snapshot.secuencia), 0) + 1
  into secuencia_nueva
  from public.snapshots_diagnostico as snapshot
  where snapshot.caso_id = caso_objetivo;

  insert into public.snapshots_diagnostico (
    taller_id,
    caso_id,
    secuencia,
    tipo,
    estado,
    motivo_parcial,
    realizado_por,
    resultado_dtc
  )
  values (
    taller_usuario,
    caso_objetivo,
    secuencia_nueva,
    tipo_nuevo,
    estado_nuevo,
    motivo_parcial_nuevo,
    (select auth.uid()),
    resultado_dtc_nuevo
  )
  returning id into snapshot_nuevo;

  insert into public.valores_pid_snapshot (
    snapshot_id,
    pid_codigo,
    valor
  )
  select
    snapshot_nuevo,
    upper(trim(elemento ->> 'pidCodigo')),
    elemento -> 'valor'
  from jsonb_array_elements(valores_nuevos) as elemento;

  insert into public.codigos_dtc_snapshot (
    snapshot_id,
    codigo,
    modo_obd,
    ecu
  )
  select
    snapshot_nuevo,
    upper(trim(elemento ->> 'codigo')),
    upper(trim(elemento ->> 'modoObd'))::public.modo_dtc_snapshot,
    nullif(upper(trim(elemento ->> 'ecu')), '')
  from jsonb_array_elements(codigos_dtc_nuevos) as elemento;

  return snapshot_nuevo;
end;
$$;

revoke all on function public.guardar_snapshot_diagnostico(
  uuid,
  public.tipo_snapshot_diagnostico,
  public.estado_snapshot_diagnostico,
  public.motivo_snapshot_parcial,
  jsonb,
  jsonb,
  jsonb
) from public, anon;

grant execute on function public.guardar_snapshot_diagnostico(
  uuid,
  public.tipo_snapshot_diagnostico,
  public.estado_snapshot_diagnostico,
  public.motivo_snapshot_parcial,
  jsonb,
  jsonb,
  jsonb
) to authenticated;

commit;
