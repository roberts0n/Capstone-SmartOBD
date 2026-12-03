-- estructura de smartobd revisada el 2026-12-02 en postgresql 17.11
-- dejo esta copia como evidencia del modelo desplegado, sin registros ni credenciales.
-- esta pensada para una base supabase nueva, con auth y sus roles ya disponibles.
-- requiere el usuario postgres del proyecto o permisos equivalentes.
-- no reemplaza las migraciones de la app ni se aplica sobre la base que estamos usando.
-- no carga usuarios, catalogo pid, filas de control ni configuracion de edge functions.
-- incluye public y smartobd_interno; los esquemas administrados por supabase quedan fuera.
-- el diccionario y las relaciones estan en 04_Modelo_Datos_MER_Diccionario.docx.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL check_function_bodies = false;
SET LOCAL standard_conforming_strings = on;
DO $requisitos$
BEGIN
  IF to_regclass('auth.users') IS NULL
     OR to_regclass('auth.sessions') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('auth.jwt()') IS NULL THEN
    RAISE EXCEPTION 'Se necesita una base Supabase con Auth disponible.';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS requeridos(nombre)
             WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = requeridos.nombre)) THEN
    RAISE EXCEPTION 'Faltan los roles anon, authenticated o service_role de Supabase.';
  END IF;
END;
$requisitos$;

-- 1. esquemas y tipos

CREATE SCHEMA IF NOT EXISTS public;
CREATE SCHEMA IF NOT EXISTS smartobd_interno;
CREATE TYPE "public"."estado_asignacion" AS ENUM ('activa', 'finalizada', 'cancelada');
CREATE TYPE "public"."estado_caso" AS ENUM ('ingresado', 'diagnostico_inicial', 'asignado', 'en_revision', 'diagnosticado', 'cerrado');
CREATE TYPE "public"."estado_snapshot_diagnostico" AS ENUM ('completo', 'parcial');
CREATE TYPE "public"."modo_dtc_snapshot" AS ENUM ('03', '07', '0A');
CREATE TYPE "public"."motivo_snapshot_parcial" AS ENUM ('motor_no_arranca', 'lecturas_incompletas', 'conexion_interrumpida', 'otro');
CREATE TYPE "public"."prioridad_caso" AS ENUM ('baja', 'normal', 'alta', 'urgente');
CREATE TYPE "public"."rol_taller" AS ENUM ('administrador', 'recepcion', 'mecanico');
CREATE TYPE "public"."tipo_autor_chatbot" AS ENUM ('usuario', 'asistente', 'sistema', 'herramienta');
CREATE TYPE "public"."tipo_snapshot_diagnostico" AS ENUM ('ingreso', 'intermedio', 'cierre');
CREATE TYPE "public"."tipo_valor_pid" AS ENUM ('numerico', 'texto', 'estructurado');

-- 2. tablas

CREATE TABLE "public"."asignaciones" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "caso_id" uuid NOT NULL,
  "mecanico_id" uuid NOT NULL,
  "asignado_por" uuid NOT NULL,
  "estado" estado_asignacion NOT NULL,
  "nota" text,
  "asignado_en" timestamp with time zone NOT NULL,
  "terminado_en" timestamp with time zone
);

CREATE TABLE "public"."casos_diagnosticos" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "vehiculo_id" uuid NOT NULL,
  "motivo_ingreso" text NOT NULL,
  "sintomas_informados" text,
  "estado" estado_caso NOT NULL,
  "prioridad" prioridad_caso NOT NULL,
  "recepcion_responsable_id" uuid NOT NULL,
  "conclusion_tecnica" text,
  "creado_en" timestamp with time zone NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL,
  "cerrado_en" timestamp with time zone
);

CREATE TABLE "public"."catalogo_pids" (
  "codigo" text NOT NULL,
  "nombre" text NOT NULL,
  "unidad" text,
  "categoria" text NOT NULL,
  "tipo_valor" tipo_valor_pid NOT NULL
);

CREATE TABLE "public"."clientes" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "nombre" text NOT NULL,
  "telefono" text NOT NULL,
  "correo" text,
  "creado_por" uuid NOT NULL,
  "creado_en" timestamp with time zone NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL
);

CREATE TABLE "public"."codigos_dtc_snapshot" (
  "id" uuid NOT NULL,
  "snapshot_id" uuid NOT NULL,
  "codigo" text NOT NULL,
  "modo_obd" modo_dtc_snapshot NOT NULL,
  "ecu" text
);

CREATE TABLE "public"."mensajes_chatbot" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "caso_id" uuid NOT NULL,
  "autor_id" uuid,
  "tipo_autor" tipo_autor_chatbot NOT NULL,
  "rol_autor" rol_taller,
  "contenido" text NOT NULL,
  "metadatos" jsonb NOT NULL,
  "creado_en" timestamp with time zone NOT NULL
);

CREATE TABLE "public"."perfiles" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "nombre" text NOT NULL,
  "rol" rol_taller NOT NULL,
  "especialidad" text,
  "activo" boolean NOT NULL,
  "creado_en" timestamp with time zone NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL,
  "debe_cambiar_password" boolean NOT NULL,
  "sesion_valida_desde" timestamp with time zone
);

CREATE TABLE "public"."preferencias_usuario" (
  "usuario_id" uuid NOT NULL,
  "modo_tema" text NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL
);

CREATE TABLE "public"."registros_mediciones" (
  "id" uuid NOT NULL,
  "caso_id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "guardado_por" uuid NOT NULL,
  "titulo" text,
  "inicio" timestamp with time zone NOT NULL,
  "duracion_solicitada_ms" double precision NOT NULL,
  "duracion_real_ms" double precision NOT NULL,
  "estado" text NOT NULL,
  "motivo_fin" text NOT NULL,
  "series" jsonb NOT NULL
);

CREATE TABLE "public"."snapshots_diagnostico" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "caso_id" uuid NOT NULL,
  "secuencia" integer NOT NULL,
  "tipo" tipo_snapshot_diagnostico NOT NULL,
  "estado" estado_snapshot_diagnostico NOT NULL,
  "motivo_parcial" motivo_snapshot_parcial,
  "realizado_por" uuid NOT NULL,
  "resultado_dtc" jsonb
);

CREATE TABLE "public"."talleres" (
  "id" uuid NOT NULL,
  "nombre" text NOT NULL,
  "creado_en" timestamp with time zone NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL
);

CREATE TABLE "public"."valores_pid_snapshot" (
  "id" uuid NOT NULL,
  "snapshot_id" uuid NOT NULL,
  "pid_codigo" text NOT NULL,
  "valor" jsonb NOT NULL
);

CREATE TABLE "public"."vehiculos" (
  "id" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "cliente_id" uuid NOT NULL,
  "vin" text,
  "patente" text NOT NULL,
  "marca" text,
  "modelo" text,
  "anio" smallint,
  "combustible" text,
  "antecedentes_vehiculo" text,
  "creado_por" uuid NOT NULL,
  "creado_en" timestamp with time zone NOT NULL,
  "actualizado_en" timestamp with time zone NOT NULL,
  "campos_getapi" text[] NOT NULL
);

CREATE TABLE "smartobd_interno"."cache_getapi" (
  "taller_id" uuid NOT NULL,
  "vin" text NOT NULL,
  "token" uuid NOT NULL,
  "resultado" jsonb,
  "vence_en" timestamp with time zone NOT NULL
);

CREATE TABLE "smartobd_interno"."cuota_getapi" (
  "id" boolean NOT NULL,
  "solicitudes" timestamp with time zone[] NOT NULL,
  "bloqueado_hasta" timestamp with time zone NOT NULL
);

CREATE TABLE "smartobd_interno"."cuota_transcripcion" (
  "usuario_id" uuid NOT NULL,
  "periodo" text NOT NULL,
  "inicio" timestamp with time zone NOT NULL,
  "solicitudes" integer NOT NULL
);

CREATE TABLE "smartobd_interno"."solicitudes_chatbot" (
  "id" uuid NOT NULL,
  "token" uuid NOT NULL,
  "taller_id" uuid NOT NULL,
  "caso_id" uuid NOT NULL,
  "usuario_id" uuid NOT NULL,
  "mensaje_usuario_id" uuid NOT NULL,
  "mensaje_asistente_id" uuid,
  "estado" text NOT NULL,
  "codigo_error" text,
  "uso" jsonb NOT NULL,
  "creado_en" timestamp with time zone NOT NULL,
  "vence_en" timestamp with time zone NOT NULL,
  "finalizado_en" timestamp with time zone,
  "continuacion_herramienta" jsonb,
  "resultado_herramienta" jsonb,
  "ejecucion_lectura_id" uuid
);


-- 3. funciones y procedimientos de la aplicacion

