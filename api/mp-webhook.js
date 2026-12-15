// Solo para pagos viejos (las señas nuevas son por transferencia). Webhook de Mercado Pago: https://www.barberiakairo.com.ar/api/mp-webhook (evento "Pagos").
// No confía en lo que llega: con el id consulta el pago directo a Mercado Pago y recién ahí marca la seña.
const { procesarPago, body, base } = require('./_lib');

module.exports = async (req, res) => {
  const b = body(req), q = req.query || {};
  const tipo = b.type || q.type || q.topic || '';
  const id = (b.data && b.data.id) || q['data.id'] || q.id;
  if (req.method === 'POST' && tipo === 'payment' && id) {
    try { await procesarPago(id, null, base(req)); }
    catch (e) {
      console.error('webhook', id, e.message);
      // pago inexistente (ej. la notificación de prueba del panel de Mercado Pago): se ignora
      if (/Mercado Pago 404/.test(e.message)) return res.status(200).send('ok');
      return res.status(500).send('error');   // Mercado Pago reintenta
    }
  }
  res.status(200).send('ok');
};
