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
