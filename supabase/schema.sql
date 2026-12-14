-- =====================================================================
--  Kairo Studio Barbería · base de datos (Supabase)
--  Pegá TODO este archivo en Supabase → SQL Editor → Run.
--  Se puede volver a correr: no borra datos ni duplica lo cargado.
--
--  ANTES DE CORRER: cambiá el mail de la última sección ("ADMINISTRADORES")
--  por el mail con el que Ramiro va a entrar al panel.
-- =====================================================================

-- ---------- Tablas ----------
create table if not exists public.admins (
  email text primary key
);

create table if not exists public.config (
  clave text primary key,
  valor jsonb not null
);

create table if not exists public.barberos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  apodo text,
  foto_url text,
  telefono text,
  porcentaje numeric not null default 50,     -- % del corte que le corresponde al barbero
  activo boolean not null default true,
  orden int not null default 0,
  creado timestamptz not null default now()
);

create table if not exists public.servicios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  descripcion text,
  duracion int not null default 40,           -- minutos
  precio numeric not null default 0,
  foto_url text,
  cuenta_fidelidad boolean not null default true,  -- suma para el corte gratis
  activo boolean not null default true,
  orden int not null default 0
);
alter table public.servicios add column if not exists precio_efectivo numeric;  -- precio pagando en efectivo (vacío = mismo que precio)

-- Horario semanal: un renglón por franja. dia: 0 domingo … 6 sábado. desde/hasta en minutos (540 = 9:00).
create table if not exists public.horarios (
  id bigserial primary key,
  dia smallint not null check (dia between 0 and 6),
  desde int not null check (desde between 0 and 1440),
  hasta int not null check (hasta between 0 and 1440),
  check (hasta > desde)
);

-- Fechas especiales: feriados, fiestas, días con seña.
-- cerrado = no se trabaja. bloques = horario distinto ese día (ej. [[480,1200]] = 8 a 20); null = horario normal del día.
create table if not exists public.fechas_especiales (
  fecha date primary key,
  cerrado boolean not null default false,
  bloques jsonb,
  requiere_pago boolean not null default false,
  sena_tipo text not null default 'pct' check (sena_tipo in ('pct','monto')),
  sena_valor numeric not null default 50,
  nota text
);

create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  dni text not null unique,
  nombre text not null,
  telefono text,
  token text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
  nota text,
  creado timestamptz not null default now()
);

alter table public.clientes add column if not exists fecha_nacimiento date;   -- para el regalo de cumpleaños

create table if not exists public.turnos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  hora int not null,                 -- minutos desde las 00:00
  duracion int not null,
  barbero_id uuid references public.barberos(id) on delete set null,
  servicio_id uuid references public.servicios(id) on delete set null,
  servicio_nombre text,
  cliente_id uuid references public.clientes(id) on delete set null,
  nombre text,
  telefono text,
  precio numeric not null default 0,
  estado text not null default 'reservado'
    check (estado in ('pendiente_pago','reservado','confirmado','atendido','ausente','cancelado')),
  origen text not null default 'web' check (origen in ('web','panel')),
  requiere_pago boolean not null default false,
  sena numeric not null default 0,
  pago_estado text not null default 'no_requiere'
    check (pago_estado in ('no_requiere','pendiente','aprobado','rechazado')),
  mp_payment_id text,
  gratis boolean not null default false,       -- se usó el corte gratis de la tarjeta
  cobrado numeric,                              -- lo que se cobró en el local
  medio_pago text,
  nota text,
  creado timestamptz not null default now()
);
create index if not exists turnos_fecha_idx on public.turnos (fecha, barbero_id);
create index if not exists turnos_cliente_idx on public.turnos (cliente_id);

-- Sellos extra del Club Kairo que carga Ramiro a mano (ej. el cliente trajo a un amigo).
create table if not exists public.sellos (
  id bigserial primary key,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  motivo text not null default 'referido',
  referido_id uuid references public.clientes(id) on delete set null,   -- a quién trajo
  nota text,
  creado timestamptz not null default now()
);
create index if not exists sellos_cliente_idx on public.sellos (cliente_id);

create table if not exists public.caja (
  id bigserial primary key,
  fecha date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  tipo text not null check (tipo in ('ingreso','egreso')),
  concepto text not null,
  monto numeric not null check (monto >= 0),
  medio text not null default 'efectivo',
  turno_id uuid references public.turnos(id) on delete set null,
  barbero_id uuid references public.barberos(id) on delete set null,
  creado timestamptz not null default now()
);
create index if not exists caja_fecha_idx on public.caja (fecha);

