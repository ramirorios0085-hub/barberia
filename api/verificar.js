// Pagos viejos de Mercado Pago: confirma el pago de quien vuelve con el link. Las señas nuevas son por transferencia.
const { procesarPago, body, base, UUID } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const { turno, pago } = body(req);
    if (!UUID.test(turno || '')) return res.status(400).json({ error: 'Turno inválido' });
    const r = await procesarPago(pago, turno, base(req));
    res.status(200).json({ ok: r.ok, estado: r.estado || null });
  } catch (e) {
    console.error('verificar', e.message);
    res.status(200).json({ ok: false });
  }
};
