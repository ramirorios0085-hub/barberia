// Conectar Telegram desde el panel (solo administradores logueados).
// accion "bot": nombre del bot · "vincular": busca quién tocó Iniciar con el código · "prueba": manda un mensaje de prueba
const { tg, tabla, esAdmin, enviar, body, base, html } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(200).json({ error: 'sin_token' });
  try {
    if (!(await esAdmin(req))) return res.status(401).json({ error: 'Tenés que estar logueado en el panel' });
    const { accion, texto, para } = body(req);
    if (accion === 'bot') { const me = await tg('getMe'); return res.status(200).json({ bot: me.username }); }
    if (accion === 'vincular') {
      const [cfg] = await tabla('ajustes_privados?clave=eq.telegram_codigo&select=valor');
      const codigo = cfg && cfg.valor && cfg.valor.codigo;
      if (!codigo) return res.status(400).json({ error: 'Primero tocá "Conectar un Telegram"' });
      const ups = await tg('getUpdates', { allowed_updates: ['message'], timeout: 0 });
      const nuevos = [];
      for (const u of ups || []) {
        const m = u.message; if (!m || !m.text || m.chat.type !== 'private') continue;
        if (m.text.trim() === `/start ${codigo}` && !nuevos.some((n) => n.chat_id === m.chat.id)) {
          nuevos.push({ chat_id: m.chat.id, nombre: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || 'Telegram' });
        }
      }
      if (ups && ups.length) await tg('getUpdates', { offset: ups[ups.length - 1].update_id + 1, timeout: 0 });
      if (!nuevos.length) return res.status(200).json({ vinculados: [] });
      await tabla('telegram_chats?on_conflict=chat_id', { method: 'POST', body: nuevos, upsert: true });
      await tabla('ajustes_privados?clave=eq.telegram_codigo', { method: 'DELETE' });
      await enviar(nuevos, '✅ <b>Listo.</b> Desde ahora te llegan acá los turnos nuevos de Kairo Studio Barbería y, cada mañana, el resumen del día.');
      return res.status(200).json({ vinculados: nuevos.map((n) => n.nombre) });
    }
    if (accion === 'prueba') {
      const l = await tabla('telegram_chats?select=chat_id');
      const n = await enviar(l || [], '🔔 Mensaje de prueba del panel de Kairo. Si lo ves, los avisos funcionan.', [[{ text: '📋 Abrir el panel', url: `${base(req)}/panel/` }]]);
      return res.status(200).json({ enviados: n });
    }
    if (accion === 'equipo') {
      const t = String(texto || '').trim().slice(0, 1500);
      if (!t) return res.status(400).json({ error: 'Escribí el mensaje' });
      let l = await tabla('telegram_chats?select=chat_id,barbero_id') || [];
      if (para) l = l.filter((c) => String(c.chat_id) === String(para));
      const n = await enviar(l, `📣 <b>Mensaje del panel de Kairo</b>\n${html(t)}`, [[{ text: '📋 Abrir el panel', url: `${base(req)}/panel/` }]]);
      return res.status(200).json({ enviados: n });
    }
    res.status(400).json({ error: 'Acción desconocida' });
  } catch (e) {
    console.error('telegram', e.message);
    res.status(500).json({ error: e.message.replace(/bot\d+:[\w-]+/g, 'bot…') });
  }
};
