begin;

-- conservo la fecha desde la que se exige un nuevo inicio de sesion
alter table public.perfiles add column sesion_valida_desde timestamptz;

create function public.sesion_taller_vigente()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles p where p.id = (select auth.uid())
      and (p.sesion_valida_desde is null or exists (
        select 1 from auth.sessions s where s.user_id = p.id
          and s.id = ((select auth.jwt())->>'session_id')::uuid
          and s.created_at >= p.sesion_valida_desde
          and (s.not_after is null or s.not_after > now())
      ))
  );
$$;
revoke all on function public.sesion_taller_vigente() from public, anon;
grant execute on function public.sesion_taller_vigente() to authenticated;

create or replace function public.taller_actual()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.taller_id from public.perfiles p where p.id = (select auth.uid())
    and p.activo and not p.debe_cambiar_password and public.sesion_taller_vigente() limit 1;
$$;
create or replace function public.rol_actual()
returns public.rol_taller language sql stable security definer set search_path = '' as $$
  select p.rol from public.perfiles p where p.id = (select auth.uid())
    and p.activo and not p.debe_cambiar_password and public.sesion_taller_vigente() limit 1;
$$;
alter policy perfiles_leer_propio on public.perfiles
  using (id = (select auth.uid()) and (select public.sesion_taller_vigente()));

