// La web lo llama después de reservar: le avisa a Ramiro por Telegram (una sola vez por turno).
const { avisarTurno, base, body, UUID } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  const { turno } = body(req);
  if (!UUID.test(turno || '')) return res.status(400).json({ error: 'Turno inválido' });
  try { res.status(200).json({ enviados: await avisarTurno(turno, base(req)) }); }
  catch (e) { console.error('aviso', e.message); res.status(200).json({ enviados: 0 }); }
};
