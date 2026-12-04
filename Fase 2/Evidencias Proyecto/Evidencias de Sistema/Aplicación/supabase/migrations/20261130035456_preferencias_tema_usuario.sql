begin;

create table if not exists public.preferencias_usuario (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  modo_tema text not null default 'claro'
    check (modo_tema in ('claro', 'oscuro')),
  actualizado_en timestamptz not null default now()
);

alter table public.preferencias_usuario enable row level security;

revoke all on table public.preferencias_usuario from public, anon, authenticated;
grant select, insert, update on table public.preferencias_usuario to authenticated;

create policy "usuario lee su preferencia"
on public.preferencias_usuario
for select
to authenticated
using ((select auth.uid()) = usuario_id and (select public.taller_actual()) is not null);

create policy "usuario crea su preferencia"
on public.preferencias_usuario
for insert
to authenticated
with check ((select auth.uid()) = usuario_id and (select public.taller_actual()) is not null);

create policy "usuario actualiza su preferencia"
on public.preferencias_usuario
for update
to authenticated
using ((select auth.uid()) = usuario_id and (select public.taller_actual()) is not null)
with check ((select auth.uid()) = usuario_id and (select public.taller_actual()) is not null);

-- dejo la fecha en manos del servidor, aunque el celular tenga otra hora
create trigger preferencias_actualizar_marca_tiempo
before insert or update on public.preferencias_usuario
for each row execute function public.actualizar_marca_tiempo();

commit;