create function public.gestionar_personal_taller(
  personal_objetivo uuid, accion text, datos jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  taller_usuario uuid := (select public.taller_actual());
  integrante public.perfiles;
  nombre_nuevo text;
  rol_nuevo public.rol_taller;
  especialidad_nueva text;
  cambios jsonb;
  cambio record;
  cantidad integer;
begin
  if taller_usuario is null or (select public.rol_actual()) is distinct from 'administrador'::public.rol_taller then
    raise exception 'Solo un administrador habilitado puede gestionar integrantes.' using errcode = '42501';
  end if;
  if accion is null or accion not in ('editar','desactivar','reactivar','restablecer_password')
    or datos is null or jsonb_typeof(datos) <> 'object' then
    raise exception 'La operacion de personal no es valida.';
  end if;
  -- uso el mismo orden que el chat: taller, casos y asignaciones
  perform 1 from public.talleres where id = taller_usuario for update;
  select * into integrante from public.perfiles
    where id = personal_objetivo and taller_id = taller_usuario for no key update;
  if not found or integrante.rol = 'administrador' or integrante.id = (select auth.uid()) then
    raise exception 'No se puede gestionar esta cuenta.' using errcode = '42501';
  end if;

  if accion = 'editar' then
    if datos - array['nombre','rol','especialidad'] <> '{}'::jsonb
      or jsonb_typeof(datos->'nombre') is distinct from 'string'
      or jsonb_typeof(datos->'rol') is distinct from 'string'
      or datos->>'rol' not in ('recepcion','mecanico') then
      raise exception 'Los datos del integrante no son validos.';
    end if;
    nombre_nuevo := btrim(datos->>'nombre');
    rol_nuevo := (datos->>'rol')::public.rol_taller;
    if char_length(nombre_nuevo) not between 2 and 120
      or (datos ? 'especialidad' and jsonb_typeof(datos->'especialidad') not in ('string','null')) then
      raise exception 'Revisa el nombre y la especialidad del integrante.';
    end if;
    especialidad_nueva := case when rol_nuevo = 'mecanico' then nullif(btrim(datos->>'especialidad'),'') else null end;
    if char_length(coalesce(especialidad_nueva,'')) > 120 then raise exception 'La especialidad supera los 120 caracteres.'; end if;
    if rol_nuevo <> integrante.rol and (
      exists(select 1 from public.casos_diagnosticos c where c.recepcion_responsable_id = integrante.id and c.estado <> 'cerrado')
      or exists(select 1 from public.asignaciones a join public.casos_diagnosticos c on c.id=a.caso_id
        where a.mecanico_id=integrante.id and a.estado='activa' and c.estado <> 'cerrado')
    ) then raise exception 'Resuelve los casos pendientes antes de cambiar el rol.'; end if;
    update public.perfiles set nombre=nombre_nuevo,rol=rol_nuevo,especialidad=especialidad_nueva,
      sesion_valida_desde=case when rol_nuevo <> integrante.rol then clock_timestamp() else sesion_valida_desde end
      where id=integrante.id;
    return;
  end if;

  if accion in ('reactivar','restablecer_password') then
    if datos <> '{}'::jsonb then raise exception 'La operacion no admite datos adicionales.'; end if;
    if accion = 'reactivar' then
      if integrante.activo then return; end if;
      update public.perfiles set activo=true,sesion_valida_desde=clock_timestamp() where id=integrante.id;
    else
      if not integrante.activo then raise exception 'Reactiva la cuenta antes de restablecer la contrasena.'; end if;
      update public.perfiles set debe_cambiar_password=true,sesion_valida_desde=clock_timestamp() where id=integrante.id;
    end if;
    return;
  end if;

  if datos - 'reasignaciones' <> '{}'::jsonb then raise exception 'Los datos de reasignacion no son validos.'; end if;
  cambios := coalesce(datos->'reasignaciones','[]'::jsonb);
  if jsonb_typeof(cambios) <> 'array' then raise exception 'Indica los sustitutos de cada caso.'; end if;
  if jsonb_array_length(cambios) > 500 then raise exception 'Demasiados casos en una sola operacion.'; end if;
  if not integrante.activo then return; end if;
  if exists (select 1 from smartobd_interno.solicitudes_chatbot
    where usuario_id=integrante.id and vence_en>clock_timestamp()
      and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando')) then
    raise exception 'Hay una consulta del asistente en curso. Espera antes de desactivar.';
  end if;
  if integrante.rol = 'recepcion' then
    if exists(select 1 from public.casos_diagnosticos where recepcion_responsable_id=integrante.id and estado <> 'cerrado') then
      raise exception 'Recepcion conserva casos abiertos a su cargo. Resuelvelos antes de desactivar.';
    end if;
    if jsonb_array_length(cambios) <> 0 then raise exception 'Recepcion no admite reasignaciones de mecanicos.'; end if;
  else
    perform 1 from public.casos_diagnosticos c
      where c.taller_id=taller_usuario and c.estado <> 'cerrado'
        and exists(select 1 from public.asignaciones a where a.caso_id=c.id and a.mecanico_id=integrante.id and a.estado='activa')
      order by c.id for update;
    if exists(select 1 from jsonb_array_elements(cambios) v where jsonb_typeof(v) <> 'object'
      or v - array['casoId','mecanicoId'] <> '{}'::jsonb
      or jsonb_typeof(v->'casoId') is distinct from 'string' or jsonb_typeof(v->'mecanicoId') is distinct from 'string'
      or v->>'casoId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or v->>'mecanicoId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') then
      raise exception 'Indica un mecanico valido para cada caso.';
    end if;
    select count(*) into cantidad from public.asignaciones a join public.casos_diagnosticos c on c.id=a.caso_id
      where a.mecanico_id=integrante.id and a.estado='activa' and c.estado in ('asignado','en_revision');
    if cantidad <> jsonb_array_length(cambios)
      or (select count(distinct v->>'casoId') from jsonb_array_elements(cambios) v) <> cantidad
      or exists(select 1 from jsonb_array_elements(cambios) v where not exists(
        select 1 from public.asignaciones a join public.casos_diagnosticos c on c.id=a.caso_id
          where a.caso_id=(v->>'casoId')::uuid and a.mecanico_id=integrante.id and a.estado='activa'
            and c.taller_id=taller_usuario and c.estado in ('asignado','en_revision')
      )) then raise exception 'Los casos del integrante cambiaron. Vuelve a cargar antes de confirmar.'; end if;
    perform 1 from public.perfiles p where p.id in (
      select (v->>'mecanicoId')::uuid from jsonb_array_elements(cambios) v
    ) order by p.id for share;
    if exists(select 1 from jsonb_array_elements(cambios) v where not exists(
      select 1 from public.perfiles p where p.id=(v->>'mecanicoId')::uuid and p.taller_id=taller_usuario
        and p.rol='mecanico' and p.activo and p.id <> integrante.id
    )) then raise exception 'Selecciona otros mecanicos activos del taller.'; end if;
    for cambio in select (v->>'casoId')::uuid as caso_id,(v->>'mecanicoId')::uuid as mecanico_id
      from jsonb_array_elements(cambios) v order by v->>'casoId' loop
      update public.asignaciones set estado='cancelada'
        where caso_id=cambio.caso_id and mecanico_id=integrante.id and estado='activa';
      insert into public.asignaciones(taller_id,caso_id,mecanico_id,asignado_por,nota)
        values(taller_usuario,cambio.caso_id,cambio.mecanico_id,(select auth.uid()),'Reasignado por desactivacion de la cuenta anterior.');
    end loop;
  end if;
  update public.perfiles set activo=false,sesion_valida_desde=clock_timestamp() where id=integrante.id;
end;
$$;
revoke all on function public.gestionar_personal_taller(uuid,text,jsonb) from public, anon;
grant execute on function public.gestionar_personal_taller(uuid,text,jsonb) to authenticated;

-- impido que un alta concurrente deje un caso a cargo de recepcion inactiva
create function smartobd_interno.validar_recepcion_caso()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.perfiles where id=new.recepcion_responsable_id and taller_id=new.taller_id
    and activo and rol in ('recepcion','administrador') for share;
  if not found then raise exception 'La recepcion responsable ya no esta habilitada.'; end if;
  return new;
end;
$$;
revoke all on function smartobd_interno.validar_recepcion_caso() from public, anon, authenticated;
create trigger casos_validar_recepcion before insert on public.casos_diagnosticos
  for each row execute function smartobd_interno.validar_recepcion_caso();

create or replace function public.asignar_mecanico_caso(
  caso_objetivo uuid,mecanico_objetivo uuid,prioridad_nueva public.prioridad_caso default 'normal',nota_nueva text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare taller_usuario uuid := (select public.taller_actual()); asignacion_id uuid;
begin
  if taller_usuario is null or (select public.rol_actual()) is distinct from 'recepcion'::public.rol_taller then
    raise exception 'Solo recepcion puede asignar un mecanico.';
  end if;
  if char_length(coalesce(trim(nota_nueva),''))>1000 then raise exception 'La nota de asignacion supera el limite permitido.'; end if;
  perform 1 from public.talleres where id=taller_usuario for update;
  perform 1 from public.casos_diagnosticos where id=caso_objetivo and taller_id=taller_usuario
    and recepcion_responsable_id=(select auth.uid()) and estado in ('ingresado','diagnostico_inicial') for update;
  if not found then raise exception 'El caso no existe, no pertenece a recepcion o ya fue entregado.'; end if;
  perform 1 from public.perfiles where id=mecanico_objetivo and taller_id=taller_usuario and rol='mecanico' and activo for share;
  if not found then raise exception 'El mecanico no existe, esta inactivo o pertenece a otro taller.'; end if;
  if exists(select 1 from public.asignaciones where caso_id=caso_objetivo and estado='activa') then
    raise exception 'El caso ya tiene una asignacion activa.';
  end if;
  insert into public.asignaciones(taller_id,caso_id,mecanico_id,asignado_por,nota)
    values(taller_usuario,caso_objetivo,mecanico_objetivo,(select auth.uid()),nullif(trim(nota_nueva),'')) returning id into asignacion_id;
  update public.casos_diagnosticos set prioridad=coalesce(prioridad_nueva,'normal'),estado='asignado'
    where id=caso_objetivo and taller_id=taller_usuario;
  return asignacion_id;
end;
$$;

commit;
