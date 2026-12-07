// Crea el link de pago de Mercado Pago (Checkout Pro) para la seña de un turno.
const { rpc, mp, base, body, UUID } = require('./_lib');

const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const { turno } = body(req);
    if (!UUID.test(turno || '')) return res.status(400).json({ error: 'Turno inválido' });
    const t = await rpc('turno_publico', { p_id: turno });
    if (!t) return res.status(404).json({ error: 'No encontramos el turno' });
    if (!t.requiere_pago || t.pago_estado === 'aprobado') return res.status(400).json({ error: 'Este turno no tiene seña pendiente' });
    if (t.vencido) return res.status(410).json({ error: 'La reserva venció. Elegí el horario de nuevo.' });

    const url = base(req), https = url.startsWith('https://');
    const ahora = new Date(), vence = new Date(ahora.getTime() + 20 * 60 * 1000);
    const [y, m, d] = String(t.fecha).split('-');
    const pref = await mp('/checkout/preferences', {
      method: 'POST',
      body: {
        items: [{
          id: t.id,
          title: `Seña ${t.servicio} · Kairo Studio Barbería`,
          description: `Turno ${d}/${m}/${y} ${hm(t.hora)} h con ${t.barbero}`,
          quantity: 1,
          currency_id: 'ARS',
          unit_price: Number(t.sena)
        }],
        external_reference: t.id,
        back_urls: { success: `${url}/reservar/?turno=${t.id}`, pending: `${url}/reservar/?turno=${t.id}`, failure: `${url}/reservar/?turno=${t.id}` },
        ...(https ? { auto_return: 'approved', notification_url: `${url}/api/mp-webhook` } : {}),
        statement_descriptor: 'KAIRO BARBERIA',
        expires: true,
        expiration_date_from: ahora.toISOString(),
        expiration_date_to: vence.toISOString(),
        payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }] }
      }
    });
    res.status(200).json({ url: pref.init_point });
  } catch (e) {
    console.error('pago', e.message);
    res.status(500).json({ error: 'No pudimos abrir Mercado Pago. Probá de nuevo en un momento.' });
  }
};