CREATE OR REPLACE FUNCTION public.actualizar_caso_por_snapshot_ingreso()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.tipo = 'ingreso' then
    update public.casos_diagnosticos
    set estado = 'diagnostico_inicial'
    where id = new.caso_id
      and taller_id = new.taller_id
      and estado = 'ingresado';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.actualizar_diagnostico_mecanico(caso_objetivo uuid, estado_nuevo estado_caso, conclusion_nueva text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.actualizar_marca_tiempo()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.actualizado_en = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.alcance_eliminacion_prueba(tipo_objetivo text, registro_objetivo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  alcance jsonb := smartobd_interno.alcance_eliminacion_prueba(tipo_objetivo,registro_objetivo);
  filas jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',registro.id,'huella',md5(to_jsonb(registro)::text)) order by registro.id),'[]'::jsonb) into filas
  from public.registros_mediciones as registro
  where registro.caso_id in (select value::uuid from jsonb_array_elements_text(alcance->'casosIds'))
    and registro.taller_id = (select public.taller_actual());
  if jsonb_array_length(filas) = 0 then return alcance; end if;
  return alcance || jsonb_build_object(
    'cantidades', (alcance->'cantidades') || jsonb_build_object('registrosMediciones',jsonb_array_length(filas)),
    'huella', md5((alcance->>'huella') || filas::text));
end;
$function$;

CREATE OR REPLACE FUNCTION public.asignar_mecanico_caso(caso_objetivo uuid, mecanico_objetivo uuid, prioridad_nueva prioridad_caso DEFAULT 'normal'::prioridad_caso, nota_nueva text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.cerrar_caso_diagnostico(caso_objetivo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.configurar_primer_administrador(usuario_id uuid, nombre_usuario text, nombre_taller text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  nuevo_taller_id uuid;
begin
  if exists (select 1 from public.perfiles) then
    raise exception 'El administrador inicial ya fue configurado.';
  end if;

  if not exists (select 1 from auth.users where id = usuario_id) then
    raise exception 'El usuario indicado no existe en Supabase Auth.';
  end if;

  insert into public.talleres (nombre)
  values (trim(nombre_taller))
  returning id into nuevo_taller_id;

  insert into public.perfiles (id, taller_id, nombre, rol)
  values (
    usuario_id,
    nuevo_taller_id,
    trim(nombre_usuario),
    'administrador'
  );

  return nuevo_taller_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.eliminar_registro_prueba(tipo_objetivo text, registro_objetivo uuid, huella_revisada text, confirmacion text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  taller_usuario uuid := public.taller_actual();
  alcance jsonb;
  vehiculos_ids uuid[];
  casos_ids uuid[];
begin
  alcance := public.alcance_eliminacion_prueba(tipo_objetivo, registro_objetivo);
  if confirmacion is distinct from 'ELIMINAR' then
    raise exception 'Escribe ELIMINAR para confirmar.';
  end if;
  if huella_revisada is null or huella_revisada !~ '^[a-f0-9]{32}$' then
    raise exception 'Actualiza la vista previa antes de eliminar.';
  end if;
  select coalesce(array_agg(valor::uuid), '{}'::uuid[]) into vehiculos_ids
  from jsonb_array_elements_text(alcance -> 'vehiculosIds') as elementos(valor);
  select coalesce(array_agg(valor::uuid), '{}'::uuid[]) into casos_ids
  from jsonb_array_elements_text(alcance -> 'casosIds') as elementos(valor);

  -- bloqueo de arriba hacia abajo para que no entren hijos nuevos durante el borrado
  if tipo_objetivo = 'cliente' then
    perform fila.id from public.clientes as fila
    where fila.id = registro_objetivo and fila.taller_id = taller_usuario for update;
  end if;
  perform fila.id from public.vehiculos as fila
  where fila.id = any(vehiculos_ids) and fila.taller_id = taller_usuario order by fila.id for update;
  perform fila.id from public.casos_diagnosticos as fila
  where fila.id = any(casos_ids) and fila.taller_id = taller_usuario order by fila.id for update;
  perform fila.id from public.asignaciones as fila
  where fila.caso_id = any(casos_ids) and fila.taller_id = taller_usuario order by fila.id for update;
  perform fila.id from public.mensajes_chatbot as fila
  where fila.caso_id = any(casos_ids) and fila.taller_id = taller_usuario order by fila.id for update;
  perform fila.id from public.snapshots_diagnostico as fila
  where fila.caso_id = any(casos_ids) and fila.taller_id = taller_usuario order by fila.id for update;
  perform fila.id from public.valores_pid_snapshot as fila
  where fila.snapshot_id in (select snapshot.id from public.snapshots_diagnostico as snapshot
    where snapshot.caso_id = any(casos_ids)) order by fila.id for update;
  perform fila.id from public.codigos_dtc_snapshot as fila
  where fila.snapshot_id in (select snapshot.id from public.snapshots_diagnostico as snapshot
    where snapshot.caso_id = any(casos_ids)) order by fila.id for update;

  alcance := public.alcance_eliminacion_prueba(tipo_objetivo, registro_objetivo);
  if alcance ->> 'huella' is distinct from huella_revisada then
    raise exception 'Los registros cambiaron. Actualiza la vista previa antes de eliminar.';
  end if;

  -- los casos ya arrastran asignaciones, mensajes, snapshots y sus lecturas por cascada
  delete from public.casos_diagnosticos where id = any(casos_ids) and taller_id = taller_usuario;
  delete from public.vehiculos where id = any(vehiculos_ids) and taller_id = taller_usuario;
  if tipo_objetivo = 'cliente' then
    delete from public.clientes where id = registro_objetivo and taller_id = taller_usuario;
  end if;
  return alcance - 'clientesIds' - 'vehiculosIds' - 'casosIds';
end;
$function$;

CREATE OR REPLACE FUNCTION public.finalizar_consulta_getapi(token_consulta uuid, resultado_consulta jsonb, bloqueo_segundos integer DEFAULT 0)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.finalizar_turno_chatbot(solicitud_id uuid, token_turno uuid, respuesta_nueva text DEFAULT NULL::text, uso_nuevo jsonb DEFAULT '{}'::jsonb, codigo_fallo text DEFAULT NULL::text, indeterminado boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  turno smartobd_interno.solicitudes_chatbot;
  mensaje public.mensajes_chatbot;
begin
  if jsonb_typeof(uso_nuevo) is distinct from 'object' or octet_length(uso_nuevo::text)>2000
    or (respuesta_nueva is not null and char_length(trim(respuesta_nueva)) not between 1 and 12000)
    or (respuesta_nueva is null and (codigo_fallo is null or char_length(codigo_fallo)>80)) then
    raise exception using errcode='22023',message='Resultado de chatbot invalido.';
  end if;
  select * into turno from smartobd_interno.solicitudes_chatbot
    where id=solicitud_id and token=token_turno for update;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  if turno.estado='completada' then
    return (select to_jsonb(m) from public.mensajes_chatbot m where m.id=turno.mensaje_asistente_id);
  end if;
  if turno.estado not in ('reservada','consultando','esperando_lectura','leyendo','continuando') then
    return null;
  end if;
  if respuesta_nueva is not null then
    if turno.estado not in ('consultando','continuando') then raise exception using errcode='55000',message='El turno no consulto al proveedor.'; end if;
    insert into public.mensajes_chatbot(taller_id,caso_id,tipo_autor,contenido,metadatos)
      values(turno.taller_id,turno.caso_id,'asistente',trim(respuesta_nueva),
        jsonb_build_object('proveedor','anthropic','modelo','claude-haiku-5-5',
          'solicitudId',solicitud_id,'uso',uso_nuevo)
        || case when turno.resultado_herramienta is null then '{}'::jsonb else jsonb_build_object('lecturaActual',turno.resultado_herramienta) end
        || coalesce((select case when m.metadatos ? 'historico' then jsonb_build_object('historico',m.metadatos -> 'historico','versionAnalisisHistorico',1) else '{}'::jsonb end
          from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id),'{}'::jsonb)) returning * into mensaje;
  end if;
  update smartobd_interno.solicitudes_chatbot set
    estado=case when respuesta_nueva is not null then 'completada'
      when indeterminado then 'indeterminada' else 'fallida' end,
    continuacion_herramienta=null,ejecucion_lectura_id=null,
    mensaje_asistente_id=mensaje.id,uso=uso_nuevo,codigo_error=codigo_fallo,finalizado_en=clock_timestamp()
    where id=solicitud_id;
  return case when respuesta_nueva is null then null else to_jsonb(mensaje) end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestionar_personal_taller(personal_objetivo uuid, accion text, datos jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.guardar_registro_mediciones(caso_objetivo uuid, inicio_registro timestamp with time zone, duracion_solicitada double precision, duracion_real double precision, estado_registro text, motivo_finalizacion text, series_registro jsonb, titulo_registro text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  existente public.registros_mediciones%rowtype;
  nuevo_id uuid;
begin
  if (select public.rol_actual()) is distinct from 'mecanico'::public.rol_taller then
    raise exception 'Se necesita un mecanico habilitado para guardar mediciones.';
  end if;
  -- inicio y caso identifican la misma captura aunque se haya perdido la respuesta
  select * into existente from public.registros_mediciones where caso_id = caso_objetivo and inicio = inicio_registro;
  if not found then
    insert into public.registros_mediciones(caso_id, titulo, inicio, duracion_solicitada_ms, duracion_real_ms, estado, motivo_fin, series)
    values(caso_objetivo, nullif(trim(titulo_registro),''), inicio_registro, duracion_solicitada,
      duracion_real, estado_registro, trim(motivo_finalizacion), series_registro)
    on conflict (caso_id, inicio) do nothing returning id into nuevo_id;
    if nuevo_id is not null then return nuevo_id; end if;
    select * into existente from public.registros_mediciones where caso_id = caso_objetivo and inicio = inicio_registro;
  end if;
  if existente.id is null or existente.guardado_por is distinct from (select auth.uid())
    or existente.titulo is distinct from nullif(trim(titulo_registro),'')
    or existente.duracion_solicitada_ms is distinct from duracion_solicitada
    or existente.duracion_real_ms is distinct from duracion_real
    or existente.estado is distinct from estado_registro
    or existente.motivo_fin is distinct from trim(motivo_finalizacion)
    or existente.series is distinct from series_registro then
    raise exception 'Esta captura ya fue guardada con otros datos; no se reemplaza.';
  end if;
  return existente.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guardar_snapshot_diagnostico(caso_objetivo uuid, tipo_nuevo tipo_snapshot_diagnostico, estado_nuevo estado_snapshot_diagnostico, motivo_parcial_nuevo motivo_snapshot_parcial DEFAULT NULL::motivo_snapshot_parcial, valores_nuevos jsonb DEFAULT '[]'::jsonb, codigos_dtc_nuevos jsonb DEFAULT '[]'::jsonb, resultado_dtc_nuevo jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.historial_turno_chatbot(solicitud_id uuid, token_turno uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare turno smartobd_interno.solicitudes_chatbot;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  return coalesce((select jsonb_agg((jsonb_build_object('usuario',pares.usuario,'asistente',pares.asistente)
        || case when pares.lectura is null then '{}'::jsonb else jsonb_build_object('lecturaActual',pares.lectura) end
        || case when pares.historico is null then '{}'::jsonb else jsonb_build_object('historico',pares.historico) end)
      order by pares.creado_en,pares.id) from (
    select r.id,r.creado_en,u.contenido as usuario,a.contenido as asistente,u.metadatos -> 'historico' as historico,a.metadatos -> 'lecturaActual' as lectura
    from smartobd_interno.solicitudes_chatbot r
    join public.mensajes_chatbot u on u.id=r.mensaje_usuario_id
    join public.mensajes_chatbot a on a.id=r.mensaje_asistente_id
    where r.caso_id=turno.caso_id and r.estado='completada' and r.id<>turno.id
    order by r.creado_en desc,r.id desc limit 10
  ) pares),'[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.impedir_cambio_autoria()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (to_jsonb(new) ->> tg_argv[0])
     is distinct from (to_jsonb(old) ->> tg_argv[0]) then
    raise exception 'El campo de autoria % no se puede modificar.', tg_argv[0];
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.iniciar_revision_caso(caso_objetivo uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select public.actualizar_diagnostico_mecanico(caso_objetivo, 'en_revision', null);
$function$;

CREATE OR REPLACE FUNCTION public.iniciar_turno_chatbot(solicitud_id uuid, token_turno uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  turno smartobd_interno.solicitudes_chatbot;
  registro_id uuid;
  perfil public.perfiles;
begin
  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id and token=token_turno;
  if not found then raise exception using errcode='22023',message='Turno no disponible.'; end if;
  perform 1 from public.casos_diagnosticos where id=turno.caso_id for update;
  perfil := smartobd_interno.validar_autor_chatbot(turno.caso_id,turno.usuario_id);
  select (m.metadatos #>> '{historico,id}')::uuid into registro_id
    from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id;
  if registro_id is not null and (perfil.rol <> 'mecanico' or not exists (
    select 1 from public.registros_mediciones r where r.id=registro_id
      and r.caso_id=turno.caso_id and r.taller_id=turno.taller_id
  )) then
    raise exception using errcode='42501',message='Historico no disponible antes de consultar.';
  end if;
  update smartobd_interno.solicitudes_chatbot set estado='consultando'
    where id=solicitud_id and token=token_turno and estado='reservada' and vence_en>clock_timestamp();
  if not found then raise exception using errcode='55000',message='El turno ya fue iniciado o vencio.'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.normalizar_fecha_cierre_caso()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.estado = 'cerrado' then
    new.cerrado_en = coalesce(new.cerrado_en, now());
  else
    new.cerrado_en = null;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.normalizar_fecha_termino_asignacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.estado = 'activa' then
    new.terminado_en = null;
  else
    new.terminado_en = coalesce(new.terminado_en, now());
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.operar_lectura_chatbot(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, accion text, llamada_id text, ejecucion_objetivo uuid DEFAULT NULL::uuid, resultado_nuevo jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.pausar_lectura_chatbot(solicitud_id uuid, token_turno uuid, continuacion_nueva jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.previsualizar_eliminacion_prueba(tipo_objetivo text, registro_objetivo uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.alcance_eliminacion_prueba(tipo_objetivo, registro_objetivo)
    - 'clientesIds' - 'vehiculosIds' - 'casosIds';
$function$;

CREATE OR REPLACE FUNCTION public.puede_consultar_caso_diagnostico(caso_objetivo uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.reservar_consulta_getapi(vin_consulta text, taller_consulta uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.reservar_transcripcion_consulta(caso_objetivo uuid, autor_objetivo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.reservar_turno_chatbot(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, contenido_nuevo text, registro_mediciones_objetivo uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  perfil public.perfiles;
  turno smartobd_interno.solicitudes_chatbot;
  mensaje_id uuid;
  referencia jsonb;
  contenido text := trim(contenido_nuevo);
  instante timestamptz := clock_timestamp();
begin
  if solicitud_id is null or caso_objetivo is null or autor_objetivo is null
     or contenido is null or char_length(contenido) not between 1 and 4000 then
    raise exception using errcode='22023', message='Solicitud de chatbot invalida.';
  end if;
  perfil := smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);
  -- el bloqueo dura solo esta reserva, nunca la espera de la api
  perform 1 from public.talleres where id=perfil.taller_id for update;
  perform 1 from public.casos_diagnosticos where id=caso_objetivo for update;
  perfil := smartobd_interno.validar_autor_chatbot(caso_objetivo,autor_objetivo);

  if registro_mediciones_objetivo is not null then
    if perfil.rol <> 'mecanico' then
      raise exception using errcode='42501',message='Solo el mecanico analiza historicos.';
    end if;
    select jsonb_build_object('id',r.id,'titulo',r.titulo,'inicio',r.inicio,'duracionRealMs',r.duracion_real_ms)
      into referencia from public.registros_mediciones r
      where r.id=registro_mediciones_objetivo and r.caso_id=caso_objetivo and r.taller_id=perfil.taller_id;
    if not found then
      raise exception using errcode='42501',message='Historico no disponible para este caso.';
    end if;
  end if;

  update smartobd_interno.solicitudes_chatbot set
    estado=case when estado in ('consultando','leyendo','continuando') then 'indeterminada' else 'fallida' end,
    codigo_error=case when estado in ('consultando','leyendo','continuando') then 'resultado_indeterminado' else 'preparacion_interrumpida' end,
    finalizado_en=instante,continuacion_herramienta=null
  where caso_id=caso_objetivo and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando') and vence_en<=instante;

  select * into turno from smartobd_interno.solicitudes_chatbot where id=solicitud_id;
  if found then
    if turno.caso_id<>caso_objetivo or turno.usuario_id<>autor_objetivo
       or (select m.contenido from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id) is distinct from contenido
       or (select m.metadatos #>> '{historico,id}' from public.mensajes_chatbot m where m.id=turno.mensaje_usuario_id)
          is distinct from registro_mediciones_objetivo::text then
      return jsonb_build_object('estado','conflicto');
    end if;
    if turno.estado='completada' then
      return jsonb_build_object('estado','recuperada','mensaje',
        (select to_jsonb(m) from public.mensajes_chatbot m where m.id=turno.mensaje_asistente_id));
    end if;
    if turno.estado='esperando_lectura' then
      return jsonb_build_object('estado',turno.estado,'llamada',turno.continuacion_herramienta -> 'llamada',
        'versionConexion',turno.continuacion_herramienta #> '{disponibilidad,versionConexion}');
    end if;
    return jsonb_build_object('estado',turno.estado,'codigo',turno.codigo_error);
  end if;
  if exists(select 1 from smartobd_interno.solicitudes_chatbot
    where caso_id=caso_objetivo and estado in ('reservada','consultando','esperando_lectura','leyendo','continuando')) then
    return jsonb_build_object('estado','ocupado');
  end if;
  if (select count(*) from smartobd_interno.solicitudes_chatbot
       where usuario_id=autor_objetivo and creado_en>instante-interval '1 minute')>=6
     or (select count(*) from smartobd_interno.solicitudes_chatbot
       where taller_id=perfil.taller_id and creado_en>instante-interval '24 hours')>=200 then
    return jsonb_build_object('estado','limite');
  end if;
  insert into public.mensajes_chatbot(taller_id,caso_id,autor_id,tipo_autor,rol_autor,contenido,metadatos)
    values(perfil.taller_id,caso_objetivo,autor_objetivo,'usuario',perfil.rol,contenido,
      case when referencia is null then '{}'::jsonb else jsonb_build_object('historico',referencia) end)
    returning id into mensaje_id;
  insert into smartobd_interno.solicitudes_chatbot(id,taller_id,caso_id,usuario_id,mensaje_usuario_id)
    values(solicitud_id,perfil.taller_id,caso_objetivo,autor_objetivo,mensaje_id)
    returning * into turno;
  return jsonb_build_object('estado','nueva','token',turno.token,'mensajeUsuarioId',mensaje_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.resultado_dtc_snapshot_valido(resultado jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.rol_actual()
 RETURNS rol_taller
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.rol from public.perfiles p where p.id = (select auth.uid())
    and p.activo and not p.debe_cambiar_password and public.sesion_taller_vigente() limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.sesion_taller_vigente()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.perfiles p where p.id = (select auth.uid())
      and (p.sesion_valida_desde is null or exists (
        select 1 from auth.sessions s where s.user_id = p.id
          and s.id = ((select auth.jwt())->>'session_id')::uuid
          and s.created_at >= p.sesion_valida_desde
          and (s.not_after is null or s.not_after > now())
      ))
  );
$function$;

CREATE OR REPLACE FUNCTION public.taller_actual()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.taller_id from public.perfiles p where p.id = (select auth.uid())
    and p.activo and not p.debe_cambiar_password and public.sesion_taller_vigente() limit 1;
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.alcance_eliminacion_prueba(tipo_objetivo text, registro_objetivo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  taller_usuario uuid := public.taller_actual();
  etiqueta text;
  clientes_ids uuid[] := '{}'::uuid[];
  vehiculos_ids uuid[] := '{}'::uuid[];
  casos_ids uuid[] := '{}'::uuid[];
  snapshots_ids uuid[] := '{}'::uuid[];
  filas_clientes jsonb;
  filas_vehiculos jsonb;
  filas_casos jsonb;
  filas_asignaciones jsonb;
  filas_mensajes jsonb;
  filas_snapshots jsonb;
  filas_pid jsonb;
  filas_dtc jsonb;
begin
  if taller_usuario is null or public.rol_actual() is distinct from 'recepcion'::public.rol_taller then
    raise exception 'Solo una sesion activa de recepcion puede limpiar registros.';
  end if;
  if registro_objetivo is null or tipo_objetivo is null
     or tipo_objetivo not in ('cliente', 'vehiculo', 'caso') then
    raise exception 'Selecciona un registro para eliminar.';
  end if;

  if tipo_objetivo = 'cliente' then
    select cliente.nombre into etiqueta from public.clientes as cliente
    where cliente.id = registro_objetivo and cliente.taller_id = taller_usuario;
    clientes_ids := array[registro_objetivo];
    select coalesce(array_agg(vehiculo.id order by vehiculo.id), '{}'::uuid[])
    into vehiculos_ids from public.vehiculos as vehiculo
    where vehiculo.cliente_id = registro_objetivo and vehiculo.taller_id = taller_usuario;
  elsif tipo_objetivo = 'vehiculo' then
    select concat_ws(' · ', vehiculo.marca, vehiculo.modelo, vehiculo.patente, vehiculo.vin)
    into etiqueta from public.vehiculos as vehiculo
    where vehiculo.id = registro_objetivo and vehiculo.taller_id = taller_usuario;
    vehiculos_ids := array[registro_objetivo];
  else
    select concat_ws(' · ', 'Caso ' || caso.id::text, vehiculo.patente, caso.motivo_ingreso)
    into etiqueta from public.casos_diagnosticos as caso
    join public.vehiculos as vehiculo on vehiculo.id = caso.vehiculo_id and vehiculo.taller_id = caso.taller_id
    where caso.id = registro_objetivo and caso.taller_id = taller_usuario;
  end if;
  if etiqueta is null then
    raise exception 'El registro no existe o no pertenece al taller.';
  end if;
  if etiqueta = '' then etiqueta := registro_objetivo::text; end if;

  select coalesce(array_agg(caso.id order by caso.id), '{}'::uuid[]) into casos_ids
  from public.casos_diagnosticos as caso
  where caso.taller_id = taller_usuario and
    ((tipo_objetivo = 'caso' and caso.id = registro_objetivo) or caso.vehiculo_id = any(vehiculos_ids));
  select coalesce(array_agg(snapshot.id order by snapshot.id), '{}'::uuid[]) into snapshots_ids
  from public.snapshots_diagnostico as snapshot
  where snapshot.caso_id = any(casos_ids) and snapshot.taller_id = taller_usuario;

  -- incluyo el contenido en la huella, pero a la pantalla solo le envio los conteos
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_clientes
  from public.clientes as fila where fila.id = any(clientes_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_vehiculos
  from public.vehiculos as fila where fila.id = any(vehiculos_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_casos
  from public.casos_diagnosticos as fila where fila.id = any(casos_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_asignaciones
  from public.asignaciones as fila where fila.caso_id = any(casos_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_mensajes
  from public.mensajes_chatbot as fila where fila.caso_id = any(casos_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_snapshots
  from public.snapshots_diagnostico as fila where fila.id = any(snapshots_ids) and fila.taller_id = taller_usuario;
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_pid
  from public.valores_pid_snapshot as fila where fila.snapshot_id = any(snapshots_ids);
  select coalesce(jsonb_agg(to_jsonb(fila) order by fila.id), '[]'::jsonb) into filas_dtc
  from public.codigos_dtc_snapshot as fila where fila.snapshot_id = any(snapshots_ids);

  return jsonb_build_object(
    'tipo', tipo_objetivo, 'id', registro_objetivo, 'etiqueta', etiqueta,
    'clientesIds', clientes_ids, 'vehiculosIds', vehiculos_ids, 'casosIds', casos_ids,
    'cantidades', jsonb_build_object(
      'clientes', jsonb_array_length(filas_clientes), 'vehiculos', jsonb_array_length(filas_vehiculos),
      'casos', jsonb_array_length(filas_casos), 'asignaciones', jsonb_array_length(filas_asignaciones),
      'mensajes', jsonb_array_length(filas_mensajes), 'snapshots', jsonb_array_length(filas_snapshots),
      'valoresPid', jsonb_array_length(filas_pid), 'codigosDtc', jsonb_array_length(filas_dtc)),
    'huella', md5(jsonb_build_array(tipo_objetivo, registro_objetivo, etiqueta,
      filas_clientes, filas_vehiculos, filas_casos, filas_asignaciones, filas_mensajes,
      filas_snapshots, filas_pid, filas_dtc)::text)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.proteger_campos_getapi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.proteger_caso_cerrado()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.estado = 'cerrado' then raise exception 'El caso esta cerrado y solo admite consulta.'; end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.proteger_evidencia_caso_cerrado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare estado_actual public.estado_caso;
begin
  select estado into estado_actual from public.casos_diagnosticos
    where id = new.caso_id for share;
  if estado_actual = 'cerrado' then
    raise exception 'El caso esta cerrado y no admite nueva evidencia.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.validar_autor_chatbot(caso_objetivo uuid, autor_objetivo uuid)
 RETURNS perfiles
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.validar_recepcion_caso()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform 1 from public.perfiles where id=new.recepcion_responsable_id and taller_id=new.taller_id
    and activo and rol in ('recepcion','administrador') for share;
  if not found then raise exception 'La recepcion responsable ya no esta habilitada.'; end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION smartobd_interno.validar_registro_mediciones()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  estado_caso public.estado_caso;
  serie jsonb;
  muestra jsonb;
  pids text[] := '{}';
  tiempo_anterior double precision;
  tiempo double precision;
  validas integer;
  total_validas integer := 0;
begin
  if (select public.rol_actual()) is distinct from 'mecanico'::public.rol_taller
    or new.taller_id is distinct from (select public.taller_actual())
    or new.guardado_por is distinct from (select auth.uid()) then
    raise exception 'Se necesita un mecanico habilitado para guardar mediciones.';
  end if;
  -- mantengo el orden de bloqueo que ya usamos al asignar y comenzar la revision
  select caso.estado into estado_caso from public.casos_diagnosticos as caso
  where caso.id = new.caso_id and caso.taller_id = new.taller_id for update;
  if not found then raise exception 'El caso no esta disponible para este mecanico.'; end if;
  perform 1 from public.asignaciones as asignacion
  where asignacion.caso_id = new.caso_id and asignacion.taller_id = new.taller_id
    and asignacion.mecanico_id = (select auth.uid()) and asignacion.estado = 'activa' for update;
  if not found then raise exception 'El caso no esta disponible para este mecanico.'; end if;
  if estado_caso <> 'en_revision' then raise exception 'El caso debe estar en revision para guardar mediciones.'; end if;

  if new.series is null or jsonb_typeof(new.series) is distinct from 'array'
    or jsonb_array_length(new.series) not between 1 and 3
    or octet_length(new.series::text) > 1500000 then
    raise exception 'El registro debe contener de una a tres series dentro del limite permitido.';
  end if;
  for serie in select value from jsonb_array_elements(new.series) loop
    if jsonb_typeof(serie) is distinct from 'object' then raise exception 'Serie de mediciones no valida.'; end if;
    if not serie ?& array['pidCodigo','nombre','unidad','campo','ecu','estado','muestras']
      or serie - array['pidCodigo','nombre','unidad','campo','ecu','estado','muestras'] <> '{}'::jsonb
      or jsonb_typeof(serie->'pidCodigo') is distinct from 'string'
      or (serie->>'pidCodigo') !~ '^01[0-9A-F]{2}$'
      or jsonb_typeof(serie->'nombre') is distinct from 'string'
      or char_length(trim(serie->>'nombre')) not between 1 and 160
      or jsonb_typeof(serie->'unidad') is distinct from 'string'
      or char_length(trim(serie->>'unidad')) not between 1 and 24
      or jsonb_typeof(serie->'estado') is distinct from 'string'
      or (serie->>'estado') not in ('disponible','sin-lectura') then
      raise exception 'Serie de mediciones no valida.';
    end if;
    if (serie->>'pidCodigo') = any(pids) or not exists (
      select 1 from public.catalogo_pids where codigo = serie->>'pidCodigo'
    ) then raise exception 'PID repetido o inexistente en el catalogo.'; end if;
    pids := array_append(pids, serie->>'pidCodigo');
    if jsonb_typeof(serie->'campo') <> 'null' and
      (jsonb_typeof(serie->'campo') <> 'string' or char_length(trim(serie->>'campo')) not between 1 and 80) then
      raise exception 'Campo de medicion no valido.';
    end if;
    if jsonb_typeof(serie->'ecu') <> 'null' and
      (jsonb_typeof(serie->'ecu') <> 'string' or (serie->>'ecu') !~ '^[0-9A-F]{2,8}$') then
      raise exception 'Origen ECU no valido.';
    end if;
    if jsonb_typeof(serie->'muestras') is distinct from 'array' then raise exception 'Muestras no validas.'; end if;
    if jsonb_array_length(serie->'muestras') > 2400 then raise exception 'Demasiadas muestras en una serie.'; end if;
    tiempo_anterior := -1;
    validas := 0;
    for muestra in select value from jsonb_array_elements(serie->'muestras') loop
      if jsonb_typeof(muestra) is distinct from 'object' then raise exception 'Muestra no valida.'; end if;
      if not muestra ?& array['tiempoMs','valor'] or muestra - array['tiempoMs','valor'] <> '{}'::jsonb
        or jsonb_typeof(muestra->'tiempoMs') is distinct from 'number'
        or jsonb_typeof(muestra->'valor') not in ('number','null') then raise exception 'Muestra no valida.'; end if;
      tiempo := (muestra->>'tiempoMs')::double precision;
      if tiempo < 0 or tiempo > new.duracion_real_ms or tiempo < tiempo_anterior then
        raise exception 'Los tiempos de las muestras no son validos.';
      end if;
      tiempo_anterior := tiempo;
      if jsonb_typeof(muestra->'valor') = 'number' then
        if abs((muestra->>'valor')::numeric) > 1.7976931348623157e308::numeric then raise exception 'Valor numerico fuera de rango.'; end if;
        validas := validas + 1;
      end if;
    end loop;
    if new.estado = 'completo' and (validas = 0 or serie->>'estado' <> 'disponible') then
      raise exception 'Un registro completo requiere lecturas validas en cada serie.';
    end if;
    total_validas := total_validas + validas;
  end loop;
  if total_validas = 0 then raise exception 'No hay mediciones validas para guardar.'; end if;
  return new;
end;
$function$;


-- 4. valores por defecto y restricciones

ALTER TABLE "public"."asignaciones" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."asignaciones" ALTER COLUMN "asignado_por" SET DEFAULT auth.uid();
ALTER TABLE "public"."asignaciones" ALTER COLUMN "estado" SET DEFAULT 'activa'::estado_asignacion;
ALTER TABLE "public"."asignaciones" ALTER COLUMN "asignado_en" SET DEFAULT now();
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "estado" SET DEFAULT 'ingresado'::estado_caso;
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "prioridad" SET DEFAULT 'normal'::prioridad_caso;
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "recepcion_responsable_id" SET DEFAULT auth.uid();
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."casos_diagnosticos" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."clientes" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."clientes" ALTER COLUMN "creado_por" SET DEFAULT auth.uid();
ALTER TABLE "public"."clientes" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."clientes" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."codigos_dtc_snapshot" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."mensajes_chatbot" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."mensajes_chatbot" ALTER COLUMN "metadatos" SET DEFAULT '{}'::jsonb;
ALTER TABLE "public"."mensajes_chatbot" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."perfiles" ALTER COLUMN "activo" SET DEFAULT true;
ALTER TABLE "public"."perfiles" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."perfiles" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."perfiles" ALTER COLUMN "debe_cambiar_password" SET DEFAULT true;
ALTER TABLE "public"."preferencias_usuario" ALTER COLUMN "modo_tema" SET DEFAULT 'claro'::text;
ALTER TABLE "public"."preferencias_usuario" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."registros_mediciones" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."registros_mediciones" ALTER COLUMN "taller_id" SET DEFAULT taller_actual();
ALTER TABLE "public"."registros_mediciones" ALTER COLUMN "guardado_por" SET DEFAULT auth.uid();
ALTER TABLE "public"."snapshots_diagnostico" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."snapshots_diagnostico" ALTER COLUMN "realizado_por" SET DEFAULT auth.uid();
ALTER TABLE "public"."talleres" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."talleres" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."talleres" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."valores_pid_snapshot" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."vehiculos" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."vehiculos" ALTER COLUMN "creado_por" SET DEFAULT auth.uid();
ALTER TABLE "public"."vehiculos" ALTER COLUMN "creado_en" SET DEFAULT now();
ALTER TABLE "public"."vehiculos" ALTER COLUMN "actualizado_en" SET DEFAULT now();
ALTER TABLE "public"."vehiculos" ALTER COLUMN "campos_getapi" SET DEFAULT '{}'::text[];
ALTER TABLE "smartobd_interno"."cache_getapi" ALTER COLUMN "token" SET DEFAULT gen_random_uuid();
ALTER TABLE "smartobd_interno"."cuota_getapi" ALTER COLUMN "id" SET DEFAULT true;
ALTER TABLE "smartobd_interno"."cuota_getapi" ALTER COLUMN "solicitudes" SET DEFAULT '{}'::timestamp with time zone[];
ALTER TABLE "smartobd_interno"."cuota_getapi" ALTER COLUMN "bloqueado_hasta" SET DEFAULT '-infinity'::timestamp with time zone;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ALTER COLUMN "token" SET DEFAULT gen_random_uuid();
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ALTER COLUMN "estado" SET DEFAULT 'reservada'::text;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ALTER COLUMN "uso" SET DEFAULT '{}'::jsonb;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ALTER COLUMN "creado_en" SET DEFAULT clock_timestamp();
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ALTER COLUMN "vence_en" SET DEFAULT (clock_timestamp() + '00:03:00'::interval);
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."catalogo_pids" ADD CONSTRAINT "catalogo_pids_pkey" PRIMARY KEY (codigo);
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."codigos_dtc_snapshot" ADD CONSTRAINT "codigos_dtc_snapshot_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."perfiles" ADD CONSTRAINT "perfiles_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."preferencias_usuario" ADD CONSTRAINT "preferencias_usuario_pkey" PRIMARY KEY (usuario_id);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."talleres" ADD CONSTRAINT "talleres_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."valores_pid_snapshot" ADD CONSTRAINT "valores_pid_snapshot_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_pkey" PRIMARY KEY (id);
ALTER TABLE "smartobd_interno"."cache_getapi" ADD CONSTRAINT "cache_getapi_pkey" PRIMARY KEY (taller_id, vin);
ALTER TABLE "smartobd_interno"."cuota_getapi" ADD CONSTRAINT "cuota_getapi_pkey" PRIMARY KEY (id);
ALTER TABLE "smartobd_interno"."cuota_transcripcion" ADD CONSTRAINT "cuota_transcripcion_pkey" PRIMARY KEY (usuario_id, periodo, inicio);
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_id_taller_id_key" UNIQUE (id, taller_id);
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_id_taller_id_key" UNIQUE (id, taller_id);
ALTER TABLE "public"."perfiles" ADD CONSTRAINT "perfiles_id_taller_id_key" UNIQUE (id, taller_id);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_caso_id_inicio_key" UNIQUE (caso_id, inicio);
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_caso_id_secuencia_key" UNIQUE (caso_id, secuencia);
ALTER TABLE "public"."valores_pid_snapshot" ADD CONSTRAINT "valores_pid_snapshot_snapshot_id_pid_codigo_key" UNIQUE (snapshot_id, pid_codigo);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_id_taller_id_key" UNIQUE (id, taller_id);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_taller_id_vin_key" UNIQUE (taller_id, vin);
ALTER TABLE "smartobd_interno"."cache_getapi" ADD CONSTRAINT "cache_getapi_token_key" UNIQUE (token);
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_fecha_termino_coherente" CHECK (estado = 'activa'::estado_asignacion AND terminado_en IS NULL OR (estado = ANY (ARRAY['finalizada'::estado_asignacion, 'cancelada'::estado_asignacion])) AND terminado_en IS NOT NULL);
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_motivo_ingreso_check" CHECK (char_length(TRIM(BOTH FROM motivo_ingreso)) >= 3);
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_fecha_cierre_coherente" CHECK (estado = 'cerrado'::estado_caso AND cerrado_en IS NOT NULL OR estado <> 'cerrado'::estado_caso AND cerrado_en IS NULL);
ALTER TABLE "public"."catalogo_pids" ADD CONSTRAINT "catalogo_pids_categoria_check" CHECK (categoria = ANY (ARRAY['Motor y movimiento'::text, 'Combustible y emisiones'::text, 'Oxigeno y mezcla'::text, 'Temperaturas'::text, 'Estados y configuracion'::text]));
ALTER TABLE "public"."catalogo_pids" ADD CONSTRAINT "catalogo_pids_codigo_check" CHECK (codigo ~ '^01[0-9A-F]{2}$'::text);
ALTER TABLE "public"."catalogo_pids" ADD CONSTRAINT "catalogo_pids_nombre_check" CHECK (char_length(TRIM(BOTH FROM nombre)) >= 3 AND char_length(TRIM(BOTH FROM nombre)) <= 160);
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_nombre_check" CHECK (char_length(TRIM(BOTH FROM nombre)) >= 2 AND char_length(TRIM(BOTH FROM nombre)) <= 160);
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_telefono_chileno_check" CHECK (char_length(telefono) = 12 AND telefono ~ '^[+]56([29][0-9]{8}|(32|33|34|35|41|42|43|45|51|52|53|55|57|58|61|63|64|65|67|71|72|73|75)[0-9]{7}|44[2-9][0-9]{6})$'::text);
ALTER TABLE "public"."codigos_dtc_snapshot" ADD CONSTRAINT "codigos_dtc_snapshot_codigo_check" CHECK (codigo ~ '^[PCBU][0-3][0-9A-F]{3}$'::text);
ALTER TABLE "public"."codigos_dtc_snapshot" ADD CONSTRAINT "codigos_dtc_snapshot_ecu_check" CHECK (ecu IS NULL OR ecu ~ '^[0-9A-F]{2,8}$'::text);
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_check" CHECK (tipo_autor = 'usuario'::tipo_autor_chatbot AND autor_id IS NOT NULL AND (rol_autor = ANY (ARRAY['recepcion'::rol_taller, 'mecanico'::rol_taller])) OR (tipo_autor = ANY (ARRAY['asistente'::tipo_autor_chatbot, 'sistema'::tipo_autor_chatbot, 'herramienta'::tipo_autor_chatbot])) AND autor_id IS NULL AND rol_autor IS NULL);
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_contenido_check" CHECK (char_length(TRIM(BOTH FROM contenido)) >= 1 AND char_length(TRIM(BOTH FROM contenido)) <= 12000);
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_metadatos_check" CHECK (jsonb_typeof(metadatos) = 'object'::text);
ALTER TABLE "public"."perfiles" ADD CONSTRAINT "perfiles_nombre_check" CHECK (char_length(TRIM(BOTH FROM nombre)) >= 2 AND char_length(TRIM(BOTH FROM nombre)) <= 120);
ALTER TABLE "public"."preferencias_usuario" ADD CONSTRAINT "preferencias_usuario_modo_tema_check" CHECK (modo_tema = ANY (ARRAY['claro'::text, 'oscuro'::text]));
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_check" CHECK (estado <> 'completo'::text OR duracion_real_ms >= duracion_solicitada_ms);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_duracion_real_ms_check" CHECK (duracion_real_ms > 0::double precision AND duracion_real_ms <= 660000::double precision);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_duracion_solicitada_ms_check" CHECK (duracion_solicitada_ms >= 1000::double precision AND duracion_solicitada_ms <= 600000::double precision);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_estado_check" CHECK (estado = ANY (ARRAY['completo'::text, 'parcial'::text]));
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_inicio_check" CHECK (isfinite(inicio));
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_motivo_fin_check" CHECK (char_length(TRIM(BOTH FROM motivo_fin)) >= 1 AND char_length(TRIM(BOTH FROM motivo_fin)) <= 300);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_series_check" CHECK (jsonb_typeof(series) = 'array'::text AND octet_length(series::text) <= 1500000);
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_titulo_check" CHECK (titulo IS NULL OR char_length(TRIM(BOTH FROM titulo)) >= 1 AND char_length(TRIM(BOTH FROM titulo)) <= 100);
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_check" CHECK (estado = 'completo'::estado_snapshot_diagnostico AND motivo_parcial IS NULL OR estado = 'parcial'::estado_snapshot_diagnostico AND motivo_parcial IS NOT NULL);
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_secuencia_check" CHECK (secuencia > 0);
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_resultado_dtc_valido" CHECK (resultado_dtc_snapshot_valido(resultado_dtc));
ALTER TABLE "public"."talleres" ADD CONSTRAINT "talleres_nombre_check" CHECK (char_length(TRIM(BOTH FROM nombre)) >= 2 AND char_length(TRIM(BOTH FROM nombre)) <= 120);
ALTER TABLE "public"."valores_pid_snapshot" ADD CONSTRAINT "valores_pid_snapshot_valor_check" CHECK (valor <> 'null'::jsonb);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_anio_check" CHECK (anio IS NULL OR anio >= 1886 AND anio <= 2200);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_campos_getapi_check" CHECK (campos_getapi <@ ARRAY['vin'::text, 'patente'::text, 'marca'::text, 'modelo'::text, 'anio'::text, 'combustible'::text] AND array_position(campos_getapi, NULL::text) IS NULL AND (cardinality(campos_getapi) = 0 OR ('vin'::text = ANY (campos_getapi))));
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_patente_chilena_check" CHECK (char_length(patente) = 6 AND patente ~ '^([A-Z]{2}[0-9]{4}|[BCDFGHJKLPRSTVWXYZ]{4}[0-9]{2})$'::text);
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_vin_check" CHECK (vin IS NULL OR vin ~ '^[A-HJ-NPR-Z0-9]{17}$'::text);
ALTER TABLE "smartobd_interno"."cache_getapi" ADD CONSTRAINT "cache_getapi_vin_check" CHECK (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'::text);
ALTER TABLE "smartobd_interno"."cuota_getapi" ADD CONSTRAINT "cuota_getapi_id_check" CHECK (id);
ALTER TABLE "smartobd_interno"."cuota_getapi" ADD CONSTRAINT "cuota_getapi_solicitudes_check" CHECK (cardinality(solicitudes) <= 100);
ALTER TABLE "smartobd_interno"."cuota_transcripcion" ADD CONSTRAINT "cuota_transcripcion_periodo_check" CHECK (periodo = ANY (ARRAY['minuto'::text, 'dia'::text]));
ALTER TABLE "smartobd_interno"."cuota_transcripcion" ADD CONSTRAINT "cuota_transcripcion_solicitudes_check" CHECK (solicitudes >= 1 AND solicitudes <= 60);
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "chatbot_continuacion_acotada" CHECK (continuacion_herramienta IS NULL OR jsonb_typeof(continuacion_herramienta) = 'object'::text AND octet_length(continuacion_herramienta::text) <= 300000);
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "chatbot_resultado_acotado" CHECK (resultado_herramienta IS NULL OR jsonb_typeof(resultado_herramienta) = 'object'::text AND octet_length(resultado_herramienta::text) <= 64000);
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_estado_check" CHECK (estado = ANY (ARRAY['reservada'::text, 'consultando'::text, 'esperando_lectura'::text, 'leyendo'::text, 'continuando'::text, 'completada'::text, 'fallida'::text, 'indeterminada'::text]));
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_uso_check" CHECK (jsonb_typeof(uso) = 'object'::text);
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_asignado_por_taller_id_fkey" FOREIGN KEY (asignado_por, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_caso_id_taller_id_fkey" FOREIGN KEY (caso_id, taller_id) REFERENCES casos_diagnosticos(id, taller_id) ON DELETE CASCADE;
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_mecanico_id_taller_id_fkey" FOREIGN KEY (mecanico_id, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."asignaciones" ADD CONSTRAINT "asignaciones_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_recepcion_id_taller_id_fkey" FOREIGN KEY (recepcion_responsable_id, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."casos_diagnosticos" ADD CONSTRAINT "casos_diagnosticos_vehiculo_id_taller_id_fkey" FOREIGN KEY (vehiculo_id, taller_id) REFERENCES vehiculos(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_creado_por_taller_id_fkey" FOREIGN KEY (creado_por, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."clientes" ADD CONSTRAINT "clientes_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."codigos_dtc_snapshot" ADD CONSTRAINT "codigos_dtc_snapshot_snapshot_id_fkey" FOREIGN KEY (snapshot_id) REFERENCES snapshots_diagnostico(id) ON DELETE CASCADE;
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_autor_id_taller_id_fkey" FOREIGN KEY (autor_id, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_caso_id_taller_id_fkey" FOREIGN KEY (caso_id, taller_id) REFERENCES casos_diagnosticos(id, taller_id) ON DELETE CASCADE;
ALTER TABLE "public"."mensajes_chatbot" ADD CONSTRAINT "mensajes_chatbot_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."perfiles" ADD CONSTRAINT "perfiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."perfiles" ADD CONSTRAINT "perfiles_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."preferencias_usuario" ADD CONSTRAINT "preferencias_usuario_usuario_id_fkey" FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_caso_id_taller_id_fkey" FOREIGN KEY (caso_id, taller_id) REFERENCES casos_diagnosticos(id, taller_id) ON DELETE CASCADE;
ALTER TABLE "public"."registros_mediciones" ADD CONSTRAINT "registros_mediciones_guardado_por_taller_id_fkey" FOREIGN KEY (guardado_por, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_caso_id_taller_id_fkey" FOREIGN KEY (caso_id, taller_id) REFERENCES casos_diagnosticos(id, taller_id) ON DELETE CASCADE;
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_realizado_por_taller_id_fkey" FOREIGN KEY (realizado_por, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."snapshots_diagnostico" ADD CONSTRAINT "snapshots_diagnostico_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "public"."valores_pid_snapshot" ADD CONSTRAINT "valores_pid_snapshot_pid_codigo_fkey" FOREIGN KEY (pid_codigo) REFERENCES catalogo_pids(codigo) ON DELETE RESTRICT;
ALTER TABLE "public"."valores_pid_snapshot" ADD CONSTRAINT "valores_pid_snapshot_snapshot_id_fkey" FOREIGN KEY (snapshot_id) REFERENCES snapshots_diagnostico(id) ON DELETE CASCADE;
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_cliente_id_taller_id_fkey" FOREIGN KEY (cliente_id, taller_id) REFERENCES clientes(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_creado_por_taller_id_fkey" FOREIGN KEY (creado_por, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;
ALTER TABLE "public"."vehiculos" ADD CONSTRAINT "vehiculos_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."cache_getapi" ADD CONSTRAINT "cache_getapi_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."cuota_transcripcion" ADD CONSTRAINT "cuota_transcripcion_usuario_id_fkey" FOREIGN KEY (usuario_id) REFERENCES perfiles(id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_caso_id_taller_id_fkey" FOREIGN KEY (caso_id, taller_id) REFERENCES casos_diagnosticos(id, taller_id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_mensaje_asistente_id_fkey" FOREIGN KEY (mensaje_asistente_id) REFERENCES mensajes_chatbot(id) ON DELETE SET NULL;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_mensaje_usuario_id_fkey" FOREIGN KEY (mensaje_usuario_id) REFERENCES mensajes_chatbot(id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_taller_id_fkey" FOREIGN KEY (taller_id) REFERENCES talleres(id) ON DELETE CASCADE;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ADD CONSTRAINT "solicitudes_chatbot_usuario_id_taller_id_fkey" FOREIGN KEY (usuario_id, taller_id) REFERENCES perfiles(id, taller_id) ON DELETE RESTRICT;

-- 5. indices y triggers

CREATE UNIQUE INDEX asignacion_activa_por_caso ON public.asignaciones USING btree (caso_id) WHERE (estado = 'activa'::estado_asignacion);
CREATE INDEX asignaciones_mecanico_idx ON public.asignaciones USING btree (mecanico_id, estado);
CREATE INDEX casos_taller_estado_idx ON public.casos_diagnosticos USING btree (taller_id, estado);
CREATE INDEX casos_vehiculo_id_idx ON public.casos_diagnosticos USING btree (vehiculo_id);
CREATE INDEX clientes_taller_id_idx ON public.clientes USING btree (taller_id);
CREATE UNIQUE INDEX dtc_unico_por_snapshot ON public.codigos_dtc_snapshot USING btree (snapshot_id, codigo, modo_obd, COALESCE(ecu, ''::text));
CREATE INDEX mensajes_chatbot_caso_fecha_idx ON public.mensajes_chatbot USING btree (caso_id, creado_en);
CREATE INDEX perfiles_taller_id_idx ON public.perfiles USING btree (taller_id);
CREATE INDEX registros_mediciones_autor_taller_idx ON public.registros_mediciones USING btree (guardado_por, taller_id);
CREATE INDEX registros_mediciones_caso_fecha_idx ON public.registros_mediciones USING btree (caso_id, inicio DESC, id DESC);
CREATE INDEX registros_mediciones_taller_idx ON public.registros_mediciones USING btree (taller_id);
CREATE UNIQUE INDEX snapshots_un_cierre_por_caso ON public.snapshots_diagnostico USING btree (caso_id) WHERE (tipo = 'cierre'::tipo_snapshot_diagnostico);
CREATE UNIQUE INDEX snapshots_un_ingreso_por_caso ON public.snapshots_diagnostico USING btree (caso_id) WHERE (tipo = 'ingreso'::tipo_snapshot_diagnostico);
CREATE UNIQUE INDEX vehiculo_patente_por_taller ON public.vehiculos USING btree (taller_id, upper(patente)) WHERE ((patente IS NOT NULL) AND (TRIM(BOTH FROM patente) <> ''::text));
CREATE INDEX vehiculos_cliente_id_idx ON public.vehiculos USING btree (cliente_id);
CREATE INDEX vehiculos_taller_id_idx ON public.vehiculos USING btree (taller_id);
CREATE INDEX cache_getapi_vencimiento_idx ON smartobd_interno.cache_getapi USING btree (vence_en);
CREATE INDEX chatbot_cuota_taller_fecha ON smartobd_interno.solicitudes_chatbot USING btree (taller_id, creado_en);
CREATE INDEX chatbot_cuota_usuario_fecha ON smartobd_interno.solicitudes_chatbot USING btree (usuario_id, creado_en);
CREATE INDEX chatbot_mensaje_asistente_idx ON smartobd_interno.solicitudes_chatbot USING btree (mensaje_asistente_id) WHERE (mensaje_asistente_id IS NOT NULL);
CREATE INDEX chatbot_mensaje_usuario_idx ON smartobd_interno.solicitudes_chatbot USING btree (mensaje_usuario_id);
CREATE UNIQUE INDEX chatbot_un_turno_por_caso ON smartobd_interno.solicitudes_chatbot USING btree (caso_id) WHERE (estado = ANY (ARRAY['reservada'::text, 'consultando'::text, 'esperando_lectura'::text, 'leyendo'::text, 'continuando'::text]));
CREATE TRIGGER asignaciones_normalizar_fecha_termino BEFORE INSERT OR UPDATE ON asignaciones FOR EACH ROW EXECUTE FUNCTION normalizar_fecha_termino_asignacion();
CREATE TRIGGER asignaciones_proteger_autoria BEFORE UPDATE ON asignaciones FOR EACH ROW EXECUTE FUNCTION impedir_cambio_autoria('asignado_por');
CREATE TRIGGER asignaciones_proteger_cerrado BEFORE INSERT OR UPDATE ON asignaciones FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_evidencia_caso_cerrado();
CREATE TRIGGER casos_actualizar_marca_tiempo BEFORE UPDATE ON casos_diagnosticos FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER casos_normalizar_fecha_cierre BEFORE INSERT OR UPDATE ON casos_diagnosticos FOR EACH ROW EXECUTE FUNCTION normalizar_fecha_cierre_caso();
CREATE TRIGGER casos_proteger_autoria BEFORE UPDATE ON casos_diagnosticos FOR EACH ROW EXECUTE FUNCTION impedir_cambio_autoria('recepcion_responsable_id');
CREATE TRIGGER casos_proteger_cerrado BEFORE UPDATE ON casos_diagnosticos FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_caso_cerrado();
CREATE TRIGGER casos_validar_recepcion BEFORE INSERT ON casos_diagnosticos FOR EACH ROW EXECUTE FUNCTION smartobd_interno.validar_recepcion_caso();
CREATE TRIGGER clientes_actualizar_marca_tiempo BEFORE UPDATE ON clientes FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER clientes_proteger_autoria BEFORE UPDATE ON clientes FOR EACH ROW EXECUTE FUNCTION impedir_cambio_autoria('creado_por');
CREATE TRIGGER mensajes_proteger_cerrado BEFORE INSERT OR UPDATE ON mensajes_chatbot FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_evidencia_caso_cerrado();
CREATE TRIGGER perfiles_actualizar_marca_tiempo BEFORE UPDATE ON perfiles FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER preferencias_actualizar_marca_tiempo BEFORE INSERT OR UPDATE ON preferencias_usuario FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER mediciones_proteger_cerrado BEFORE INSERT OR UPDATE ON registros_mediciones FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_evidencia_caso_cerrado();
CREATE TRIGGER registros_mediciones_validar BEFORE INSERT ON registros_mediciones FOR EACH ROW EXECUTE FUNCTION smartobd_interno.validar_registro_mediciones();
CREATE TRIGGER snapshot_ingreso_actualiza_caso AFTER INSERT ON snapshots_diagnostico FOR EACH ROW EXECUTE FUNCTION actualizar_caso_por_snapshot_ingreso();
CREATE TRIGGER snapshots_proteger_cerrado BEFORE INSERT OR UPDATE ON snapshots_diagnostico FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_evidencia_caso_cerrado();
CREATE TRIGGER talleres_actualizar_marca_tiempo BEFORE UPDATE ON talleres FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER vehiculos_actualizar_marca_tiempo BEFORE UPDATE ON vehiculos FOR EACH ROW EXECUTE FUNCTION actualizar_marca_tiempo();
CREATE TRIGGER vehiculos_proteger_autoria BEFORE UPDATE ON vehiculos FOR EACH ROW EXECUTE FUNCTION impedir_cambio_autoria('creado_por');
CREATE TRIGGER vehiculos_proteger_getapi BEFORE INSERT OR UPDATE ON vehiculos FOR EACH ROW EXECUTE FUNCTION smartobd_interno.proteger_campos_getapi();

-- 6. seguridad por filas

ALTER TABLE "public"."asignaciones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."casos_diagnosticos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."catalogo_pids" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."clientes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."codigos_dtc_snapshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."mensajes_chatbot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."perfiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."preferencias_usuario" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."registros_mediciones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."snapshots_diagnostico" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."talleres" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."valores_pid_snapshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."vehiculos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartobd_interno"."cache_getapi" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartobd_interno"."cuota_getapi" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartobd_interno"."cuota_transcripcion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "smartobd_interno"."solicitudes_chatbot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "asignaciones_actualizar_recepcion" ON "public"."asignaciones" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])))) WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "asignaciones_crear_recepcion" ON "public"."asignaciones" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (asignado_por = ( SELECT auth.uid() AS uid)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "asignaciones_eliminar_administrador" ON "public"."asignaciones" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'administrador'::rol_taller)));
CREATE POLICY "asignaciones_leer_segun_rol" ON "public"."asignaciones" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND ((( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])) OR (mecanico_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "casos_actualizar_recepcion" ON "public"."casos_diagnosticos" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])))) WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "casos_crear_recepcion" ON "public"."casos_diagnosticos" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (recepcion_responsable_id = ( SELECT auth.uid() AS uid)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])) AND (estado = 'ingresado'::estado_caso) AND (conclusion_tecnica IS NULL) AND (cerrado_en IS NULL)));
CREATE POLICY "casos_leer_segun_rol" ON "public"."casos_diagnosticos" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND ((( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])) OR ((( SELECT rol_actual() AS rol_actual) = 'mecanico'::rol_taller) AND ( SELECT puede_consultar_caso_diagnostico(casos_diagnosticos.id) AS puede_consultar_caso_diagnostico)))));
CREATE POLICY "catalogo_pids_leer_autenticado" ON "public"."catalogo_pids" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT taller_actual() AS taller_actual) IS NOT NULL));
CREATE POLICY "clientes_actualizar_recepcion" ON "public"."clientes" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])))) WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "clientes_crear_recepcion" ON "public"."clientes" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (creado_por = ( SELECT auth.uid() AS uid)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "clientes_eliminar_administrador" ON "public"."clientes" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'administrador'::rol_taller)));
CREATE POLICY "clientes_leer_mismo_taller" ON "public"."clientes" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((taller_id = ( SELECT taller_actual() AS taller_actual)));
CREATE POLICY "dtc_snapshot_leer_segun_caso" ON "public"."codigos_dtc_snapshot" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM snapshots_diagnostico snapshot
  WHERE ((snapshot.id = codigos_dtc_snapshot.snapshot_id) AND ( SELECT puede_consultar_caso_diagnostico(snapshot.caso_id) AS puede_consultar_caso_diagnostico)))));
CREATE POLICY "mensajes_chatbot_escribir_responsable" ON "public"."mensajes_chatbot" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((( SELECT rol_actual() AS rol_actual) = 'mecanico'::rol_taller) AND (taller_id = ( SELECT taller_actual() AS taller_actual)) AND (tipo_autor = 'usuario'::tipo_autor_chatbot) AND (autor_id = ( SELECT auth.uid() AS uid)) AND (rol_autor = 'mecanico'::rol_taller) AND (EXISTS ( SELECT 1
   FROM casos_diagnosticos caso
  WHERE ((caso.id = mensajes_chatbot.caso_id) AND (caso.taller_id = mensajes_chatbot.taller_id) AND (caso.estado = ANY (ARRAY['asignado'::estado_caso, 'en_revision'::estado_caso, 'diagnosticado'::estado_caso])) AND (EXISTS ( SELECT 1
           FROM asignaciones asignacion
          WHERE ((asignacion.caso_id = caso.id) AND (asignacion.taller_id = caso.taller_id) AND (asignacion.mecanico_id = ( SELECT auth.uid() AS uid)) AND (asignacion.estado = 'activa'::estado_asignacion)))))))));
CREATE POLICY "mensajes_chatbot_leer_segun_caso" ON "public"."mensajes_chatbot" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((( SELECT rol_actual() AS rol_actual) = 'mecanico'::rol_taller) AND (taller_id = ( SELECT taller_actual() AS taller_actual)) AND ( SELECT puede_consultar_caso_diagnostico(mensajes_chatbot.caso_id) AS puede_consultar_caso_diagnostico)));
CREATE POLICY "perfiles_leer_mismo_taller" ON "public"."perfiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((taller_id = ( SELECT taller_actual() AS taller_actual)));
CREATE POLICY "perfiles_leer_propio" ON "public"."perfiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((id = ( SELECT auth.uid() AS uid)) AND ( SELECT sesion_taller_vigente() AS sesion_taller_vigente)));
CREATE POLICY "usuario actualiza su preferencia" ON "public"."preferencias_usuario" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((( SELECT auth.uid() AS uid) = usuario_id) AND (( SELECT taller_actual() AS taller_actual) IS NOT NULL))) WITH CHECK (((( SELECT auth.uid() AS uid) = usuario_id) AND (( SELECT taller_actual() AS taller_actual) IS NOT NULL)));
CREATE POLICY "usuario crea su preferencia" ON "public"."preferencias_usuario" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((( SELECT auth.uid() AS uid) = usuario_id) AND (( SELECT taller_actual() AS taller_actual) IS NOT NULL)));
CREATE POLICY "usuario lee su preferencia" ON "public"."preferencias_usuario" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((( SELECT auth.uid() AS uid) = usuario_id) AND (( SELECT taller_actual() AS taller_actual) IS NOT NULL)));
CREATE POLICY "registros_mediciones_crear_mecanico" ON "public"."registros_mediciones" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (guardado_por = ( SELECT auth.uid() AS uid)) AND (( SELECT rol_actual() AS rol_actual) = 'mecanico'::rol_taller) AND (EXISTS ( SELECT 1
   FROM casos_diagnosticos caso
  WHERE ((caso.id = registros_mediciones.caso_id) AND (caso.taller_id = registros_mediciones.taller_id) AND (caso.estado = 'en_revision'::estado_caso))))));