create table if not exists public.gastos (
  id bigserial primary key,
  fecha date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  tipo text not null check (tipo in ('fijo','variable')),
  categoria text,
  concepto text not null,
  monto numeric not null check (monto >= 0),
  pagado boolean not null default true,
  creado timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on public.gastos (fecha);

create table if not exists public.productos (
  id bigserial primary key,
  nombre text not null,
  categoria text,
  stock int not null default 0,
  stock_min int not null default 0,
  costo numeric not null default 0,
  precio numeric not null default 0,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- ---------- Funciones auxiliares ----------
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a
                 where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create or replace function public.hoy_ar() returns date
language sql stable as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

create or replace function public.minuto_ar() returns int
language sql stable as $$
  select (extract(hour from (now() at time zone 'America/Argentina/Buenos_Aires')) * 60
        + extract(minute from (now() at time zone 'America/Argentina/Buenos_Aires')))::int
$$;

-- Franjas de atención de un día, teniendo en cuenta las fechas especiales. Devuelve [[desde,hasta],…]
create or replace function public.bloques_del_dia(f date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare fe public.fechas_especiales;
begin
  select * into fe from public.fechas_especiales where fecha = f;
  if found then
    if fe.cerrado then return '[]'::jsonb; end if;
    if fe.bloques is not null and jsonb_array_length(fe.bloques) > 0 then return fe.bloques; end if;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_array(desde, hasta) order by desde)
                   from public.horarios where dia = extract(dow from f)::int), '[]'::jsonb);
end $$;

-- Un turno "ocupa" lugar salvo que esté cancelado o que sea un pago pendiente que venció.
create or replace function public.turno_activo(t public.turnos) returns boolean
language sql stable as $$
  select t.estado <> 'cancelado'
     and not (t.estado = 'pendiente_pago' and t.pago_estado <> 'aprobado'
              and t.creado < now() - make_interval(mins => coalesce(
                (select (valor ->> 'minutos_pago')::int from public.config where clave = 'turnos'), 20)))
$$;

-- Horarios tomados (sin datos personales) para que la web muestre solo lo libre.
create or replace function public.agenda_publica(desde date, hasta date)
returns table (fecha date, hora int, duracion int, barbero_id uuid)
language sql stable security definer set search_path = public as $$
  select t.fecha, t.hora, t.duracion, t.barbero_id
  from public.turnos t
  where t.fecha between desde and least(hasta, desde + 120) and public.turno_activo(t)
$$;

-- ---------- Reservar desde la web ----------
drop function if exists public.reservar(uuid, uuid, date, int, text, text, text, text);
create or replace function public.reservar(
  p_barbero uuid, p_servicio uuid, p_fecha date, p_hora int,
  p_dni text, p_nombre text, p_telefono text, p_nota text default null, p_nacimiento date default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  s public.servicios; fe public.fechas_especiales; cfg jsonb; sg jsonb;
  v_dni text := regexp_replace(coalesce(p_dni, ''), '\D', '', 'g');
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_nombre text := btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'));
  v_bloques jsonb; v_ok boolean := false; b jsonb;
  v_barbero uuid; v_cliente uuid; v_req boolean := false; v_sena numeric := 0;
  v_tipo text; v_valor numeric; v_id uuid; v_dias int; v_bnombre text;
begin
  if length(v_dni) < 7 or length(v_dni) > 9 then raise exception 'Revisá el DNI: tiene que tener 7 u 8 números.'; end if;
  if length(v_nombre) < 3 or position(' ' in v_nombre) = 0 then raise exception 'Escribí tu nombre y apellido.'; end if;
  if length(v_tel) < 8 or length(v_tel) > 15 then raise exception 'Revisá el número de WhatsApp.'; end if;
  if p_nacimiento is not null and (p_nacimiento > public.hoy_ar() - 365 * 3 or p_nacimiento < date '1920-01-01') then raise exception 'Revisá tu fecha de nacimiento.'; end if;

  select * into s from public.servicios where id = p_servicio and activo;
  if not found then raise exception 'Ese servicio no está disponible.'; end if;

  select valor into cfg from public.config where clave = 'turnos';
  v_dias := coalesce((cfg ->> 'dias_adelante')::int, 45);
  if p_fecha < public.hoy_ar() or p_fecha > public.hoy_ar() + v_dias then raise exception 'Elegí una fecha dentro de los próximos % días.', v_dias; end if;
  if p_fecha = public.hoy_ar() and p_hora <= public.minuto_ar() then raise exception 'Ese horario ya pasó. Elegí otro.'; end if;

  v_bloques := public.bloques_del_dia(p_fecha);
  for b in select * from jsonb_array_elements(v_bloques) loop
    if p_hora >= (b ->> 0)::int and p_hora + s.duracion <= (b ->> 1)::int then v_ok := true; end if;
  end loop;
  if not v_ok then raise exception 'Ese día y horario la barbería no atiende.'; end if;

  -- evita que dos personas tomen el mismo horario al mismo tiempo
  perform pg_advisory_xact_lock(hashtext('kairo-' || p_fecha::text));

  if (select count(*) from public.turnos t join public.clientes c on c.id = t.cliente_id
      where c.dni = v_dni and t.fecha >= public.hoy_ar() and t.estado in ('reservado','confirmado','pendiente_pago')
        and public.turno_activo(t)) >= 2 then
    raise exception 'Ya tenés 2 turnos reservados. Si querés otro, escribinos por WhatsApp.';
  end if;

  select x.id, x.nombre into v_barbero, v_bnombre from public.barberos x
  where x.activo and (p_barbero is null or x.id = p_barbero)
    and not exists (select 1 from public.turnos t
                    where t.barbero_id = x.id and t.fecha = p_fecha and public.turno_activo(t)
                      and t.hora < p_hora + s.duracion and t.hora + t.duracion > p_hora)
    and not exists (select 1 from public.dias_libres l where l.barbero_id = x.id and l.fecha = p_fecha)
  order by (select count(*) from public.turnos t where t.barbero_id = x.id and t.fecha = p_fecha and public.turno_activo(t)), x.orden
  limit 1;
  if v_barbero is null then
    if p_barbero is not null and exists (select 1 from public.dias_libres l where l.barbero_id = p_barbero and l.fecha = p_fecha) then
      raise exception 'Ese día el barbero no trabaja. Elegí otro día o "El que esté libre".';
    end if;
    raise exception 'Ese horario se acaba de ocupar. Elegí otro, por favor.';
  end if;

  insert into public.clientes (dni, nombre, telefono, fecha_nacimiento) values (v_dni, v_nombre, v_tel, p_nacimiento)
  on conflict (dni) do update set telefono = coalesce(public.clientes.telefono, excluded.telefono),
    fecha_nacimiento = coalesce(public.clientes.fecha_nacimiento, excluded.fecha_nacimiento)
  returning id into v_cliente;

  -- ¿Este día pide seña por Mercado Pago?
  select * into fe from public.fechas_especiales where fecha = p_fecha;
  select valor into sg from public.config where clave = 'sena_general';
  if found and fe.requiere_pago then
    v_req := true; v_tipo := fe.sena_tipo; v_valor := fe.sena_valor;
  elsif coalesce((sg ->> 'activa')::boolean, false) then
    v_req := true; v_tipo := coalesce(sg ->> 'tipo', 'pct'); v_valor := coalesce((sg ->> 'valor')::numeric, 50);
  end if;
  if v_req then
    v_sena := case when v_tipo = 'monto' then least(v_valor, s.precio) else round(s.precio * v_valor / 100) end;
    if v_sena <= 0 then v_req := false; v_sena := 0; end if;
  end if;

  insert into public.turnos (fecha, hora, duracion, barbero_id, servicio_id, servicio_nombre, cliente_id, nombre, telefono,
                             precio, estado, origen, requiere_pago, sena, pago_estado, nota)
  values (p_fecha, p_hora, s.duracion, v_barbero, s.id, s.nombre, v_cliente, v_nombre, v_tel,
          s.precio, case when v_req then 'pendiente_pago' else 'reservado' end, 'web', v_req, v_sena,
          case when v_req then 'pendiente' else 'no_requiere' end, nullif(btrim(coalesce(p_nota, '')), ''))
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'barbero', v_bnombre, 'barbero_id', v_barbero, 'fecha', p_fecha, 'hora', p_hora,
    'duracion', s.duracion, 'servicio', s.nombre, 'precio', s.precio, 'requiere_pago', v_req, 'sena', v_sena);
