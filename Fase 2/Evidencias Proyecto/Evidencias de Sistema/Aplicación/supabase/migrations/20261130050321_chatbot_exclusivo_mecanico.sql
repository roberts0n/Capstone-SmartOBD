begin;

-- conservo los mensajes anteriores, pero recepcion ya no puede leer ni enviar nuevos
alter policy mensajes_chatbot_leer_segun_caso on public.mensajes_chatbot
using (
  (select public.rol_actual()) = 'mecanico'
  and taller_id = (select public.taller_actual())
  and (select public.puede_consultar_caso_diagnostico(caso_id))
);

alter policy mensajes_chatbot_escribir_responsable on public.mensajes_chatbot
with check (
  (select public.rol_actual()) = 'mecanico'
  and taller_id = (select public.taller_actual())
  and tipo_autor = 'usuario'
  and autor_id = (select auth.uid())
  and rol_autor = 'mecanico'
  and exists (
    select 1 from public.casos_diagnosticos caso
    where caso.id = mensajes_chatbot.caso_id
      and caso.taller_id = mensajes_chatbot.taller_id
      and caso.estado in ('asignado', 'en_revision', 'diagnosticado')
      and exists (
        select 1 from public.asignaciones asignacion
        where asignacion.caso_id = caso.id
          and asignacion.taller_id = caso.taller_id
          and asignacion.mecanico_id = (select auth.uid())
          and asignacion.estado = 'activa'
      )
  )
);

-- las consultas al modelo, las lecturas y la voz comparten esta validacion
create or replace function smartobd_interno.validar_autor_chatbot(
  caso_objetivo uuid, autor_objetivo uuid
) returns public.perfiles
language plpgsql set search_path = '' as $$
declare
  perfil public.perfiles;
  caso public.casos_diagnosticos;
begin
  select * into perfil from public.perfiles where id = autor_objetivo;
  if not found or not perfil.activo or perfil.debe_cambiar_password
    or perfil.rol <> 'mecanico' then
    raise exception using errcode = '42501', message = 'Cuenta no habilitada para el chatbot.';
  end if;
  select * into caso from public.casos_diagnosticos where id = caso_objetivo;
  if not found or caso.taller_id <> perfil.taller_id
    or caso.estado not in ('asignado', 'en_revision', 'diagnosticado')
    or not exists (
      select 1 from public.asignaciones asignacion
      where asignacion.caso_id = caso.id
        and asignacion.taller_id = caso.taller_id
        and asignacion.mecanico_id = perfil.id
        and asignacion.estado = 'activa'
    ) then
    raise exception using errcode = '42501', message = 'Sin permiso para escribir en este caso.';
  end if;
  return perfil;
end;
$$;

revoke all on function smartobd_interno.validar_autor_chatbot(uuid, uuid) from public, anon, authenticated;
grant execute on function smartobd_interno.validar_autor_chatbot(uuid, uuid) to service_role;

commit;
