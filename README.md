# Kairo Studio Barbería · barberiakairo.com.ar

Web con turnos online, panel de administración y Club Kairo (fidelización). Desarrollado por Potenciapp.

- `index.html` · inicio · `reservar/` reservas paso a paso · `cliente/?t=…` tarjeta del Club Kairo · `panel/` administración
- `api/` funciones de Vercel (avisos, señas por transferencia, accesos de barberos) · `supabase/schema.sql` base de datos

## Variables de entorno (Vercel → Settings → Environment Variables)
- `SUPABASE_SECRET_KEY` · clave secreta de Supabase (Project Settings → API Keys)
- `TELEGRAM_BOT_TOKEN` · token del bot de avisos (lo da @BotFather en Telegram)

Las claves nunca van en el código.

## Avisos por Telegram
Turno nuevo al instante (`api/aviso.js`, y cuando un cliente avisa que transfirió la seña) y resumen de cada mañana (`api/resumen.js`, Vercel Cron 8 a 9 h). Se conecta cada Telegram desde Panel → Mensajes → Telegram. WhatsApp lo manda Ramiro a mano con los botones del panel y del aviso.