end $$;

-- Datos de un turno para la pantalla de confirmación (el id es imposible de adivinar).
create or replace function public.turno_publico(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'fecha', t.fecha, 'hora', t.hora, 'duracion', t.duracion,
    'servicio', t.servicio_nombre, 'barbero', b.nombre, 'precio', t.precio, 'nombre', t.nombre,
    'estado', t.estado, 'requiere_pago', t.requiere_pago, 'sena', t.sena, 'pago_estado', t.pago_estado,
    'vencido', not public.turno_activo(t))
  from public.turnos t left join public.barberos b on b.id = t.barbero_id where t.id = p_id
$$;

-- Estado de la tarjeta del Club Kairo de un cliente. Recorre sellos y canjes en orden:
-- cada sello vale "vence_dias" días (0 = no vence); al completar la tarjeta se gana el premio y arranca otra.
create or replace function public.club_estado(p_cliente uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb; meta int; vence int; e record; st date[] := '{}'; disp int := 0; n int;
begin
  select valor into cfg from public.config where clave = 'fidelidad';
  meta := greatest(coalesce((cfg ->> 'cortes')::int, 6), 1);
  vence := greatest(coalesce((cfg ->> 'vence_dias')::int, 0), 0);
  for e in
    select t.fecha as f, case when t.gratis then 'canje' else 'sello' end as k
    from public.turnos t left join public.servicios s on s.id = t.servicio_id
    where t.cliente_id = p_cliente and t.estado = 'atendido' and (t.gratis or coalesce(s.cuenta_fidelidad, true))
    union all
    select (x.creado at time zone 'America/Argentina/Buenos_Aires')::date, 'sello' from public.sellos x where x.cliente_id = p_cliente
    order by 1, 2 desc
  loop
    if vence > 0 then st := array(select d from unnest(st) d where d > e.f - vence); end if;
    if e.k = 'sello' then
      st := st || e.f;
      if coalesce(array_length(st, 1), 0) >= meta then disp := disp + 1; st := '{}'; end if;
    else
      disp := greatest(disp - 1, 0);
    end if;
  end loop;
  if vence > 0 then st := array(select d from unnest(st) d where d > public.hoy_ar() - vence); end if;
  n := coalesce(array_length(st, 1), 0);
  return jsonb_build_object('sellos', n, 'disp', disp, 'meta', meta, 'vence_dias', vence,
    'vence_el', case when vence > 0 and n > 0 then (select min(d) from unnest(st) d) + vence end);
end $$;

-- Tarjeta de fidelidad del cliente (link con token / QR).
create or replace function public.tarjeta(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.clientes; cfg jsonb; club jsonb; cortes int; extra int; prox jsonb; visitas jsonb;
begin
  select * into c from public.clientes where token = p_token;
  if not found then return null; end if;
  select valor into cfg from public.config where clave = 'fidelidad';
  club := public.club_estado(c.id);
  select count(*) filter (where not t.gratis and coalesce(s.cuenta_fidelidad, true)) into cortes
  from public.turnos t left join public.servicios s on s.id = t.servicio_id
  where t.cliente_id = c.id and t.estado = 'atendido';
  select count(*) into extra from public.sellos where cliente_id = c.id;
  select jsonb_agg(v order by v ->> 'fecha' desc) into visitas from (
    select jsonb_build_object('fecha', t.fecha, 'servicio', t.servicio_nombre, 'gratis', t.gratis) v
    from public.turnos t where t.cliente_id = c.id and t.estado = 'atendido'
    order by t.fecha desc limit 12) q;
  select jsonb_build_object('fecha', t.fecha, 'hora', t.hora, 'servicio', t.servicio_nombre) into prox
  from public.turnos t where t.cliente_id = c.id and t.fecha >= public.hoy_ar()
    and t.estado in ('reservado','confirmado') order by t.fecha, t.hora limit 1;
  return jsonb_build_object('nombre', split_part(c.nombre, ' ', 1), 'meta', (club ->> 'meta')::int,
    'sellos', (club ->> 'sellos')::int, 'cortes', cortes, 'referidos', extra,
    'gratis', (club ->> 'disp')::int, 'vence_dias', (club ->> 'vence_dias')::int, 'vence_el', club ->> 'vence_el',
    'premio', coalesce(nullif(cfg ->> 'premio', ''), 'Corte gratis'), 'hitos', coalesce(cfg -> 'hitos', '[]'::jsonb),
    'visitas', coalesce(visitas, '[]'::jsonb), 'proximo', prox,
    'cumple', c.fecha_nacimiento is not null and extract(month from c.fecha_nacimiento) = extract(month from public.hoy_ar()),
    'regalo', (select valor ->> 'regalo' from public.config where clave = 'cumpleanos' and coalesce((valor ->> 'activo')::boolean, true)));
end $$;

-- Lo llama solo el servidor (api/mp-webhook) cuando Mercado Pago aprueba el pago de la seña.
create or replace function public.confirmar_pago(p_turno uuid, p_payment text, p_monto numeric, p_estado text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.turnos;
begin
  select * into t from public.turnos where id = p_turno for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'turno inexistente'); end if;
  if t.pago_estado = 'aprobado' then return jsonb_build_object('ok', true, 'ya', true); end if;
  if p_estado = 'approved' then
    update public.turnos set pago_estado = 'aprobado', mp_payment_id = p_payment,
      estado = case when estado in ('pendiente_pago','cancelado') then 'confirmado' else estado end,
      nota = case when not public.turno_activo(t) then concat_ws(' · ', nota, 'Seña aprobada después de vencida la reserva: revisar el horario') else nota end
    where id = p_turno;
    insert into public.caja (fecha, tipo, concepto, monto, medio, turno_id, barbero_id)
    values (public.hoy_ar(), 'ingreso', 'Seña turno ' || coalesce(t.nombre, ''), p_monto, 'mercadopago', t.id, t.barbero_id);
  elsif p_estado in ('rejected','cancelled') then
    update public.turnos set pago_estado = 'rechazado', mp_payment_id = p_payment where id = p_turno;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Avisos por Telegram (para Ramiro y los barberos) ----------
alter table public.turnos add column if not exists avisado boolean not null default false;

-- Telegram conectados al panel. barbero_id null = recibe todos los turnos.
create table if not exists public.telegram_chats (
  chat_id bigint primary key,
  nombre text,
  barbero_id uuid references public.barberos(id) on delete set null,
  creado timestamptz not null default now()
);
-- Ajustes que no tiene que ver nadie de afuera (código para conectar Telegram, último resumen enviado…)
create table if not exists public.ajustes_privados (
  clave text primary key,
  valor jsonb not null
);

-- Lo llama solo el servidor: marca el turno como avisado (una sola vez) y devuelve los datos para el aviso.
create or replace function public.marcar_avisado(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t public.turnos; b public.barberos;
begin
  update public.turnos set avisado = true
  where id = p_id and not avisado and estado <> 'cancelado' and (not requiere_pago or pago_estado = 'aprobado')
  returning * into t;
  if not found then return null; end if;
  select * into b from public.barberos where id = t.barbero_id;
  return jsonb_build_object('id', t.id, 'fecha', t.fecha, 'hora', t.hora, 'duracion', t.duracion, 'servicio', t.servicio_nombre,
    'barbero', b.nombre, 'barbero_id', t.barbero_id, 'nombre', t.nombre, 'telefono', t.telefono, 'nota', t.nota, 'precio', t.precio,
    'requiere_pago', t.requiere_pago, 'sena', t.sena, 'pago_estado', t.pago_estado, 'origen', t.origen,
    'visitas', (select count(*) from public.turnos x where x.cliente_id = t.cliente_id and x.estado = 'atendido'));
end $$;

-- Lo llama solo el servidor a la mañana: turnos del día, cumpleaños y stock bajo.
create or replace function public.resumen_diario(p_fecha date) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'turnos', coalesce((select jsonb_agg(jsonb_build_object('hora', t.hora, 'nombre', t.nombre, 'servicio', t.servicio_nombre, 'barbero_id', t.barbero_id,
        'telefono', t.telefono, 'sena', case when t.pago_estado = 'aprobado' then t.sena else 0 end) order by t.hora)
      from public.turnos t where t.fecha = p_fecha and t.estado in ('reservado','confirmado','pendiente_pago')
        and (t.estado <> 'pendiente_pago' or t.pago_estado = 'aprobado')), '[]'::jsonb),
    'cumples', coalesce((select jsonb_agg(jsonb_build_object('nombre', c.nombre, 'telefono', c.telefono))
      from public.clientes c where c.fecha_nacimiento is not null
        and extract(month from c.fecha_nacimiento) = extract(month from p_fecha) and extract(day from c.fecha_nacimiento) = extract(day from p_fecha)), '[]'::jsonb),
    'stock', coalesce((select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'stock', p.stock))
      from public.productos p where p.activo and p.stock <= p.stock_min), '[]'::jsonb),
    'barberos', coalesce((select jsonb_object_agg(b.id, b.nombre) from public.barberos b), '{}'::jsonb))