CREATE POLICY "registros_mediciones_leer_mecanico" ON "public"."registros_mediciones" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'mecanico'::rol_taller) AND ( SELECT puede_consultar_caso_diagnostico(registros_mediciones.caso_id) AS puede_consultar_caso_diagnostico)));
CREATE POLICY "snapshots_leer_segun_caso" ON "public"."snapshots_diagnostico" AS PERMISSIVE FOR SELECT TO "authenticated" USING (( SELECT puede_consultar_caso_diagnostico(snapshots_diagnostico.caso_id) AS puede_consultar_caso_diagnostico));
CREATE POLICY "talleres_actualizar_administrador" ON "public"."talleres" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'administrador'::rol_taller))) WITH CHECK (((id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'administrador'::rol_taller)));
CREATE POLICY "talleres_leer_mismo_taller" ON "public"."talleres" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((id = ( SELECT taller_actual() AS taller_actual)));
CREATE POLICY "valores_snapshot_leer_segun_caso" ON "public"."valores_pid_snapshot" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM snapshots_diagnostico snapshot
  WHERE ((snapshot.id = valores_pid_snapshot.snapshot_id) AND ( SELECT puede_consultar_caso_diagnostico(snapshot.caso_id) AS puede_consultar_caso_diagnostico)))));
CREATE POLICY "vehiculos_actualizar_recepcion" ON "public"."vehiculos" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller])))) WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "vehiculos_crear_recepcion" ON "public"."vehiculos" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (creado_por = ( SELECT auth.uid() AS uid)) AND (( SELECT rol_actual() AS rol_actual) = ANY (ARRAY['administrador'::rol_taller, 'recepcion'::rol_taller]))));
CREATE POLICY "vehiculos_eliminar_administrador" ON "public"."vehiculos" AS PERMISSIVE FOR DELETE TO "authenticated" USING (((taller_id = ( SELECT taller_actual() AS taller_actual)) AND (( SELECT rol_actual() AS rol_actual) = 'administrador'::rol_taller)));
CREATE POLICY "vehiculos_leer_mismo_taller" ON "public"."vehiculos" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((taller_id = ( SELECT taller_actual() AS taller_actual)));

