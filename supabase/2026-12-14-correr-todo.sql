-- 14/12/2026 · TODO JUNTO: barberos con usuario + Club Kairo + Mensajes.
-- Pegá TODO este archivo en Supabase → SQL Editor → Run. Se puede correr más de una vez sin romper nada.


-- ===================== 2026-12-14-barberos-usuarios.sql =====================
-- 14/12/2026 · Barberos con usuario propio, días libres y registro de actividad.
-- Pegá TODO en Supabase → SQL Editor → Run. Se puede correr más de una vez.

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

-- La reserva web saltea al barbero que ese día no trabaja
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
grant execute on function public.reservar(uuid, uuid, date, int, text, text, text, text, date) to anon, authenticated;


-- ===================== 2026-12-14-club-kairo.sql =====================
-- 14/12/2026 · Club Kairo: vencimiento de sellos y premios configurables desde el panel.
-- Pegá TODO en Supabase → SQL Editor → Run (después del de barberos). Se puede correr más de una vez.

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
grant select on public.clientes_resumen to authenticated;
revoke all on function public.club_estado(uuid) from public, anon;
grant execute on function public.club_estado(uuid) to authenticated;


-- ===================== 2026-12-14-mensajes.sql =====================
-- 14/12/2026 · Sección Mensajes del panel. Pegá TODO en Supabase → SQL Editor → Run. Se puede correr más de una vez.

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


notify pgrst, 'reload schema';
