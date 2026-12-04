begin;

-- compruebo el rol de recepcion sobre la fila nueva, sin volver a buscarla en la misma consulta
alter policy casos_leer_segun_rol on public.casos_diagnosticos
using (
  taller_id = (select public.taller_actual())
  and (
    (select public.rol_actual()) in ('administrador', 'recepcion')
    or (
      (select public.rol_actual()) = 'mecanico'
      and (select public.puede_consultar_caso_diagnostico(id))
    )
  )
);

commit;