$$;

-- Resumen por cliente para el panel (visitas, última vez, fidelidad).
create or replace view public.clientes_resumen with (security_invoker = true) as
select b.*, (z.j ->> 'sellos')::int as club_sellos, (z.j ->> 'disp')::int as club_disp, (z.j ->> 'vence_el')::date as club_vence
from (
select c.id, c.dni, c.nombre, c.telefono, c.token, c.nota, c.creado,
  count(t.id) filter (where t.estado = 'atendido') as visitas,
  count(t.id) filter (where t.estado = 'atendido' and not t.gratis and coalesce(s.cuenta_fidelidad, true))
    + coalesce((select count(*) from public.sellos x where x.cliente_id = c.id), 0) as validos,
  count(t.id) filter (where t.estado = 'atendido' and t.gratis) as gratis_usados,
  count(t.id) filter (where t.estado = 'ausente') as ausencias,
  max(t.fecha) filter (where t.estado = 'atendido') as ultima,
  min(t.fecha) filter (where t.estado = 'atendido') as primera,
  coalesce((select count(*) from public.sellos x where x.cliente_id = c.id), 0) as referidos,
  c.fecha_nacimiento
from public.clientes c
left join public.turnos t on t.cliente_id = c.id
left join public.servicios s on s.id = t.servicio_id
group by c.id
) b cross join lateral (select public.club_estado(b.id) as j) z;