-- 7. permisos de esquemas, tablas y columnas

REVOKE ALL ON SCHEMA "public" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA "public" TO PUBLIC;
GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
REVOKE ALL ON SCHEMA "smartobd_interno" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA "smartobd_interno" TO "service_role";
REVOKE ALL ON TABLE "public"."asignaciones" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."asignaciones" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."asignaciones" TO "service_role";
REVOKE ALL ON TABLE "public"."casos_diagnosticos" FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT ON TABLE "public"."casos_diagnosticos" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."casos_diagnosticos" TO "service_role";
REVOKE ALL ON TABLE "public"."catalogo_pids" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."catalogo_pids" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."catalogo_pids" TO "service_role";
REVOKE ALL ON TABLE "public"."clientes" FROM PUBLIC, anon, authenticated, service_role;
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."clientes" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."clientes" TO "service_role";
REVOKE ALL ON TABLE "public"."codigos_dtc_snapshot" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."codigos_dtc_snapshot" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."codigos_dtc_snapshot" TO "service_role";
REVOKE ALL ON TABLE "public"."mensajes_chatbot" FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT ON TABLE "public"."mensajes_chatbot" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."mensajes_chatbot" TO "service_role";
REVOKE ALL ON TABLE "public"."perfiles" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."perfiles" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."perfiles" TO "service_role";
REVOKE ALL ON TABLE "public"."preferencias_usuario" FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE ON TABLE "public"."preferencias_usuario" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."preferencias_usuario" TO "service_role";
REVOKE ALL ON TABLE "public"."registros_mediciones" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."registros_mediciones" TO "service_role";
REVOKE ALL ON TABLE "public"."snapshots_diagnostico" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."snapshots_diagnostico" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."snapshots_diagnostico" TO "service_role";
REVOKE ALL ON TABLE "public"."talleres" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON TABLE "public"."talleres" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."talleres" TO "service_role";
REVOKE ALL ON TABLE "public"."valores_pid_snapshot" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE "public"."valores_pid_snapshot" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."valores_pid_snapshot" TO "service_role";
REVOKE ALL ON TABLE "public"."vehiculos" FROM PUBLIC, anon, authenticated, service_role;
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "public"."vehiculos" TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."vehiculos" TO "service_role";
REVOKE ALL ON TABLE "smartobd_interno"."cache_getapi" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "smartobd_interno"."cuota_getapi" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "smartobd_interno"."cuota_transcripcion" FROM PUBLIC, anon, authenticated, service_role;
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE "smartobd_interno"."cuota_transcripcion" TO "service_role";
REVOKE ALL ON TABLE "smartobd_interno"."solicitudes_chatbot" FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE ON TABLE "smartobd_interno"."solicitudes_chatbot" TO "service_role";
GRANT INSERT ("caso_id") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("taller_id") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("guardado_por") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("titulo") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("inicio") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("duracion_solicitada_ms") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("duracion_real_ms") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("estado") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("motivo_fin") ON TABLE "public"."registros_mediciones" TO "authenticated";
GRANT INSERT ("series") ON TABLE "public"."registros_mediciones" TO "authenticated";

