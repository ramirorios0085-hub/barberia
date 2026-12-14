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

notify pgrst, 'reload schema';