-- ---------- Seguridad (RLS) ----------
alter table public.admins enable row level security;
alter table public.config enable row level security;
alter table public.barberos enable row level security;
alter table public.servicios enable row level security;
alter table public.horarios enable row level security;
alter table public.fechas_especiales enable row level security;
alter table public.clientes enable row level security;
alter table public.turnos enable row level security;
alter table public.caja enable row level security;
alter table public.gastos enable row level security;
alter table public.productos enable row level security;
alter table public.sellos enable row level security;
alter table public.telegram_chats enable row level security;
alter table public.ajustes_privados enable row level security;

do $$
declare tb text;
begin
  -- lectura pública de lo que muestra la web
  foreach tb in array array['config','barberos','servicios','horarios','fechas_especiales'] loop
    execute format('drop policy if exists "lectura publica" on public.%I', tb);
    execute format('create policy "lectura publica" on public.%I for select to anon, authenticated using (true)', tb);
  end loop;
  -- el resto, solo el administrador logueado
  foreach tb in array array['admins','config','barberos','servicios','horarios','fechas_especiales','clientes','turnos','caja','gastos','productos','sellos','telegram_chats','ajustes_privados'] loop
    execute format('drop policy if exists "admin total" on public.%I', tb);
    execute format('create policy "admin total" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', tb);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select on public.config, public.barberos, public.servicios, public.horarios, public.fechas_especiales to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.clientes_resumen to authenticated;
revoke all on function public.club_estado(uuid) from public, anon;
grant execute on function public.club_estado(uuid) to authenticated;

