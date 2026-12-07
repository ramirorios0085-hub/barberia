# Kairo Studio Barbería · barberiakairo.com.ar

Web con turnos online, panel de administración y Club Kairo (fidelización). Desarrollado por Potenciapp.

- `index.html` · inicio · `reservar/` reservas paso a paso · `cliente/?t=…` tarjeta del Club Kairo · `panel/` administración
- `api/` funciones de Vercel para Mercado Pago (seña) · `supabase/schema.sql` base de datos

## Variables de entorno (Vercel → Settings → Environment Variables)
- `SUPABASE_SECRET_KEY` · clave secreta de Supabase (Project Settings → API Keys)
- `MP_ACCESS_TOKEN` · Access Token de producción de Mercado Pago

Las claves nunca van en el código.
