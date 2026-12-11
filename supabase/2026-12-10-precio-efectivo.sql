-- Kairo · 10/12/2026: precio en efectivo por servicio.
-- "precio" queda como precio por transferencia / Mercado Pago / tarjeta (y la seña se calcula sobre ese).
-- "precio_efectivo" es opcional: si está vacío, en efectivo se cobra lo mismo.
alter table public.servicios add column if not exists precio_efectivo numeric;
notify pgrst, 'reload schema';