revoke all on function public.confirmar_pago(uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.confirmar_pago(uuid, text, numeric, text) to service_role;
revoke all on function public.marcar_avisado(uuid) from public, anon, authenticated;
revoke all on function public.resumen_diario(date) from public, anon, authenticated;
grant execute on function public.marcar_avisado(uuid), public.resumen_diario(date) to service_role;
grant execute on function public.es_admin(), public.bloques_del_dia(date), public.agenda_publica(date, date),
  public.reservar(uuid, uuid, date, int, text, text, text, text, date), public.turno_publico(uuid), public.tarjeta(text)
  to anon, authenticated;

-- ---------- Barberos con usuario propio, días libres y registro de actividad ----------
-- Cada barbero puede entrar al panel con su mail: ve su agenda, sus días libres y sus clientes.
-- Ramiro (admins) sigue viendo todo y puede auditar lo que hace cada uno.
create table if not exists public.barberos_usuarios (
  email text primary key,
  barbero_id uuid not null unique references public.barberos(id) on delete cascade,
  user_id uuid,
  creado timestamptz not null default now()
);

-- Días que un barbero no trabaja: ese día no aparece en el turnero para él.
create table if not exists public.dias_libres (
  barbero_id uuid not null references public.barberos(id) on delete cascade,
  fecha date not null,
  nota text,
  creado timestamptz not null default now(),
  primary key (barbero_id, fecha)
);

-- Lo que hace cada barbero desde su usuario (Ramiro lo ve en Barberos → Actividad).
create table if not exists public.actividad (
  id bigserial primary key,
  creado timestamptz not null default now(),
  email text,
  barbero_id uuid references public.barberos(id) on delete cascade,
  accion text not null,
  detalle text,
  turno_id uuid
);
create index if not exists actividad_barbero_idx on public.actividad (barbero_id, creado desc);

alter table public.turnos add column if not exists recordado timestamptz;  -- cuándo se le mandó el recordatorio por WhatsApp

-- Barbero del usuario logueado (null si no es barbero)
create or replace function public.mi_barbero() returns uuid
language sql stable security definer set search_path = public as $$
  select u.barbero_id from public.barberos_usuarios u
  where lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1;
$$;

-- Clientes de un barbero (los que reservaron o se atendieron con él), con el resumen completo del Club Kairo.
create or replace function public.mis_clientes(p_barbero uuid default null) returns setof public.clientes_resumen
language sql stable security definer set search_path = public as $$
  select r.* from public.clientes_resumen r
  where exists (select 1 from public.turnos t where t.cliente_id = r.id
                  and t.barbero_id = case when public.es_admin() then p_barbero else public.mi_barbero() end)
$$;

-- Resumen de un cliente para el barbero (solo si es cliente suyo)
create or replace function public.resumen_cliente(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(r) from public.clientes_resumen r
  where r.id = p_id and (public.es_admin() or exists (select 1 from public.turnos t where t.cliente_id = r.id and t.barbero_id = public.mi_barbero()))
$$;

-- Busca un cliente por DNI y, si se pasa el nombre, lo crea si no existe (para el turno rápido del barbero).
create or replace function public.cliente_dni(p_dni text, p_nombre text default null, p_tel text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_dni text := regexp_replace(coalesce(p_dni, ''), '\D', '', 'g');
        v_tel text := nullif(regexp_replace(coalesce(p_tel, ''), '\D', '', 'g'), '');
        c public.clientes; r jsonb;
begin
  if not public.es_admin() and public.mi_barbero() is null then raise exception 'Sin permiso'; end if;
  if length(v_dni) < 7 or length(v_dni) > 9 then return null; end if;
  select * into c from public.clientes where dni = v_dni;
  if not found then
    if length(btrim(coalesce(p_nombre, ''))) < 2 then return null; end if;
    insert into public.clientes (dni, nombre, telefono) values (v_dni, btrim(regexp_replace(p_nombre, '\s+', ' ', 'g')), v_tel) returning * into c;
  elsif v_tel is not null and c.telefono is distinct from v_tel and p_nombre is not null then
    update public.clientes set telefono = v_tel where id = c.id returning * into c;
  end if;
  select to_jsonb(x) into r from public.clientes_resumen x where x.id = c.id;
  return r;
end $$;

-- El barbero no cobra ni toca la plata: eso queda para Ramiro.
create or replace function public.turnos_control_barbero() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.mi_barbero() is null or public.es_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if new.estado = 'atendido' or new.cobrado is not null or new.gratis then raise exception 'Los cobros los registra Ramiro.'; end if;
  elsif (new.estado = 'atendido' and old.estado is distinct from 'atendido') or new.cobrado is distinct from old.cobrado
     or new.medio_pago is distinct from old.medio_pago or new.gratis is distinct from old.gratis
     or new.pago_estado is distinct from old.pago_estado or new.sena is distinct from old.sena then
    raise exception 'Los cobros los registra Ramiro.';
  end if;
  return new;
end $$;
drop trigger if exists turnos_control_barbero on public.turnos;
create trigger turnos_control_barbero before insert or update on public.turnos
  for each row execute function public.turnos_control_barbero();

-- Registro de actividad de los barberos (lo que hace Ramiro no se registra)
create or replace function public.registrar_actividad() returns trigger
language plpgsql security definer set search_path = public as $$
declare b uuid := public.mi_barbero(); acc text; det text;
  f date; h int; nom text; svc text; tid uuid;
begin
  if b is null or public.es_admin() then return null; end if;
  if tg_table_name = 'turnos' then
    if tg_op = 'DELETE' then f := old.fecha; h := old.hora; nom := old.nombre; svc := old.servicio_nombre; tid := old.id;
    else f := new.fecha; h := new.hora; nom := new.nombre; svc := new.servicio_nombre; tid := new.id; end if;
    acc := case when tg_op = 'INSERT' then 'Agendó un turno'
                when tg_op = 'DELETE' then 'Borró un turno'
                when new.estado is distinct from old.estado then
                  case new.estado when 'cancelado' then 'Canceló un turno' when 'ausente' then 'Marcó que no vino'
                                  when 'confirmado' then case when old.estado in ('cancelado','ausente') then 'Volvió a activar un turno' else 'Confirmó un turno' end
                                  else 'Cambió un turno a ' || new.estado end
                when new.fecha is distinct from old.fecha or new.hora is distinct from old.hora then 'Movió un turno'
                when new.recordado is distinct from old.recordado then 'Le mandó el recordatorio'
                else 'Editó un turno' end;
    det := coalesce(nom, 'Sin nombre') || ' · ' || to_char(f, 'DD/MM') || ' ' || (h / 60) || ':' || lpad((h % 60)::text, 2, '0') || coalesce(' · ' || svc, '');
    if tg_op = 'UPDATE' and (new.fecha is distinct from old.fecha or new.hora is distinct from old.hora) then
      det := det || ' (antes ' || to_char(old.fecha, 'DD/MM') || ' ' || (old.hora / 60) || ':' || lpad((old.hora % 60)::text, 2, '0') || ')';
    end if;
  elsif tg_table_name = 'dias_libres' then
    if tg_op = 'DELETE' then acc := 'Volvió a habilitar un día'; det := to_char(old.fecha, 'DD/MM');
    else acc := 'Marcó un día libre'; det := to_char(new.fecha, 'DD/MM') || coalesce(' · ' || new.nota, ''); end if;
  elsif tg_table_name = 'clientes' then
    acc := 'Editó los datos de un cliente'; det := new.nombre;
  else return null; end if;
  insert into public.actividad (email, barbero_id, accion, detalle, turno_id) values (auth.jwt() ->> 'email', b, acc, det, tid);
  return null;
end $$;
drop trigger if exists actividad_turnos on public.turnos;
create trigger actividad_turnos after insert or update or delete on public.turnos for each row execute function public.registrar_actividad();
drop trigger if exists actividad_dias on public.dias_libres;
create trigger actividad_dias after insert or delete on public.dias_libres for each row execute function public.registrar_actividad();
drop trigger if exists actividad_clientes on public.clientes;
create trigger actividad_clientes after update on public.clientes for each row execute function public.registrar_actividad();

-- Permisos
alter table public.barberos_usuarios enable row level security;
alter table public.dias_libres enable row level security;
alter table public.actividad enable row level security;
do $$
declare tb text;
begin
  foreach tb in array array['barberos_usuarios','dias_libres','actividad'] loop
    execute format('drop policy if exists "admin total" on public.%I', tb);
    execute format('create policy "admin total" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', tb);
  end loop;
end $$;
drop policy if exists "lectura publica" on public.dias_libres;
create policy "lectura publica" on public.dias_libres for select to anon, authenticated using (true);
drop policy if exists "barbero sus dias" on public.dias_libres;
create policy "barbero sus dias" on public.dias_libres for all to authenticated
  using (barbero_id = public.mi_barbero()) with check (barbero_id = public.mi_barbero());
drop policy if exists "barbero sus turnos" on public.turnos;
create policy "barbero sus turnos" on public.turnos for select to authenticated using (barbero_id = public.mi_barbero());
drop policy if exists "barbero agenda" on public.turnos;
create policy "barbero agenda" on public.turnos for insert to authenticated with check (barbero_id = public.mi_barbero() and origen = 'panel');
drop policy if exists "barbero edita" on public.turnos;
create policy "barbero edita" on public.turnos for update to authenticated
  using (barbero_id = public.mi_barbero()) with check (barbero_id = public.mi_barbero());
drop policy if exists "barbero sus clientes" on public.clientes;
create policy "barbero sus clientes" on public.clientes for select to authenticated
  using (exists (select 1 from public.turnos t where t.cliente_id = clientes.id and t.barbero_id = public.mi_barbero()));
drop policy if exists "barbero edita clientes" on public.clientes;
create policy "barbero edita clientes" on public.clientes for update to authenticated
  using (exists (select 1 from public.turnos t where t.cliente_id = clientes.id and t.barbero_id = public.mi_barbero()))
  with check (exists (select 1 from public.turnos t where t.cliente_id = clientes.id and t.barbero_id = public.mi_barbero()));

grant select, insert, update, delete on public.barberos_usuarios, public.dias_libres, public.actividad to authenticated;
grant usage, select on sequence public.actividad_id_seq to authenticated;
revoke select on public.dias_libres from anon;   -- Supabase da lectura completa por defecto: la web solo ve quién y qué día, no el motivo
grant select (barbero_id, fecha) on public.dias_libres to anon;
revoke all on function public.mi_barbero(), public.mis_clientes(uuid), public.resumen_cliente(uuid), public.cliente_dni(text, text, text) from public, anon;
grant execute on function public.mi_barbero(), public.mis_clientes(uuid), public.resumen_cliente(uuid), public.cliente_dni(text, text, text) to authenticated;

-- Mensajes: recordatorios de turnos enviados y recordatorios para el equipo (llegan por Telegram cada mañana).
alter table public.turnos add column if not exists recordado timestamptz;
create table if not exists public.recordatorios (
  id bigserial primary key,
  texto text not null,
  fecha date not null,
  repetir text not null default 'no' check (repetir in ('no','semana','mes')),
  hecho boolean not null default false,
  barbero_id uuid references public.barberos(id) on delete cascade,   -- null = para Ramiro (todos los Telegram generales)
  creado timestamptz not null default now()
);
create index if not exists recordatorios_fecha_idx on public.recordatorios (hecho, fecha);
alter table public.recordatorios enable row level security;
drop policy if exists "admin total" on public.recordatorios;
create policy "admin total" on public.recordatorios for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, insert, update, delete on public.recordatorios to authenticated;
grant usage, select on sequence public.recordatorios_id_seq to authenticated;

-- ---------- Fotos (barberos y servicios) ----------
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', true) on conflict (id) do nothing;
drop policy if exists "fotos admin sube" on storage.objects;
drop policy if exists "fotos admin cambia" on storage.objects;
drop policy if exists "fotos admin borra" on storage.objects;
create policy "fotos admin sube" on storage.objects for insert to authenticated with check (bucket_id = 'fotos' and public.es_admin());
create policy "fotos admin cambia" on storage.objects for update to authenticated using (bucket_id = 'fotos' and public.es_admin());
create policy "fotos admin borra" on storage.objects for delete to authenticated using (bucket_id = 'fotos' and public.es_admin());

-- ---------- Datos iniciales (solo si está vacío) ----------
insert into public.config (clave, valor) values
  ('negocio', '{"nombre":"Kairo Studio Barbería","whatsapp":"5493329664453","direccion":"Av. San Martín 1846","ciudad":"Baradero","instagram":"morri.barber"}'),
  ('fidelidad', '{"cortes":6}'),
  ('sena_general', '{"activa":false,"tipo":"pct","valor":50}'),
  ('turnos', '{"paso":20,"dias_adelante":45,"minutos_pago":20}'),
  ('cumpleanos', '{"activo":true,"regalo":"un corte gratis"}')
on conflict (clave) do nothing;

insert into public.barberos (nombre, apodo, porcentaje, orden)
select * from (values ('Ramiro Rios', 'Morri', 100, 1), ('Fabricio Rios', null, 50, 2)) v(nombre, apodo, porcentaje, orden)
where not exists (select 1 from public.barberos);

insert into public.servicios (nombre, descripcion, duracion, precio, foto_url, cuenta_fidelidad, orden)
select * from (values
  ('Corte', 'Fade, taper, clásico o texturizado. Terminación a navaja y peinado.', 40, 12000, '/img/servicios/corte.webp', true, 1),
  ('Corte + Barba', 'Corte a elección más perfilado de barba con navaja.', 60, 15000, '/img/servicios/corte-barba.webp', true, 2),
  ('Barba', 'Rebaje, perfilado y contorno a navaja.', 20, 6000, '/img/servicios/barba.webp', false, 3)
) v(nombre, descripcion, duracion, precio, foto_url, cuenta_fidelidad, orden)
where not exists (select 1 from public.servicios);

-- Martes a jueves 9 a 12 y 15 a 20:20 · viernes y sábado 9 a 12 y 14:20 a 21
insert into public.horarios (dia, desde, hasta)
select * from (values (2,540,720),(2,900,1220),(3,540,720),(3,900,1220),(4,540,720),(4,900,1220),
                      (5,540,720),(5,860,1260),(6,540,720),(6,860,1260)) v(dia, desde, hasta)
where not exists (select 1 from public.horarios);

-- Fiestas: lunes 21 y 28 abierto con horario de martes a jueves; 22-24 y 29-31 de 8 a 20; 25/12 y 1/1 cerrado
insert into public.fechas_especiales (fecha, cerrado, bloques, nota) values
  ('2026-12-21', false, '[[540,720],[900,1220]]', 'Lunes de fiestas: abierto'),
  ('2026-12-22', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2026-12-23', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2026-12-24', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2026-12-25', true,  null, 'Navidad: cerrado'),
  ('2026-12-28', false, '[[540,720],[900,1220]]', 'Lunes de fiestas: abierto'),
  ('2026-12-29', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2026-12-30', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2026-12-31', false, '[[480,1200]]', 'Fiestas: 8 a 20 h'),
  ('2027-01-01', true,  null, 'Año nuevo: cerrado')
on conflict (fecha) do nothing;

-- ---------- ADMINISTRADORES ----------
-- Cambiá este mail por el de Ramiro (el mismo con el que lo vas a invitar en Authentication → Users).
insert into public.admins (email) values ('CAMBIAR-POR-EL-MAIL-DE-RAMIRO@gmail.com') on conflict do nothing;
