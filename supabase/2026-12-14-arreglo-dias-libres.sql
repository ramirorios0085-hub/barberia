-- 14/12/2026 · Arreglo: la web solo puede ver quién y qué día no trabaja, nunca el motivo.
revoke select on public.dias_libres from anon;
grant select (barbero_id, fecha) on public.dias_libres to anon;
notify pgrst, 'reload schema';
