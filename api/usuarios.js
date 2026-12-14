// Accesos al panel para los barberos (solo administradores logueados).
// accion "crear": crea el usuario (mail + contraseña provisoria) y lo vincula al barbero
// accion "clave": le pone una contraseña provisoria nueva · accion "quitar": le saca el acceso
const { tabla, esAdmin, body, UUID } = require('./_lib');
const SB_URL = process.env.SUPABASE_URL || 'https://hecmwnyfrsrqayzjzpje.supabase.co';

async function auth(path, method, datos) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('Falta configurar SUPABASE_SECRET_KEY en Vercel');
  const r = await fetch(`${SB_URL}/auth/v1/admin/${path}`, {
    method, headers: { apikey: key, 'Content-Type': 'application/json' }, body: datos ? JSON.stringify(datos) : undefined
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    if (!(await esAdmin(req))) return res.status(401).json({ error: 'Solo el administrador puede manejar los accesos' });
    const { accion, barbero_id, email, password } = body(req);
    if (!UUID.test(String(barbero_id || ''))) return res.status(400).json({ error: 'Barbero inválido' });
    const [actual] = await tabla(`barberos_usuarios?barbero_id=eq.${barbero_id}&select=*`);

    if (accion === 'quitar') {
      await tabla(`barberos_usuarios?barbero_id=eq.${barbero_id}`, { method: 'DELETE' });
      return res.status(200).json({ ok: true });
    }
    if (String(password || '').length < 8) return res.status(400).json({ error: 'La contraseña tiene que tener al menos 8 caracteres' });

    if (accion === 'clave') {
      if (!actual || !actual.user_id) return res.status(400).json({ error: 'Ese barbero todavía no tiene acceso' });
      const r = await auth(`users/${actual.user_id}`, 'PUT', { password, user_metadata: { cambiar_pass: true } });
      if (!r.ok) return res.status(400).json({ error: r.j.msg || r.j.message || 'No se pudo cambiar la contraseña' });
      return res.status(200).json({ ok: true, email: actual.email });
    }

    if (accion === 'crear') {
      const mail = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({ error: 'Revisá el mail' });
      const [admin] = await tabla(`admins?email=eq.${encodeURIComponent(mail)}&select=email`);
      if (admin) return res.status(400).json({ error: 'Ese mail es de un administrador: ya entra al panel completo' });
      const [otro] = await tabla(`barberos_usuarios?email=eq.${encodeURIComponent(mail)}&select=barbero_id`);
      if (otro && otro.barbero_id !== barbero_id) return res.status(400).json({ error: 'Ese mail ya lo usa otro barbero' });
      const r = await auth('users', 'POST', { email: mail, password, email_confirm: true, user_metadata: { cambiar_pass: true } });
      let userId = r.ok ? r.j.id : null, yaExistia = false;
      if (!r.ok) {
        if (r.status === 422 || /already|exist|registered/i.test(r.j.msg || r.j.message || r.j.error_code || '')) yaExistia = true;
        else return res.status(400).json({ error: r.j.msg || r.j.message || 'No se pudo crear el usuario' });
      }
      await tabla(`barberos_usuarios?barbero_id=eq.${barbero_id}`, { method: 'DELETE' });
      await tabla('barberos_usuarios', { method: 'POST', body: { email: mail, barbero_id, user_id: userId } });
      return res.status(200).json({ ok: true, email: mail, yaExistia });
    }
    res.status(400).json({ error: 'Acción desconocida' });
  } catch (e) {
    console.error('usuarios', e.message);
    res.status(500).json({ error: e.message });
  }
};