-- 8. permisos de funciones y tipos

REVOKE ALL ON FUNCTION "public"."actualizar_caso_por_snapshot_ingreso"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."actualizar_caso_por_snapshot_ingreso"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."actualizar_diagnostico_mecanico"(caso_objetivo uuid, estado_nuevo estado_caso, conclusion_nueva text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."actualizar_diagnostico_mecanico"(caso_objetivo uuid, estado_nuevo estado_caso, conclusion_nueva text) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."actualizar_diagnostico_mecanico"(caso_objetivo uuid, estado_nuevo estado_caso, conclusion_nueva text) TO "service_role";
REVOKE ALL ON FUNCTION "public"."actualizar_marca_tiempo"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."actualizar_marca_tiempo"() TO PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."actualizar_marca_tiempo"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."actualizar_marca_tiempo"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."actualizar_marca_tiempo"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."alcance_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."alcance_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."asignar_mecanico_caso"(caso_objetivo uuid, mecanico_objetivo uuid, prioridad_nueva prioridad_caso, nota_nueva text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."asignar_mecanico_caso"(caso_objetivo uuid, mecanico_objetivo uuid, prioridad_nueva prioridad_caso, nota_nueva text) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."asignar_mecanico_caso"(caso_objetivo uuid, mecanico_objetivo uuid, prioridad_nueva prioridad_caso, nota_nueva text) TO "service_role";
REVOKE ALL ON FUNCTION "public"."cerrar_caso_diagnostico"(caso_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."cerrar_caso_diagnostico"(caso_objetivo uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."cerrar_caso_diagnostico"(caso_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."configurar_primer_administrador"(usuario_id uuid, nombre_usuario text, nombre_taller text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."configurar_primer_administrador"(usuario_id uuid, nombre_usuario text, nombre_taller text) TO "service_role";
REVOKE ALL ON FUNCTION "public"."eliminar_registro_prueba"(tipo_objetivo text, registro_objetivo uuid, huella_revisada text, confirmacion text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."eliminar_registro_prueba"(tipo_objetivo text, registro_objetivo uuid, huella_revisada text, confirmacion text) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."eliminar_registro_prueba"(tipo_objetivo text, registro_objetivo uuid, huella_revisada text, confirmacion text) TO "authenticated";
REVOKE ALL ON FUNCTION "public"."finalizar_consulta_getapi"(token_consulta uuid, resultado_consulta jsonb, bloqueo_segundos integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."finalizar_consulta_getapi"(token_consulta uuid, resultado_consulta jsonb, bloqueo_segundos integer) TO "service_role";
REVOKE ALL ON FUNCTION "public"."finalizar_turno_chatbot"(solicitud_id uuid, token_turno uuid, respuesta_nueva text, uso_nuevo jsonb, codigo_fallo text, indeterminado boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."finalizar_turno_chatbot"(solicitud_id uuid, token_turno uuid, respuesta_nueva text, uso_nuevo jsonb, codigo_fallo text, indeterminado boolean) TO "service_role";
REVOKE ALL ON FUNCTION "public"."gestionar_personal_taller"(personal_objetivo uuid, accion text, datos jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."gestionar_personal_taller"(personal_objetivo uuid, accion text, datos jsonb) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."gestionar_personal_taller"(personal_objetivo uuid, accion text, datos jsonb) TO "service_role";
REVOKE ALL ON FUNCTION "public"."guardar_registro_mediciones"(caso_objetivo uuid, inicio_registro timestamp with time zone, duracion_solicitada double precision, duracion_real double precision, estado_registro text, motivo_finalizacion text, series_registro jsonb, titulo_registro text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."guardar_registro_mediciones"(caso_objetivo uuid, inicio_registro timestamp with time zone, duracion_solicitada double precision, duracion_real double precision, estado_registro text, motivo_finalizacion text, series_registro jsonb, titulo_registro text) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."guardar_registro_mediciones"(caso_objetivo uuid, inicio_registro timestamp with time zone, duracion_solicitada double precision, duracion_real double precision, estado_registro text, motivo_finalizacion text, series_registro jsonb, titulo_registro text) TO "service_role";
REVOKE ALL ON FUNCTION "public"."guardar_snapshot_diagnostico"(caso_objetivo uuid, tipo_nuevo tipo_snapshot_diagnostico, estado_nuevo estado_snapshot_diagnostico, motivo_parcial_nuevo motivo_snapshot_parcial, valores_nuevos jsonb, codigos_dtc_nuevos jsonb, resultado_dtc_nuevo jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."guardar_snapshot_diagnostico"(caso_objetivo uuid, tipo_nuevo tipo_snapshot_diagnostico, estado_nuevo estado_snapshot_diagnostico, motivo_parcial_nuevo motivo_snapshot_parcial, valores_nuevos jsonb, codigos_dtc_nuevos jsonb, resultado_dtc_nuevo jsonb) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."guardar_snapshot_diagnostico"(caso_objetivo uuid, tipo_nuevo tipo_snapshot_diagnostico, estado_nuevo estado_snapshot_diagnostico, motivo_parcial_nuevo motivo_snapshot_parcial, valores_nuevos jsonb, codigos_dtc_nuevos jsonb, resultado_dtc_nuevo jsonb) TO "service_role";
REVOKE ALL ON FUNCTION "public"."historial_turno_chatbot"(solicitud_id uuid, token_turno uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."historial_turno_chatbot"(solicitud_id uuid, token_turno uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."impedir_cambio_autoria"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."impedir_cambio_autoria"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."iniciar_revision_caso"(caso_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."iniciar_revision_caso"(caso_objetivo uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."iniciar_revision_caso"(caso_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."iniciar_turno_chatbot"(solicitud_id uuid, token_turno uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."iniciar_turno_chatbot"(solicitud_id uuid, token_turno uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."normalizar_fecha_cierre_caso"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."normalizar_fecha_cierre_caso"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."normalizar_fecha_termino_asignacion"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."normalizar_fecha_termino_asignacion"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."operar_lectura_chatbot"(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, accion text, llamada_id text, ejecucion_objetivo uuid, resultado_nuevo jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."operar_lectura_chatbot"(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, accion text, llamada_id text, ejecucion_objetivo uuid, resultado_nuevo jsonb) TO "service_role";
REVOKE ALL ON FUNCTION "public"."pausar_lectura_chatbot"(solicitud_id uuid, token_turno uuid, continuacion_nueva jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."pausar_lectura_chatbot"(solicitud_id uuid, token_turno uuid, continuacion_nueva jsonb) TO "service_role";
REVOKE ALL ON FUNCTION "public"."previsualizar_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."previsualizar_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."previsualizar_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) TO "authenticated";
REVOKE ALL ON FUNCTION "public"."puede_consultar_caso_diagnostico"(caso_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."puede_consultar_caso_diagnostico"(caso_objetivo uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."puede_consultar_caso_diagnostico"(caso_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."reservar_consulta_getapi"(vin_consulta text, taller_consulta uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."reservar_consulta_getapi"(vin_consulta text, taller_consulta uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."reservar_transcripcion_consulta"(caso_objetivo uuid, autor_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."reservar_transcripcion_consulta"(caso_objetivo uuid, autor_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."reservar_turno_chatbot"(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, contenido_nuevo text, registro_mediciones_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."reservar_turno_chatbot"(solicitud_id uuid, caso_objetivo uuid, autor_objetivo uuid, contenido_nuevo text, registro_mediciones_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "public"."resultado_dtc_snapshot_valido"(resultado jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."resultado_dtc_snapshot_valido"(resultado jsonb) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."resultado_dtc_snapshot_valido"(resultado jsonb) TO "service_role";
REVOKE ALL ON FUNCTION "public"."rol_actual"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."rol_actual"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."rol_actual"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."rol_actual"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."sesion_taller_vigente"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."sesion_taller_vigente"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."sesion_taller_vigente"() TO "service_role";
REVOKE ALL ON FUNCTION "public"."taller_actual"() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "public"."taller_actual"() TO "anon";
GRANT EXECUTE ON FUNCTION "public"."taller_actual"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."taller_actual"() TO "service_role";
REVOKE ALL ON FUNCTION "smartobd_interno"."alcance_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "smartobd_interno"."alcance_eliminacion_prueba"(tipo_objetivo text, registro_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "smartobd_interno"."proteger_campos_getapi"() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION "smartobd_interno"."proteger_caso_cerrado"() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION "smartobd_interno"."proteger_evidencia_caso_cerrado"() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION "smartobd_interno"."validar_autor_chatbot"(caso_objetivo uuid, autor_objetivo uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION "smartobd_interno"."validar_autor_chatbot"(caso_objetivo uuid, autor_objetivo uuid) TO "service_role";
REVOKE ALL ON FUNCTION "smartobd_interno"."validar_recepcion_caso"() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION "smartobd_interno"."validar_registro_mediciones"() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TYPE "public"."estado_asignacion" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."estado_asignacion" TO PUBLIC;
REVOKE ALL ON TYPE "public"."estado_caso" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."estado_caso" TO PUBLIC;
REVOKE ALL ON TYPE "public"."estado_snapshot_diagnostico" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."estado_snapshot_diagnostico" TO PUBLIC;
REVOKE ALL ON TYPE "public"."modo_dtc_snapshot" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."modo_dtc_snapshot" TO PUBLIC;
REVOKE ALL ON TYPE "public"."motivo_snapshot_parcial" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."motivo_snapshot_parcial" TO PUBLIC;
REVOKE ALL ON TYPE "public"."prioridad_caso" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."prioridad_caso" TO PUBLIC;
REVOKE ALL ON TYPE "public"."rol_taller" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."rol_taller" TO PUBLIC;
REVOKE ALL ON TYPE "public"."tipo_autor_chatbot" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."tipo_autor_chatbot" TO PUBLIC;
REVOKE ALL ON TYPE "public"."tipo_snapshot_diagnostico" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."tipo_snapshot_diagnostico" TO PUBLIC;
REVOKE ALL ON TYPE "public"."tipo_valor_pid" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE "public"."tipo_valor_pid" TO PUBLIC;

COMMIT;
