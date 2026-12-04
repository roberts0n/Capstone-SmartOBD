begin;

-- dejo las transiciones en funciones para que no se salten desde un update directo
revoke update on public.casos_diagnosticos from authenticated;
alter policy casos_crear_recepcion on public.casos_diagnosticos
with check (
  taller_id = (select public.taller_actual())
  and recepcion_responsable_id = (select auth.uid())
  and (select public.rol_actual()) in ('administrador', 'recepcion')
  and estado = 'ingresado' and conclusion_tecnica is null and cerrado_en is null
);

create or replace function public.actualizar_diagnostico_mecanico(
  caso_objetivo uuid, estado_nuevo public.estado_caso, conclusion_nueva text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  taller_usuario uuid := (select public.taller_actual());
  usuario uuid := (select auth.uid());
  actual public.casos_diagnosticos;
  conclusion text := nullif(btrim(conclusion_nueva), '');
begin
  if usuario is null or taller_usuario is null
    or (select public.rol_actual()) is distinct from 'mecanico'::public.rol_taller then
    raise exception 'Solo un mecanico habilitado puede usar esta operacion.';
  end if;
  if estado_nuevo is null or estado_nuevo not in ('en_revision', 'diagnosticado') then
    raise exception 'La transicion solicitada no esta permitida.';
  end if;
  if estado_nuevo = 'diagnosticado' and
    (conclusion is null or conclusion !~ '[^[:space:]]' or char_length(conclusion) not between 3 and 4000) then
    raise exception 'Escribe una conclusion tecnica de entre 3 y 4000 caracteres.';
  end if;

  -- bloqueo el caso antes de su asignacion, igual que al entregarlo desde recepcion
  select * into actual from public.casos_diagnosticos
    where id = caso_objetivo and taller_id = taller_usuario for update;
  if not found then raise exception 'El caso no esta asignado al mecanico actual.'; end if;
  if actual.estado = 'cerrado' then raise exception 'El caso esta cerrado.'; end if;
  perform 1 from public.asignaciones
    where caso_id = caso_objetivo and taller_id = taller_usuario
      and mecanico_id = usuario and estado = 'activa' for update;
  if not found then raise exception 'El caso no esta asignado al mecanico actual.'; end if;

  if estado_nuevo = 'en_revision' then
    if actual.estado not in ('asignado', 'en_revision') then
      raise exception 'La transicion a revision no esta permitida desde este estado.';
    end if;
    if actual.estado = 'en_revision' then return; end if;
    update public.casos_diagnosticos set estado = 'en_revision' where id = caso_objetivo;
  else
    -- el mismo envio se puede confirmar otra vez, pero no reemplazo una conclusion final
    if actual.estado = 'diagnosticado' and actual.conclusion_tecnica = conclusion then return; end if;
    if actual.estado <> 'en_revision' then
      raise exception 'La transicion a diagnosticado no esta permitida desde este estado.';
    end if;
    update public.casos_diagnosticos set estado = 'diagnosticado', conclusion_tecnica = conclusion
      where id = caso_objetivo;
  end if;
end;
$$;
revoke all on function public.actualizar_diagnostico_mecanico(uuid, public.estado_caso, text) from public, anon;
grant execute on function public.actualizar_diagnostico_mecanico(uuid, public.estado_caso, text) to authenticated;

create function public.cerrar_caso_diagnostico(caso_objetivo uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  taller_usuario uuid := (select public.taller_actual());
  usuario uuid := (select auth.uid());
  actual public.casos_diagnosticos;
begin
  if usuario is null or taller_usuario is null
    or (select public.rol_actual()) is distinct from 'recepcion'::public.rol_taller then
    raise exception 'Solo recepcion puede cerrar el caso.';
  end if;
  select * into actual from public.casos_diagnosticos
    where id = caso_objetivo and taller_id = taller_usuario for update;
  if not found or actual.recepcion_responsable_id is distinct from usuario then
    raise exception 'El caso no pertenece a esta recepcion.';
  end if;
  if actual.estado = 'cerrado' then return; end if;
  if actual.estado <> 'diagnosticado' or nullif(btrim(actual.conclusion_tecnica), '') is null then
    raise exception 'El mecanico debe finalizar el diagnostico antes del cierre.';
  end if;
  if exists (select 1 from smartobd_interno.solicitudes_chatbot
    where caso_id = caso_objetivo and vence_en > clock_timestamp()
      and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando')) then
    raise exception 'Hay una consulta del asistente en curso. Espera antes de cerrar.';
  end if;
  perform 1 from public.asignaciones where caso_id = caso_objetivo
    and taller_id = taller_usuario and estado = 'activa' for update;
  if not found then raise exception 'El caso no tiene una asignacion activa.'; end if;
  update public.asignaciones set estado = 'finalizada'
    where caso_id = caso_objetivo and taller_id = taller_usuario and estado = 'activa';
  update public.casos_diagnosticos set estado = 'cerrado' where id = caso_objetivo;
end;
$$;
revoke all on function public.cerrar_caso_diagnostico(uuid) from public, anon;
grant execute on function public.cerrar_caso_diagnostico(uuid) to authenticated;

create function smartobd_interno.proteger_caso_cerrado()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado = 'cerrado' then raise exception 'El caso esta cerrado y solo admite consulta.'; end if;
  return new;
end;
$$;
revoke all on function smartobd_interno.proteger_caso_cerrado() from public, anon, authenticated;
create trigger casos_proteger_cerrado before update on public.casos_diagnosticos
  for each row execute function smartobd_interno.proteger_caso_cerrado();

-- compruebo tambien los inserts del servidor por si una respuesta del chat llega tarde
create function smartobd_interno.proteger_evidencia_caso_cerrado()
returns trigger language plpgsql security definer set search_path = '' as $$
declare estado_actual public.estado_caso;
begin
  select estado into estado_actual from public.casos_diagnosticos
    where id = new.caso_id for share;
  if estado_actual = 'cerrado' then
    raise exception 'El caso esta cerrado y no admite nueva evidencia.';
  end if;
  return new;
end;
$$;
revoke all on function smartobd_interno.proteger_evidencia_caso_cerrado() from public, anon, authenticated;
create trigger mensajes_proteger_cerrado before insert or update on public.mensajes_chatbot
  for each row execute function smartobd_interno.proteger_evidencia_caso_cerrado();
create trigger mediciones_proteger_cerrado before insert or update on public.registros_mediciones
  for each row execute function smartobd_interno.proteger_evidencia_caso_cerrado();
create trigger snapshots_proteger_cerrado before insert or update on public.snapshots_diagnostico
  for each row execute function smartobd_interno.proteger_evidencia_caso_cerrado();
create trigger asignaciones_proteger_cerrado before insert or update on public.asignaciones
  for each row execute function smartobd_interno.proteger_evidencia_caso_cerrado();

-- una asignacion finalizada conserva el acceso al historial de su caso cerrado
create or replace function public.puede_consultar_caso_diagnostico(caso_objetivo uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.casos_diagnosticos caso
    where caso.id = caso_objetivo and caso.taller_id = (select public.taller_actual())
      and ((select public.rol_actual()) = 'recepcion'
        or ((select public.rol_actual()) = 'mecanico' and exists (
          select 1 from public.asignaciones asignacion
          where asignacion.caso_id = caso.id and asignacion.taller_id = caso.taller_id
            and asignacion.mecanico_id = (select auth.uid())
            and (asignacion.estado = 'activa'
              or (caso.estado = 'cerrado' and asignacion.estado = 'finalizada')))))
  );
$$;
revoke all on function public.puede_consultar_caso_diagnostico(uuid) from public, anon;
grant execute on function public.puede_consultar_caso_diagnostico(uuid) to authenticated;
alter policy casos_leer_segun_rol on public.casos_diagnosticos using (
  taller_id = (select public.taller_actual()) and (
    (select public.rol_actual()) = 'administrador'
    or (select public.puede_consultar_caso_diagnostico(id)))
);
alter policy mensajes_chatbot_leer_segun_caso on public.mensajes_chatbot using (
  taller_id = (select public.taller_actual())
  and (select public.puede_consultar_caso_diagnostico(caso_id))
);
alter policy registros_mediciones_leer_mecanico on public.registros_mediciones using (
  taller_id = (select public.taller_actual())
  and (select public.rol_actual()) = 'mecanico'
  and (select public.puede_consultar_caso_diagnostico(caso_id))
);

commit;
