// El cliente avisa que ya transfirió la seña: el turno deja de vencer y queda para que Ramiro verifique el pago.
// No da la seña por pagada: eso lo marca Ramiro en el panel ("Seña recibida") cuando ve la plata en su cuenta.
const { rpc, tabla, avisarSena, base, body, UUID, hoyAR } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const { turno } = body(req);
    if (!UUID.test(turno || '')) return res.status(400).json({ error: 'Turno inválido' });
    const t = await rpc('turno_publico', { p_id: turno });
    if (!t) return res.status(404).json({ error: 'No encontramos el turno' });
    if (!t.requiere_pago) return res.status(400).json({ error: 'Este turno no lleva seña' });
    if (t.estado === 'cancelado' || t.estado === 'ausente') return res.status(409).json({ error: 'Este turno está cancelado. Escribinos por WhatsApp y lo vemos.' });
    if (t.estado !== 'pendiente_pago' || t.pago_estado === 'aprobado') return res.status(200).json({ ok: true, ya: true });
    if (t.vencido) {
      // avisó tarde: si el horario sigue libre se le respeta; si lo tomó otro, lo resuelven por WhatsApp
      const [d] = await tabla(`turnos?id=eq.${turno}&select=fecha,hora,duracion,barbero_id`);
      const ocupados = await rpc('agenda_publica', { desde: d.fecha, hasta: d.fecha }) || [];
      const choca = ocupados.some((x) => x.barbero_id === d.barbero_id && x.hora < d.hora + d.duracion && x.hora + x.duracion > d.hora);
      if (choca || d.fecha < hoyAR()) return res.status(409).json({ ocupado: true, error: 'Se pasó el plazo y ese horario ya lo tomó otra persona. Mandanos el comprobante por WhatsApp y te buscamos otro.' });
    }
    const filas = await tabla(`turnos?id=eq.${turno}&estado=eq.pendiente_pago&pago_estado=neq.aprobado`, { method: 'PATCH', body: { estado: 'reservado', pago_estado: 'pendiente', avisado: true } });
    if (filas && filas.length) { try { await avisarSena({ ...t, telefono: filas[0].telefono, barbero_id: filas[0].barbero_id }, base(req)); } catch (e) { console.error('aviso seña', e.message); } }
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error('transferencia', e.message);
    res.status(500).json({ error: 'No pudimos registrar tu aviso. Probá de nuevo en un momento.' });
  }
};
