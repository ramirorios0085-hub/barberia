// Resumen de cada mañana por Telegram (Vercel Cron, ver vercel.json). Sale una sola vez por día.
const { rpc, tabla, chats, enviar, hm, html, plata, waLink, hoyAR, base } = require('./_lib');

module.exports = async (req, res) => {
  if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(200).send('sin token');
  try {
    const hoy = hoyAR();
    const [ult] = await tabla('ajustes_privados?clave=eq.ultimo_resumen&select=valor');
    if (ult && ult.valor && ult.valor.fecha === hoy) return res.status(200).send('ya enviado');
    await tabla('ajustes_privados?on_conflict=clave', { method: 'POST', body: { clave: 'ultimo_resumen', valor: { fecha: hoy } }, upsert: true });
    const r = await rpc('resumen_diario', { p_fecha: hoy }, true);
    const sitio = base(req), lista = await chats(null);
    const recs = await tabla(`recordatorios?hecho=eq.false&fecha=lte.${hoy}&select=texto,barbero_id,fecha&order=fecha`).catch(() => []) || [];
    const [y, m, d] = hoy.split('-').map(Number), man = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    const tm = await tabla(`turnos?fecha=eq.${man}&estado=in.(reservado,confirmado)&select=barbero_id`).catch(() => []) || [];
    for (const c of lista) {
      const ts = r.turnos.filter((t) => !c.barbero_id || t.barbero_id === c.barbero_id);
      let txt = `☀️ <b>Buen día!</b> ${ts.length ? `Hoy ${ts.length === 1 ? 'hay 1 turno' : `hay ${ts.length} turnos`}${c.barbero_id ? ' para vos' : ''}:` : 'Hoy no hay turnos reservados todavía.'}\n`;
      txt += ts.map((t) => `• <b>${hm(t.hora)}</b> ${html(t.nombre)} · ${html(t.servicio)}${!c.barbero_id && r.barberos[t.barbero_id] ? ' · ' + html(String(r.barberos[t.barbero_id]).split(' ')[0]) : ''}${t.sena ? ' · seña ' + plata(t.sena) : ''}`).join('\n');
      const botones = [];
      if (!c.barbero_id) {
        if (r.cumples.length) txt += `\n\n🎂 <b>Hoy cumple${r.cumples.length > 1 ? 'n' : ''}:</b> ` + r.cumples.map((x) => html(x.nombre)).join(', ');
        r.cumples.slice(0, 4).forEach((x) => { const w = waLink(x.telefono, `¡Feliz cumple, ${String(x.nombre).split(' ')[0]}! 🎂 Te saluda todo el equipo de Kairo Studio Barbería.`); if (w) botones.push([{ text: `🎂 Saludar a ${String(x.nombre).split(' ')[0]}`, url: w }]); });
        if (r.stock.length) txt += `\n\n📦 <b>Poco stock:</b> ` + r.stock.map((p) => `${html(p.nombre)} (${p.stock})`).join(', ');
      }
      const mis = recs.filter((x) => (c.barbero_id ? x.barbero_id === c.barbero_id : true));
      if (mis.length) txt += `\n\n📝 <b>Recordatorios:</b>\n` + mis.map((x) => `• ${html(x.texto)}${x.fecha < hoy ? ' (pendiente)' : ''}`).join('\n');
      const tmm = tm.filter((t) => !c.barbero_id || t.barbero_id === c.barbero_id).length;
      if (tmm) { txt += `\n\n📲 Mañana ${tmm === 1 ? 'hay 1 turno' : `hay ${tmm} turnos`}: mandá los recordatorios por WhatsApp desde Mensajes.`; botones.push([{ text: '📲 Mandar recordatorios', url: `${sitio}/panel/#mensajes` }]); }
      botones.push([{ text: '📋 Abrir la agenda', url: `${sitio}/panel/` }]);
      await enviar([c], txt.trim().replace(/\n{3,}/g, '\n\n'), botones);
    }
    res.status(200).send('ok');
  } catch (e) { console.error('resumen', e.message); res.status(500).send('error'); }
};
